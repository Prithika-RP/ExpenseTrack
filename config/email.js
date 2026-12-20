const nodemailer = require('nodemailer');

// Configure Gmail SMTP
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

// Verify Gmail SMTP connection
async function verifyEmailConnection() {
    return await transporter.verify();
}

// Send budget notification email
async function sendBudgetAlert(recipient, subject, message) {
    const mailOptions = {
        from: `"ExpenseTrack Notifications" <${process.env.EMAIL_USER}>`,
        to: recipient,
        subject: subject,
        text: message
    };

    return await transporter.sendMail(mailOptions);
}

module.exports = {
    sendBudgetAlert,
    verifyEmailConnection
};