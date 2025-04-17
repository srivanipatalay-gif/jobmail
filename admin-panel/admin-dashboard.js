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
    window.location.href = '/admin/login';
} else {
    adminEmailSpan.textContent = localStorage.getItem('adminUserEmail') || 'Admin';
}

// --- Helper Functions ---
function showLoading() {
    loadingIndicator.style.display = 'flex';
    errorMessageDiv.style.display = 'none';
    navButtons.forEach(btn => btn.disabled = true);
}

function hideLoading() {
    loadingIndicator.style.display = 'none';
    navButtons.forEach(btn => btn.disabled = false);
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
    if (!dateString) return '—';
    try {
        return new Date(dateString).toLocaleDateString('en-US', {
            year: 'numeric', month: 'short', day: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: true
        });
    } catch (e) {
        return 'Invalid Date';
    }
}

function formatBoolean(value) {
     return value
        ? '<span class="status status-yes"><i class="fas fa-check-circle"></i> Yes</span>'
        : '<span class="status status-no"><i class="fas fa-times-circle"></i> No</span>';
}

function formatPaymentStatus(status) {
    status = status ? status.toLowerCase() : 'unknown';
    let icon = 'fa-question-circle';
    let className = 'status-unknown';
    if (status === 'success' || status === 'paid' || status === 'captured') {
        icon = 'fa-check-circle';
        className = 'status-success';
    } else if (status === 'pending') {
        icon = 'fa-clock';
        className = 'status-pending';
    } else if (status === 'failed' || status === 'cancelled') {
        icon = 'fa-times-circle';
        className = 'status-failed';
    }
     return `<span class="status ${className}"><i class="fas ${icon}"></i> ${status.charAt(0).toUpperCase() + status.slice(1)}</span>`;
}


function renderPagination(paginationData, containerElement, fetchFunction) {
     containerElement.innerHTML = '';
     if (!paginationData || paginationData.totalPages <= 1) {
         return;
     }

     const { currentPage, totalPages, totalUsers, totalPayments, limit } = paginationData;
     const totalItems = totalUsers ?? totalPayments ?? 0;

     const startItem = (currentPage - 1) * limit + 1;
     const endItem = Math.min(currentPage * limit, totalItems);
     const desc = document.createElement('div');
     desc.className = 'pagination-description';
     desc.textContent = `Showing ${startItem} - ${endItem} of ${totalItems} results`;
     containerElement.appendChild(desc);

     // Buttons Container
     const btnContainer = document.createElement('div');
     btnContainer.className = 'pagination-buttons';

     const prevButton = document.createElement('button');
     prevButton.innerHTML = '<i class="fas fa-chevron-left"></i> Previous';
     prevButton.disabled = currentPage === 1;
     prevButton.addEventListener('click', () => fetchFunction(currentPage - 1));
     btnContainer.appendChild(prevButton);

     const pageInfo = document.createElement('span');
     pageInfo.textContent = `Page ${currentPage} / ${totalPages}`;
     btnContainer.appendChild(pageInfo);

     const nextButton = document.createElement('button');
     nextButton.innerHTML = 'Next <i class="fas fa-chevron-right"></i>';
     nextButton.disabled = currentPage === totalPages;
     nextButton.addEventListener('click', () => fetchFunction(currentPage + 1));
     btnContainer.appendChild(nextButton);

     containerElement.appendChild(btnContainer);
}

// --- API Fetch Functions ---
async function fetchData(endpoint, page = 1, limit = 25) {
    clearError();
    showLoading();
    try {
        const response = await fetch(`${API_BASE}${endpoint}?page=${page}&limit=${limit}`, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/json'
            }
        });

        if (response.status === 401) {
            localStorage.removeItem('adminAuthToken');
            localStorage.removeItem('adminUserEmail');
            window.location.href = '/admin/login';
            return null;
        }

        const contentType = response.headers.get("content-type");
        let data;
        if (contentType && contentType.indexOf("application/json") !== -1) {
            data = await response.json();
        } else {
            const text = await response.text();
            throw new Error(`Received non-JSON response from ${endpoint}: ${text}`);
        }


        if (!response.ok || !data.success) {
            throw new Error(data.error || data.details || `Failed to fetch data from ${endpoint} (Status: ${response.status})`);
        }
        hideLoading();
        return data;

    } catch (error) {
        console.error(`Error fetching ${endpoint}:`, error);
        showError(error.message);
        hideLoading();
        return null;
    }
}

