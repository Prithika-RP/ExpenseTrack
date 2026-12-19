function togglePassword(inputId, button) {
    const passwordInput = document.getElementById(inputId);

    if (passwordInput.type === 'password') {
        passwordInput.type = 'text';
        button.setAttribute('aria-label', 'Hide password');
        button.classList.add('password-visible');
    } else {
        passwordInput.type = 'password';
        button.setAttribute('aria-label', 'Show password');
        button.classList.remove('password-visible');
    }
}