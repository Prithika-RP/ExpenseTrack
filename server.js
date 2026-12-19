
require('dotenv').config();

const express = require('express');
const { connectDB, sql } = require('./config/db');
const bcrypt = require('bcrypt');
const session = require('express-session');
const { csrfSync } = require('csrf-sync');

const app = express();
const PORT = 3000;

// Configure CSRF protection
const { csrfSynchronisedProtection, generateToken } = csrfSync({
    getTokenFromRequest: (req) => req.body.CSRFToken
});

// Configure user sessions
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60
    }
}));

// Allow Express to read submitted form data
app.use(express.urlencoded({ extended: true }));

app.set('view engine', 'ejs');
app.use(express.static('public'));

// Apply CSRF protection
app.use(csrfSynchronisedProtection);

// Make CSRF token available to EJS pages
app.use((req, res, next) => {
    res.locals.csrfToken = generateToken(req);
    next();
});

// Display home page
app.get('/', (req, res) => {
    res.render('home');
});

// Display registration page
app.get('/register', (req, res) => {
    res.render('register');
});

// Display login page
app.get('/login', (req, res) => {
    res.render('login');
});

// Handle registration form submission
app.post('/register', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Check that both fields are provided
        if (!email || !password) {
            return res.status(400).send('Please enter both email and password.');
        }

        if (password.length < 8) {
            return res.status(400).send('Password must be at least 8 characters long.');
        }

        // Check whether the email already exists
        const existingUser = await sql.query`
            SELECT Email
            FROM Users
            WHERE Email = ${email}
        `;

        if (existingUser.recordset.length > 0) {
            return res.status(409).send('This email is already registered.');
        }

        // Hash the password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Insert the new user into SQL Server
        await sql.query`
            INSERT INTO Users (Email, PasswordHash)
            VALUES (${email}, ${hashedPassword})
        `;

        res.redirect('/login');

    } catch (err) {
        console.error('Registration error:', err);
        res.status(500).send('Registration failed. Please try again.');
    }
});

// Handle login form submission
app.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Find the registered user
        const result = await sql.query`
            SELECT UserID, Email, PasswordHash
            FROM Users
            WHERE Email = ${email}
        `;

        if (result.recordset.length === 0) {
            return res.status(401).send('Invalid email or password.');
        }

        const user = result.recordset[0];

        // Compare entered password with stored hash
        const passwordMatch = await bcrypt.compare(
            password,
            user.PasswordHash
        );

        if (!passwordMatch) {
            return res.status(401).send('Invalid email or password.');
        }

req.session.regenerate((err) => {
    if (err) {
        console.error('Session regeneration error:', err);
        return res.status(500).send('Login failed. Please try again.');
    }

    req.session.userId = user.UserID;

    req.session.save((err) => {
        if (err) {
            console.error('Session save error:', err);
            return res.status(500).send('Login failed. Please try again.');
        }

        res.redirect('/dashboard');
    });
});

    } catch (err) {
        console.error('Login error:', err);
        res.status(500).send('Something went wrong. Please try again.');
    }
});

// Display Dashboard with expense summaries
app.get('/dashboard', async (req, res) => {
    try {
        // Check whether the user is logged in
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Calculate total expenses
        const totalResult = await sql.query`
            SELECT SUM(Amount) AS TotalExpenses
            FROM Expenses
            WHERE UserID = ${req.session.userId}
        `;

        // Calculate expenses for the current month
        const monthlyResult = await sql.query`
            SELECT SUM(Amount) AS MonthlyExpenses
            FROM Expenses
            WHERE UserID = ${req.session.userId}
            AND MONTH(ExpenseDate) = MONTH(GETDATE())
            AND YEAR(ExpenseDate) = YEAR(GETDATE())
        `;

        // Retrieve the user's budget for the current month
        const budgetResult = await sql.query`
            SELECT MonthlyLimit
            FROM Budgets
            WHERE UserID = ${req.session.userId}
            AND BudgetMonth = MONTH(GETDATE())
            AND BudgetYear = YEAR(GETDATE())
        `;

        // Calculate spending by category for the current month
        const categoryResult = await sql.query`
            SELECT Category, SUM(Amount) AS CategoryTotal
            FROM Expenses
            WHERE UserID = ${req.session.userId}
            AND MONTH(ExpenseDate) = MONTH(GETDATE())
            AND YEAR(ExpenseDate) = YEAR(GETDATE())
            GROUP BY Category
            ORDER BY CategoryTotal DESC
        `;

        // Retrieve the five most recent expenses
        const recentResult = await sql.query`
            SELECT TOP 5 ExpenseID, Title, Amount, Category, ExpenseDate
            FROM Expenses
            WHERE UserID = ${req.session.userId}
            ORDER BY ExpenseDate DESC, ExpenseID DESC
        `;

        // Calculate monthly budget
        const monthlyBudget = budgetResult.recordset.length > 0
            ? Number(budgetResult.recordset[0].MonthlyLimit)
            : 0;

        // Calculate monthly expenses
        const monthlyExpensesValue = Number(
            monthlyResult.recordset[0].MonthlyExpenses || 0
        );

        // Calculate monthly budget usage percentage
        const budgetUsedPercentage = monthlyBudget > 0
            ? (monthlyExpensesValue / monthlyBudget) * 100
            : 0;

        // Display dashboard with calculated values
        res.render('dashboard', {
            totalExpenses: totalResult.recordset[0].TotalExpenses || 0,
            monthlyExpenses: monthlyExpensesValue,
            monthlyBudget: monthlyBudget,
            remainingBudget: monthlyBudget - monthlyExpensesValue,
            categoryData: categoryResult.recordset,
            recentExpenses: recentResult.recordset,
            budgetUsedPercentage: budgetUsedPercentage
        });

    } catch (err) {
        console.error('Dashboard error:', err);
        res.status(500).send('Failed to load dashboard.');
    }
});

