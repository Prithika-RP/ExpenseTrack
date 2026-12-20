# ExpenseTrack

A personal expense tracking web application built with Node.js, Express, EJS and MySQL. ExpenseTrack allows users to manage their expenses, monitor monthly spending, set budgets and receive notifications when they approach or exceed their budget limits.

**Live Application:** https://expensetrack-ej85.onrender.com

## Features

### 1. User Authentication
- User registration and login.
- Password hashing using bcrypt.
- Session-based authentication.
- Protected routes to prevent unauthorised access.

### 2. Expense Management
- Add new expenses.
- View recorded transactions.
- Edit existing expenses.
- Delete expenses.
- Track spending across different categories.

### 3. Category Management
- Organise expenses by category.
- View expenses according to their categories.

### 4. Monthly Budget Management
- Set monthly spending budgets.
- Monitor expenses against the monthly budget.
- View monthly budget progress.

### 5. Budget Notifications
- Receive an in-app warning when spending reaches 80% of the monthly budget.
- Receive an in-app alert when spending reaches or exceeds 100%.
- View notification history.
- Mark notifications as read or unread.
- Delete individual notifications.

### 6. Email Notifications
- Email notifications for budget alerts.
- Uses Nodemailer for email delivery.

## Technology Stack

| Component | Technology |
|---|---|
| Backend | Node.js |
| Web Framework | Express.js |
| Frontend | HTML, CSS, EJS |
| Database | MySQL |
| Database Driver | mysql2 |
| Authentication | bcrypt |
| Session Management | express-session |
| CSRF Protection | csrf-sync |
| Email Notifications | Nodemailer |
| Deployment | Render |
| Database Hosting | Filess.io |
| Version Control | Git and GitHub |

## Application Screenshots

### Dashboard
![ExpenseTrack Dashboard](screenshots/dashboard.png)

### Transactions
![ExpenseTrack Transactions](screenshots/transactions.png)

### Categories
![ExpenseTrack Categories](screenshots/categories.png)

### Monthly Budget
![ExpenseTrack Monthly Budget](screenshots/budget.png)

### Notifications
![ExpenseTrack Notifications](screenshots/notifications.png)

## Database Structure

ExpenseTrack uses a MySQL relational database with the following main tables:

- **Users** – Stores registered user accounts and password hashes.
- **Expenses** – Stores users' expense records, including descriptions, amounts, categories and dates.
- **Budgets** – Stores monthly budget limits for individual users.
- **BudgetNotifications** – Stores budget alert notifications, including notification thresholds, dates and read/unread status.

User-specific records are associated with their respective UserID to maintain account separation.

## Security Measures

The application implements several security measures:

- Password hashing using bcrypt.
- Session-based authentication.
- Protected application routes.
- CSRF protection for POST requests.
- User-specific database queries to prevent unauthorised access to other users' records.
- Environment variables for sensitive configuration.
- Input validation for selected application operations.

## Getting Started

### Prerequisites

- Node.js and npm
- MySQL database
- Git

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/Prithika-RP/ExpenseTrack.git
   ```

2. Navigate to the project directory:

   ```bash
   cd ExpenseTrack
   ```

3. Install dependencies:

   ```bash
   npm install
   ```

4. Configure your environment variables in a `.env` file using the required database, session and email configuration.

5. Ensure your MySQL database and required tables are configured.

6. Start the application:

   ```bash
   npm run start
   ```

7. Open the application in your browser:

   ```text
   http://localhost:3000
   ```

## Future Improvements

Potential enhancements include:

- Change-password functionality.
- Persistent session storage for production.
- Additional spending analytics and visualisations.
- Improved reporting and expense summaries.

## Author

**Prithika-RP**

Republic Polytechnic

GitHub: https://github.com/Prithika-RP

---

*ExpenseTrack was developed as a personal software development project to apply practical knowledge of backend development, database management, authentication, application security and deployment.*