
require('dotenv').config();

const express = require('express');
const { connectDB, db } = require('./config/db');
const bcrypt = require('bcrypt');
const session = require('express-session');
const { csrfSync } = require('csrf-sync');

const app = express();

// Trust Render's reverse proxy
app.set('trust proxy', 1);

const PORT = process.env.PORT || 3000;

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

// Make unread notification count available to EJS pages
app.use(async (req, res, next) => {
    res.locals.unreadNotificationCount = 0;

    if (!req.session.userId) {
        return next();
    }

    try {
        const [result] = await db.execute(
            `SELECT COUNT(*) AS UnreadCount
             FROM BudgetNotifications
             WHERE UserID = ?
             AND IsRead = 0`,
            [req.session.userId]
        );

        res.locals.unreadNotificationCount = Number(
            result[0].UnreadCount || 0
        );

        next();

    } catch (err) {
        console.error('Unread notification count error:', err);
        next();
    }
});

// =========================================
// BUDGET ALERT NOTIFICATION FUNCTION
// =========================================

async function checkBudgetAlerts(userId) {
    try {
        // Retrieve the user's current monthly budget
        const [budgetResult] = await db.execute(
            `SELECT MonthlyLimit
             FROM Budgets
             WHERE UserID = ?
             AND BudgetMonth = MONTH(CURDATE())
             AND BudgetYear = YEAR(CURDATE())`,
            [userId]
        );

        // Stop if no budget has been set
        if (budgetResult.length === 0) {
            return;
        }

        const monthlyBudget = Number(budgetResult[0].MonthlyLimit);

        if (!Number.isFinite(monthlyBudget) || monthlyBudget <= 0) {
            return;
        }

        // Retrieve the user's current monthly expenses
        const [expenseResult] = await db.execute(
            `SELECT SUM(Amount) AS MonthlyExpenses
             FROM Expenses
             WHERE UserID = ?
             AND MONTH(ExpenseDate) = MONTH(CURDATE())
             AND YEAR(ExpenseDate) = YEAR(CURDATE())`,
            [userId]
        );

        const monthlyExpenses = Number(
            expenseResult[0].MonthlyExpenses || 0
        );

        // Calculate budget usage percentage
        const percentage = (monthlyExpenses / monthlyBudget) * 100;

        // Check both notification thresholds
        const thresholds = [80, 100];

        for (const threshold of thresholds) {
            if (percentage >= threshold) {

                // Insert a notification only if it does not already exist
                const [insertResult] = await db.execute(
                    `INSERT IGNORE INTO BudgetNotifications
                     (UserID, BudgetMonth, BudgetYear, Threshold, IsRead)
                     VALUES (?, MONTH(CURDATE()), YEAR(CURDATE()), ?, 0)`,
                    [userId, threshold]
                );

                if (insertResult.affectedRows > 0) {
                    console.log(
                        `${threshold}% in-app budget notification created for User ID ${userId}`
                    );
                }
            }
        }

    } catch (err) {
        console.error('Budget alert check error:', err);
    }
}

// =========================================
// HOME PAGE
// =========================================

// Display home page
app.get('/', (req, res) => {
    res.render('home');
});

// =========================================
// REGISTRATION
// =========================================

// Display registration page
app.get('/register', (req, res) => {
    res.render('register');
});

// Handle registration form submission
app.post('/register', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).send('Please enter both email and password.');
        }

        if (password.length < 8) {
            return res.status(400).send('Password must be at least 8 characters long.');
        }

        // Check whether the email already exists
        const [existingUsers] = await db.execute(
            'SELECT Email FROM Users WHERE Email = ?',
            [email]
        );

        if (existingUsers.length > 0) {
            return res.status(409).send('This email is already registered.');
        }

        // Hash the password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Insert the new user into MySQL
        await db.execute(
            'INSERT INTO Users (Email, PasswordHash) VALUES (?, ?)',
            [email, hashedPassword]
        );

        res.redirect('/login');

    } catch (err) {
        console.error('Registration error:', err);
        res.status(500).send('Registration failed. Please try again.');
    }
});