// Display Categories page
app.get('/categories', async (req, res) => {
    try {
        // Check whether the user is logged in
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Retrieve spending totals and transaction counts by category
        const categoryResult = await sql.query`
            SELECT
                Category,
                SUM(Amount) AS CategoryTotal,
                COUNT(*) AS TransactionCount
            FROM Expenses
            WHERE UserID = ${req.session.userId}
            AND MONTH(ExpenseDate) = MONTH(GETDATE())
            AND YEAR(ExpenseDate) = YEAR(GETDATE())
            GROUP BY Category
            ORDER BY CategoryTotal DESC
        `;

        // Display the Categories page
        res.render('categories', {
            categoryData: categoryResult.recordset
        });

    } catch (err) {
        console.error('Categories page error:', err);
        res.status(500).send('Failed to load categories page.');
    }
});

// Display Monthly Budget page
app.get('/budget', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        res.render('budget');

    } catch (err) {
        console.error('Budget page error:', err);
        res.status(500).send('Failed to load budget page.');
    }
});

// Save or update monthly budget
app.post('/budget', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const monthlyLimit = Number(req.body.monthlyLimit);

        if (!Number.isFinite(monthlyLimit) || monthlyLimit <= 0) {
            return res.status(400).send('Please enter a valid budget amount.');
        }

        const currentDate = new Date();
        const budgetMonth = currentDate.getMonth() + 1;
        const budgetYear = currentDate.getFullYear();

        // Check whether a budget already exists for this month
        const existingBudget = await sql.query`
            SELECT BudgetID
            FROM Budgets
            WHERE UserID = ${req.session.userId}
            AND BudgetMonth = ${budgetMonth}
            AND BudgetYear = ${budgetYear}
        `;

        if (existingBudget.recordset.length > 0) {

            // Update existing budget
            await sql.query`
                UPDATE Budgets
                SET MonthlyLimit = ${monthlyLimit}
                WHERE UserID = ${req.session.userId}
                AND BudgetMonth = ${budgetMonth}
                AND BudgetYear = ${budgetYear}
            `;

        } else {

            // Insert new budget
            await sql.query`
                INSERT INTO Budgets
                (UserID, MonthlyLimit, BudgetMonth, BudgetYear)
                VALUES
                (${req.session.userId}, ${monthlyLimit}, ${budgetMonth}, ${budgetYear})
            `;
        }

        res.redirect('/dashboard');

    } catch (err) {
        console.error('Save budget error:', err);
        res.status(500).send('Failed to save budget.');
    }
});

// Display Add Expense page
app.get('/add-expense', (req, res) => {

    // Check whether the user is logged in
    if (!req.session.userId) {
        return res.redirect('/login');
    }

    res.render('add-expense');
});

