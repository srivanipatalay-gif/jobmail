// Server/JobMail_AI/admin-panel/admin-dashboard.js
const adminEmailSpan = document.getElementById('admin-email');
const logoutButton = document.getElementById('logout-button');
const navButtons = document.querySelectorAll('.nav-button');
const sections = document.querySelectorAll('.dashboard-section');
const loadingIndicator = document.getElementById('loading-indicator');
const errorMessageDiv = document.getElementById('error-message');

const usersTableBody = document.getElementById('users-table-body');
const usersPaginationDiv = document.getElementById('users-pagination');
const paymentsTableBody = document.getElementById('payments-table-body');
const paymentsPaginationDiv = document.getElementById('payments-pagination');

const API_BASE = '/.netlify/functions';
const token = localStorage.getItem('adminAuthToken');

// --- Auth Check ---
if (!token) {
    window.location.href = '/admin/login'; // Redirect if no token
} else {
    adminEmailSpan.textContent = localStorage.getItem('adminUserEmail') || 'Admin';
}

// --- Helper Functions ---
function showLoading() {
    loadingIndicator.style.display = 'block';
    errorMessageDiv.style.display = 'none';
}

function hideLoading() {
    loadingIndicator.style.display = 'none';
}

function showError(message) {
    errorMessageDiv.textContent = `Error: ${message}`;
    errorMessageDiv.style.display = 'block';
    hideLoading();
}

function clearError() {
     errorMessageDiv.style.display = 'none';
     errorMessageDiv.textContent = '';
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';
    try {
        return new Date(dateString).toLocaleString();
    } catch (e) {
        return 'Invalid Date';
    }
}

function formatBoolean(value) {
     return value ? '<span style="color: green;">Yes</span>' : '<span style="color: red;">No</span>';
}

function renderPagination(paginationData, containerElement, fetchFunction) {
     containerElement.innerHTML = ''; // Clear previous pagination
     if (!paginationData || paginationData.totalPages <= 1) {
         return; // No pagination needed
     }

     const { currentPage, totalPages } = paginationData;

     const prevButton = document.createElement('button');
     prevButton.textContent = 'Previous';
     prevButton.disabled = currentPage === 1;
     prevButton.addEventListener('click', () => fetchFunction(currentPage - 1));
     containerElement.appendChild(prevButton);

     const pageInfo = document.createElement('span');
     pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;
     containerElement.appendChild(pageInfo);

     const nextButton = document.createElement('button');
     nextButton.textContent = 'Next';
     nextButton.disabled = currentPage === totalPages;
     nextButton.addEventListener('click', () => fetchFunction(currentPage + 1));
     containerElement.appendChild(nextButton);
}

// --- API Fetch Functions ---
async function fetchData(endpoint, page = 1, limit = 25) {
    clearError();
    showLoading();
    try {
        const response = await fetch(`${API_BASE}${endpoint}?page=${page}&limit=${limit}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.status === 401) {
            // Unauthorized, likely expired token
            localStorage.removeItem('adminAuthToken');
            localStorage.removeItem('adminUserEmail');
            window.location.href = '/admin/login';
            return null; // Stop further processing
        }

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.error || data.details || `Failed to fetch data from ${endpoint}`);
        }
        hideLoading();
        return data; // { success: true, data: [...], pagination: {...} }

    } catch (error) {
        console.error(`Error fetching ${endpoint}:`, error);
        showError(error.message);
        hideLoading();
        return null;
    }
}

// --- Data Rendering Functions ---
async function loadUsers(page = 1) {
     usersTableBody.innerHTML = ''; // Clear table
     usersPaginationDiv.innerHTML = ''; // Clear pagination

     const result = await fetchData('/admin-get-users', page);
     if (!result) return;

     if (result.data && result.data.length > 0) {
         result.data.forEach(user => {
             const row = usersTableBody.insertRow();
             row.innerHTML = `
                 <td>${user.userId}</td>
                 <td>${formatBoolean(user.isPremium)}</td>
                 <td>${user.premiumExpiration ? formatDate(user.premiumExpiration) : 'N/A'}</td>
                 <td>${user.emailsToday}</td>
                 <td>${formatDate(user.lastReset)}</td>
                 <td>${formatDate(user.createdAt)}</td>
             `;
         });
         renderPagination(result.pagination, usersPaginationDiv, loadUsers);
     } else {
         usersTableBody.innerHTML = '<tr><td colspan="6">No users found.</td></tr>';
     }
}

async function loadPayments(page = 1) {
     paymentsTableBody.innerHTML = ''; // Clear table
     paymentsPaginationDiv.innerHTML = ''; // Clear pagination

     const result = await fetchData('/admin-get-payments', page);
      if (!result) return;

     if (result.data && result.data.length > 0) {
          result.data.forEach(payment => {
             const row = paymentsTableBody.insertRow();
             // Format amount (assuming paise/cents)
             const formattedAmount = payment.currency === 'INR'
                 ? (payment.amount / 100).toFixed(2)
                 : payment.amount; // Adjust if other currencies are not in smallest unit

             row.innerHTML = `
                 <td>${payment.paymentId}</td>
                 <td>${payment.userId}</td>
                 <td>${payment.gateway}</td>
                 <td>${formattedAmount} ${payment.currency}</td>
                 <td>${payment.status}</td>
                 <td>${formatDate(payment.createdAt)}</td>
                 <td>${formatDate(payment.updatedAt)}</td>
             `;
         });
         renderPagination(result.pagination, paymentsPaginationDiv, loadPayments);
     } else {
         paymentsTableBody.innerHTML = '<tr><td colspan="7">No payments found.</td></tr>';
     }
}


// --- Event Listeners ---
logoutButton.addEventListener('click', () => {
    localStorage.removeItem('adminAuthToken');
    localStorage.removeItem('adminUserEmail');
    window.location.href = '/admin/login';
});

navButtons.forEach(button => {
    button.addEventListener('click', () => {
        // Deactivate all buttons and sections
        navButtons.forEach(btn => btn.classList.remove('active'));
        sections.forEach(sec => sec.classList.remove('active'));

        // Activate clicked button and corresponding section
        button.classList.add('active');
        const sectionId = button.getAttribute('data-section');
        const activeSection = document.getElementById(sectionId);
        if (activeSection) {
             activeSection.classList.add('active');
             // Load data for the activated section if it hasn't been loaded yet
             if (sectionId === 'users-section' && usersTableBody.children.length === 0) {
                 loadUsers();
             } else if (sectionId === 'payments-section' && paymentsTableBody.children.length === 0) {
                  loadPayments();
             }
        }
    });
});

// --- Initial Load ---
// Load data for the default active section (Users)
loadUsers();