// =========================================
// LOGIN
// =========================================

// Display login page
app.get('/login', (req, res) => {
    res.render('login');
});

// Handle login form submission
app.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Find the registered user
        const [users] = await db.execute(
            'SELECT UserID, Email, PasswordHash FROM Users WHERE Email = ?',
            [email]
        );

        if (users.length === 0) {
            return res.status(401).send('Invalid email or password.');
        }

        const user = users[0];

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

// =========================================
// DASHBOARD
// =========================================

// Display Dashboard with expense summaries
app.get('/dashboard', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Calculate total expenses
        const [totalResult] = await db.execute(
            `SELECT SUM(Amount) AS TotalExpenses
             FROM Expenses
             WHERE UserID = ?`,
            [req.session.userId]
        );

        // Calculate expenses for the current month
        const [monthlyResult] = await db.execute(
            `SELECT SUM(Amount) AS MonthlyExpenses
             FROM Expenses
             WHERE UserID = ?
             AND MONTH(ExpenseDate) = MONTH(CURDATE())
             AND YEAR(ExpenseDate) = YEAR(CURDATE())`,
            [req.session.userId]
        );

        // Retrieve the user's budget for the current month
        const [budgetResult] = await db.execute(
            `SELECT MonthlyLimit
             FROM Budgets
             WHERE UserID = ?
             AND BudgetMonth = MONTH(CURDATE())
             AND BudgetYear = YEAR(CURDATE())`,
            [req.session.userId]
        );

        // Calculate spending by category for the current month
        const [categoryResult] = await db.execute(
            `SELECT Category, SUM(Amount) AS CategoryTotal
             FROM Expenses
             WHERE UserID = ?
             AND MONTH(ExpenseDate) = MONTH(CURDATE())
             AND YEAR(ExpenseDate) = YEAR(CURDATE())
             GROUP BY Category
             ORDER BY CategoryTotal DESC`,
            [req.session.userId]
        );

        // Retrieve the five most recent expenses
        const [recentResult] = await db.execute(
            `SELECT ExpenseID, Title, Amount, Category, ExpenseDate
             FROM Expenses
             WHERE UserID = ?
             ORDER BY ExpenseDate DESC, ExpenseID DESC
             LIMIT 5`,
            [req.session.userId]
        );

        // Calculate monthly budget
        const monthlyBudget = budgetResult.length > 0
            ? Number(budgetResult[0].MonthlyLimit)
            : 0;

        // Calculate monthly expenses
        const monthlyExpensesValue = Number(
            monthlyResult[0].MonthlyExpenses || 0
        );

        // Calculate monthly budget usage percentage
        const budgetUsedPercentage = monthlyBudget > 0
            ? (monthlyExpensesValue / monthlyBudget) * 100
            : 0;

        // Display dashboard with calculated values
        res.render('dashboard', {
            totalExpenses: totalResult[0].TotalExpenses || 0,
            monthlyExpenses: monthlyExpensesValue,
            monthlyBudget: monthlyBudget,
            remainingBudget: monthlyBudget - monthlyExpensesValue,
            categoryData: categoryResult,
            recentExpenses: recentResult,
            budgetUsedPercentage: budgetUsedPercentage
        });

    } catch (err) {
        console.error('Dashboard error:', err);
        res.status(500).send('Failed to load dashboard.');
    }
});

// =========================================
// CATEGORIES
// =========================================

