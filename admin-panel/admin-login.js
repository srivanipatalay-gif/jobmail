// Server/JobMail_AI/admin-panel/admin-login.js
const loginForm = document.getElementById('login-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const loginButton = document.getElementById('login-button');
const errorMessageDiv = document.getElementById('error-message');

// Redirect if already logged in
if (localStorage.getItem('adminAuthToken')) {
    window.location.href = '/admin/dashboard'; // Adjust path if needed
}

loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorMessageDiv.style.display = 'none';
    errorMessageDiv.textContent = '';
    loginButton.textContent = 'Logging in...';
    loginButton.disabled = true;

    const email = emailInput.value.trim();
    const password = passwordInput.value.trim();

    try {
        const response = await fetch('/.netlify/functions/admin-login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ email, password }),
        });

        const data = await response.json();

        if (response.ok && data.success && data.token) {
            // Store the token and redirect
            localStorage.setItem('adminAuthToken', data.token);
            localStorage.setItem('adminUserEmail', data.admin?.email || 'Admin');
            window.location.href = '/admin/dashboard'; // Adjust path if needed
        } else {
            throw new Error(data.error || 'Login failed. Please check your credentials.');
        }
    } catch (error) {
        console.error('Login error:', error);
        errorMessageDiv.textContent = error.message;
        errorMessageDiv.style.display = 'block';
        loginButton.textContent = 'Login';
        loginButton.disabled = false;
    }
});