// Handle Add Expense form submission
app.post('/add-expense', async (req, res) => {
    try {
        // Check whether the user is logged in
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Get expense details from the form
        const { title, amount, category, expenseDate } = req.body;

        // Check that all fields are provided
        if (!title || !amount || !category || !expenseDate) {
            return res.status(400).send('Please complete all fields.');
        }

        // Check that the amount is valid
        if (
            !Number.isFinite(Number(amount)) ||
            Number(amount) <= 0 ||
            Number(amount) > 99999999.99
        ) {
            return res.status(400).send('Please enter an amount between 0.01 and 99,999,999.99.');
        }

        // Insert expense into SQL Server
        await sql.query`
            INSERT INTO Expenses
            (UserID, Title, Amount, Category, ExpenseDate)
            VALUES
            (${req.session.userId}, ${title}, ${Number(amount)}, ${category}, ${expenseDate})
        `;

        res.redirect('/transactions');

    } catch (err) {
        console.error('Add expense error:', err);
        res.status(500).send('Failed to add expense. Please try again.');
    }
});

// Display Transactions page
app.get('/transactions', async (req, res) => {
    try {
        // Check whether the user is logged in
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Retrieve expenses belonging to the logged-in user
        const result = await sql.query`
            SELECT ExpenseID, Title, Amount, Category, ExpenseDate
            FROM Expenses
            WHERE UserID = ${req.session.userId}
            ORDER BY ExpenseDate DESC, ExpenseID DESC
        `;

        // Display the transactions
        res.render('transactions', {
            expenses: result.recordset
        });

    } catch (err) {
        console.error('Transactions error:', err);
        res.status(500).send('Failed to load transactions.');
    }
});

// Delete an expense
app.post('/delete-expense/:id', async (req, res) => {
    try {
        // Check whether the user is logged in
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const expenseId = Number(req.params.id);

        if (!Number.isInteger(expenseId) || expenseId <= 0) {
            return res.status(400).send('Invalid expense ID.');
        }

        // Delete only the expense belonging to the logged-in user
        const result = await sql.query`
            DELETE FROM Expenses
            WHERE ExpenseID = ${expenseId}
            AND UserID = ${req.session.userId}
        `;

        if (result.rowsAffected[0] === 0) {
            return res.status(404).send('Expense not found.');
        }

        res.redirect('/transactions');

    } catch (err) {
        console.error('Delete expense error:', err);
        res.status(500).send('Failed to delete expense.');
    }
});

// Display Edit Expense page
app.get('/edit-expense/:id', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const expenseId = Number(req.params.id);

        if (!Number.isInteger(expenseId) || expenseId <= 0) {
            return res.status(400).send('Invalid expense ID.');
        }

        // Retrieve the selected expense
        const result = await sql.query`
            SELECT ExpenseID, Title, Amount, Category, ExpenseDate
            FROM Expenses
            WHERE ExpenseID = ${expenseId}
            AND UserID = ${req.session.userId}
        `;

        if (result.recordset.length === 0) {
            return res.status(404).send('Expense not found.');
        }

        // Pass existing expense details to the EJS page
        res.render('edit-expense', {
            expense: result.recordset[0]
        });

    } catch (err) {
        console.error('Edit expense page error:', err);
        res.status(500).send('Failed to load expense.');
    }
});

// Handle Edit Expense form submission
app.post('/edit-expense/:id', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const expenseId = Number(req.params.id);
        const { title, amount, category, expenseDate } = req.body;

        // Validate expense ID
        if (!Number.isInteger(expenseId) || expenseId <= 0) {
            return res.status(400).send('Invalid expense ID.');
        }

        // Validate form fields
        if (!title || !amount || !category || !expenseDate) {
            return res.status(400).send('Please complete all fields.');
        }

        if (
            !Number.isFinite(Number(amount)) ||
            Number(amount) <= 0 ||
            Number(amount) > 99999999.99
        ) {
            return res.status(400).send('Please enter an amount between 0.01 and 99,999,999.99.');
        }

        // Update the expense in SQL Server
        const result = await sql.query`
            UPDATE Expenses
            SET
                Title = ${title},
                Amount = ${Number(amount)},
                Category = ${category},
                ExpenseDate = ${expenseDate}
            WHERE ExpenseID = ${expenseId}
            AND UserID = ${req.session.userId}
        `;

        if (result.rowsAffected[0] === 0) {
            return res.status(404).send('Expense not found.');
        }

        res.redirect('/transactions');

    } catch (err) {
        console.error('Update expense error:', err);
        res.status(500).send('Failed to update expense.');
    }
});

// Logout user
app.post('/logout', (req, res) => {

    req.session.destroy((err) => {
        if (err) {
            return res.status(500).send('Could not log out.');
        }

        res.clearCookie('connect.sid');
        res.redirect('/login');
    });

});

// Start server
async function startServer() {
    await connectDB();

    app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });
}

startServer();