// Display Categories page
app.get('/categories', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Retrieve spending totals and transaction counts by category
        const [categoryResult] = await db.execute(
            `SELECT
                Category,
                SUM(Amount) AS CategoryTotal,
                COUNT(*) AS TransactionCount
             FROM Expenses
             WHERE UserID = ?
             AND MONTH(ExpenseDate) = MONTH(CURDATE())
             AND YEAR(ExpenseDate) = YEAR(CURDATE())
             GROUP BY Category
             ORDER BY CategoryTotal DESC`,
            [req.session.userId]
        );

        // Display the Categories page
        res.render('categories', {
            categoryData: categoryResult
        });

    } catch (err) {
        console.error('Categories page error:', err);
        res.status(500).send('Failed to load categories page.');
    }
});

// =========================================
// IN-APP NOTIFICATIONS
// =========================================

// Display the logged-in user's notifications
app.get('/notifications', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const [notifications] = await db.execute(
            `SELECT NotificationID, Threshold, BudgetMonth,
                    BudgetYear, SentAt, IsRead
             FROM BudgetNotifications
             WHERE UserID = ?
             ORDER BY SentAt DESC, NotificationID DESC`,
            [req.session.userId]
        );

        res.render('notifications', {
            notifications: notifications
        });

    } catch (err) {
        console.error('Notifications page error:', err);
        res.status(500).send('Failed to load notifications.');
    }
});

// Mark an individual notification as read
app.post('/notifications/:id/read', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const notificationId = Number(req.params.id);

        if (!Number.isInteger(notificationId) || notificationId <= 0) {
            return res.status(400).send('Invalid notification ID.');
        }

        await db.execute(
            `UPDATE BudgetNotifications
             SET IsRead = 1
             WHERE NotificationID = ?
             AND UserID = ?`,
            [notificationId, req.session.userId]
        );

        res.redirect('/notifications');

    } catch (err) {
        console.error('Mark notification as read error:', err);
        res.status(500).send('Failed to update notification.');
    }
});

// Mark an individual notification as unread
app.post('/notifications/:id/unread', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const notificationId = Number(req.params.id);

        if (!Number.isInteger(notificationId) || notificationId <= 0) {
            return res.status(400).send('Invalid notification ID.');
        }

        await db.execute(
            `UPDATE BudgetNotifications
             SET IsRead = 0
             WHERE NotificationID = ?
             AND UserID = ?`,
            [notificationId, req.session.userId]
        );

        res.redirect('/notifications');

    } catch (err) {
        console.error('Mark notification as unread error:', err);
        res.status(500).send('Failed to update notification.');
    }
});

// Delete an individual notification
app.post('/notifications/:id/delete', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const notificationId = Number(req.params.id);

        if (!Number.isInteger(notificationId) || notificationId <= 0) {
            return res.status(400).send('Invalid notification ID.');
        }

        await db.execute(
            `DELETE FROM BudgetNotifications
             WHERE NotificationID = ?
             AND UserID = ?`,
            [notificationId, req.session.userId]
        );

        res.redirect('/notifications');

    } catch (err) {
        console.error('Delete notification error:', err);
        res.status(500).send('Failed to delete notification.');
    }
});

// =========================================
// MONTHLY BUDGET
// =========================================

// Display Monthly Budget page
app.get('/budget', (req, res) => {
    if (!req.session.userId) {
        return res.redirect('/login');
    }

    res.render('budget');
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
        const [existingBudget] = await db.execute(
            `SELECT BudgetID
             FROM Budgets
             WHERE UserID = ?
             AND BudgetMonth = ?
             AND BudgetYear = ?`,
            [req.session.userId, budgetMonth, budgetYear]
        );

        if (existingBudget.length > 0) {

            // Update existing budget
            await db.execute(
                `UPDATE Budgets
                 SET MonthlyLimit = ?
                 WHERE UserID = ?
                 AND BudgetMonth = ?
                 AND BudgetYear = ?`,
                [monthlyLimit, req.session.userId, budgetMonth, budgetYear]
            );

        } else {

            // Insert new budget
            await db.execute(
                `INSERT INTO Budgets
                 (UserID, MonthlyLimit, BudgetMonth, BudgetYear)
                 VALUES (?, ?, ?, ?)`,
                [req.session.userId, monthlyLimit, budgetMonth, budgetYear]
            );
        }

        // Check whether the updated budget triggers a notification
        await checkBudgetAlerts(req.session.userId);

        res.redirect('/dashboard');

    } catch (err) {
        console.error('Save budget error:', err);
        res.status(500).send('Failed to save budget.');
    }
});

