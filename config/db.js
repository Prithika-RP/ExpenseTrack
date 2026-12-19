const sql = require('mssql/msnodesqlv8');

const config = {
    server: 'localhost',
    database: 'ExpenseTrackerDB',
    driver: 'ODBC Driver 18 for SQL Server',
    options: {
        trustedConnection: true,
        trustServerCertificate: true
    }
};

async function connectDB() {
    try {
        await sql.connect(config);
        console.log('Connected to SQL Server successfully!');
    } catch (err) {
        console.error('Database connection failed:', err);
        throw err;
    }
}


module.exports = {
    sql,
    connectDB
};