// --- Data Rendering Functions ---
async function loadUsers(page = 1) {
     usersTableBody.innerHTML = '';
     usersPaginationDiv.innerHTML = '';
     const placeholderRow = usersTableBody.closest('table').querySelector('.placeholder-row');
     if(placeholderRow) placeholderRow.style.display = 'table-row';

     const result = await fetchData('/admin-get-users', page);
     if(placeholderRow) placeholderRow.style.display = 'none';
     if (!result) return;

     if (result.data && result.data.length > 0) {
         result.data.forEach(user => {
             const row = usersTableBody.insertRow();
             row.innerHTML = `
                 <td data-label="User ID:">${user.userId}</td>
                 <td data-label="Premium:">${formatBoolean(user.isPremium)}</td>
                 <td data-label="Expires:">${user.premiumExpiration ? formatDate(user.premiumExpiration) : 'N/A'}</td>
                 <td data-label="Emails Today:">${user.emailsToday}</td>
                 <td data-label="Registered:">${formatDate(user.createdAt)}</td>
             `;
         });
         renderPagination(result.pagination, usersPaginationDiv, loadUsers);
     } else {
         usersTableBody.innerHTML = '<tr><td colspan="5">No users found.</td></tr>';
     }
}

async function loadPayments(page = 1) {
     paymentsTableBody.innerHTML = '';
     paymentsPaginationDiv.innerHTML = '';
     const placeholderRow = paymentsTableBody.closest('table').querySelector('.placeholder-row');
     if(placeholderRow) placeholderRow.style.display = 'table-row';

     const result = await fetchData('/admin-get-payments', page);
     if(placeholderRow) placeholderRow.style.display = 'none';
     if (!result) return;

     if (result.data && result.data.length > 0) {
          result.data.forEach(payment => {
             const row = paymentsTableBody.insertRow();
             const formattedAmount = (payment.amount / 100).toLocaleString('en-IN', { style: 'currency', currency: payment.currency }); // Format currency

             row.innerHTML = `
                 <td data-label="Payment ID:">${payment.paymentId}</td>
                 <td data-label="User ID:">${payment.userId}</td>
                 <td data-label="Gateway:">${payment.gateway}</td>
                 <td data-label="Amount:">${formattedAmount}</td>
                 <td data-label="Status:">${formatPaymentStatus(payment.status)}</td>
                 <td data-label="Created:">${formatDate(payment.createdAt)}</td>
             `;
         });
         renderPagination(result.pagination, paymentsPaginationDiv, loadPayments);
     } else {
         paymentsTableBody.innerHTML = '<tr><td colspan="6">No payments found.</td></tr>';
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
        navButtons.forEach(btn => btn.classList.remove('active'));
        sections.forEach(sec => sec.classList.remove('active'));

        button.classList.add('active');
        const sectionId = button.getAttribute('data-section');
        const activeSection = document.getElementById(sectionId);
        if (activeSection) {
             activeSection.classList.add('active');
             if (sectionId === 'users-section') {
                const isEmpty = !usersTableBody.querySelector('tr:not(.placeholder-row)') || usersTableBody.textContent.includes("No users found");
                if (isEmpty) loadUsers();
             } else if (sectionId === 'payments-section') {
                 const isEmpty = !paymentsTableBody.querySelector('tr:not(.placeholder-row)') || paymentsTableBody.textContent.includes("No payments found");
                 if (isEmpty) loadPayments();
             }
        }
    });
});

if (!token) {
    console.error("No auth token found on dashboard load, redirecting.");
    window.location.href = '/admin/login';
} else {
    loadUsers();
}