// =========================================
// ADD EXPENSE
// =========================================

// Display Add Expense page
app.get('/add-expense', (req, res) => {
    if (!req.session.userId) {
        return res.redirect('/login');
    }

    res.render('add-expense');
});

// Handle Add Expense form submission
app.post('/add-expense', async (req, res) => {
    try {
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

        // Insert expense into MySQL
        await db.execute(
            `INSERT INTO Expenses
             (UserID, Title, Amount, Category, ExpenseDate)
             VALUES (?, ?, ?, ?, ?)`,
            [req.session.userId, title, Number(amount), category, expenseDate]
        );

        // Check whether a budget notification should be created
        await checkBudgetAlerts(req.session.userId);

        res.redirect('/transactions');

    } catch (err) {
        console.error('Add expense error:', err);
        res.status(500).send('Failed to add expense. Please try again.');
    }
});

// =========================================
// TRANSACTIONS
// =========================================

// Display Transactions page
app.get('/transactions', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        // Retrieve expenses belonging to the logged-in user
        const [result] = await db.execute(
            `SELECT ExpenseID, Title, Amount, Category, ExpenseDate
             FROM Expenses
             WHERE UserID = ?
             ORDER BY ExpenseDate DESC, ExpenseID DESC`,
            [req.session.userId]
        );

        // Display the transactions
        res.render('transactions', {
            expenses: result
        });

    } catch (err) {
        console.error('Transactions error:', err);
        res.status(500).send('Failed to load transactions.');
    }
});

// =========================================
// DELETE EXPENSE
// =========================================

// Delete an expense
app.post('/delete-expense/:id', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const expenseId = Number(req.params.id);

        if (!Number.isInteger(expenseId) || expenseId <= 0) {
            return res.status(400).send('Invalid expense ID.');
        }

        // Delete only the expense belonging to the logged-in user
        const [result] = await db.execute(
            `DELETE FROM Expenses
             WHERE ExpenseID = ?
             AND UserID = ?`,
            [expenseId, req.session.userId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).send('Expense not found.');
        }

        res.redirect('/transactions');

    } catch (err) {
        console.error('Delete expense error:', err);
        res.status(500).send('Failed to delete expense.');
    }
});

// =========================================
// EDIT EXPENSE
// =========================================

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
        const [result] = await db.execute(
            `SELECT ExpenseID, Title, Amount, Category, ExpenseDate
             FROM Expenses
             WHERE ExpenseID = ?
             AND UserID = ?`,
            [expenseId, req.session.userId]
        );

        if (result.length === 0) {
            return res.status(404).send('Expense not found.');
        }

        // Pass existing expense details to the EJS page
        res.render('edit-expense', {
            expense: result[0]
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

        // Update the expense in MySQL
        const [result] = await db.execute(
            `UPDATE Expenses
             SET Title = ?,
                 Amount = ?,
                 Category = ?,
                 ExpenseDate = ?
             WHERE ExpenseID = ?
             AND UserID = ?`,
            [
                title,
                Number(amount),
                category,
                expenseDate,
                expenseId,
                req.session.userId
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).send('Expense not found.');
        }

        // Check whether an edited expense triggers a notification
        await checkBudgetAlerts(req.session.userId);

        res.redirect('/transactions');

    } catch (err) {
        console.error('Update expense error:', err);
        res.status(500).send('Failed to update expense.');
    }
});

// =========================================
// LOGOUT
// =========================================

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

// =========================================
// START SERVER
// =========================================

async function startServer() {
    await connectDB();

    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

startServer();
