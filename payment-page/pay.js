// Server/JobMail_AI/payment-page/pay.js

document.addEventListener('DOMContentLoaded', async () => {
    const statusMessage = document.getElementById('status-message');
    const paymentDetailsDiv = document.getElementById('payment-details');
    const payButton = document.getElementById('pay-button');
    const processingMessage = document.getElementById('processing-message');
    const successMessage = document.getElementById('success-message');
    const errorMessage = document.getElementById('error-message');
    const errorDetailsP = document.getElementById('error-details');
    const activationStatusSpan = document.getElementById('activation-status');

    // --- Helper Functions ---
    function showSection(sectionId) {
        statusMessage.style.display = 'none';
        paymentDetailsDiv.style.display = 'none';
        processingMessage.style.display = 'none';
        successMessage.style.display = 'none';
        errorMessage.style.display = 'none';
        if (document.getElementById(sectionId)) {
            document.getElementById(sectionId).style.display = 'block';
        }
    }

    // --- Main Logic ---
    showSection('status-message');
    const urlParams = new URLSearchParams(window.location.search);
    const paymentId = urlParams.get('paymentId');

    if (!paymentId) {
        statusMessage.textContent = 'Error: Missing Payment ID.';
        showSection('status-message');
        return;
    }

    let paymentData; // To store data like userId for polling

    // 1. Fetch Payment Details from our Backend
    try {
        // Use relative path for functions when hosted on Netlify
        const response = await fetch(`/.netlify/functions/get-payment-details?paymentId=${paymentId}`);
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: `Server error (${response.status})` }));
            throw new Error(errorData.error || 'Failed to fetch payment details');
        }
        paymentData = await response.json(); // Expects { success: true, gateway, razorpayOrderId, razorpayKeyId, amount, currency, status, userId }

        if (!paymentData.success || paymentData.gateway !== 'razorpay' || paymentData.status !== 'pending') {
            throw new Error(paymentData.error || 'Invalid or already processed payment ID.');
        }

        // Update UI
        document.getElementById('amount').textContent = (paymentData.amount / 100).toFixed(2); // Convert paise to currency unit
        document.getElementById('currency').textContent = paymentData.currency;
        paymentDetailsDiv.style.display = 'block';
        statusMessage.style.display = 'none';
        payButton.disabled = false;

    } catch (error) {
        console.error("Error fetching payment details:", error);
        statusMessage.textContent = `Error: ${error.message}`;
        showSection('status-message');
        return;
    }

    // 2. Setup Pay Button Listener
    payButton.addEventListener('click', () => {
        const options = {
            key: paymentData.razorpayKeyId, // Razorpay Key ID fetched from backend
            amount: paymentData.amount,     // Amount in paise fetched from backend
            currency: paymentData.currency, // Currency fetched from backend
            name: "JobMail AI",
            description: "Premium Monthly Subscription",
            image: "/icon.png", // Optional: Add your logo URL (relative if hosted with Netlify)
            order_id: paymentData.razorpayOrderId, // Order ID fetched from backend
            handler: function (response) {
                // Payment Successful (Client-Side Confirmation)
                console.log("Razorpay Success Response:", response);
                showSection('processing-message'); // Show processing briefly

                // We don't need server-side verification here now, rely on webhook.
                // Just show success message and start polling.
                setTimeout(() => { // Give a slight delay
                     showSection('success-message');
                     startPollingForActivation(paymentData.userId);
                }, 1500);
            },
            prefill: {
                // Optional: Prefill user details if available
                // name: "...",
                // email: "...",
                // contact: "..."
            },
            notes: {
                // Optional notes
                 paymentId: paymentId,
                 userId: paymentData.userId
            },
            theme: {
                color: "#5e72e4"
            },
            modal: {
                ondismiss: function () {
                     console.log('Razorpay checkout modal dismissed.');
                     errorDetailsP.textContent = "Payment process was cancelled.";
                     showSection('error-message');
                 }
            }
        };

        const rzp = new Razorpay(options);
        rzp.on('payment.failed', function (response) {
            console.error("Razorpay Failed Response:", response);
            errorDetailsP.textContent = `Payment failed: ${response.error.description} (Code: ${response.error.code})`;
            showSection('error-message');
        });

        // Open Razorpay Checkout
        rzp.open();
    });


    // 3. Polling Function for Activation Status
    async function checkActivationStatus(userId) {
        console.log(`Polling for activation status for user ${userId}...`);
         try {
            const response = await fetch(`/.netlify/functions/get-user-status?userId=${userId}`);
            if (!response.ok) {
                 console.warn(`Polling: Status check failed (${response.status})`);
                 return false; // Continue polling
            }
            const userData = await response.json();
            if (userData && userData.usage && userData.usage.isPremium) {
                console.log("Polling: Premium status confirmed!");
                return true; // Premium is active
            } else {
                 console.log("Polling: Premium not yet active.");
                 return false; // Continue polling
            }
         } catch (error) {
            console.error("Polling error:", error);
            return false; // Continue polling on error
         }
    }

    function startPollingForActivation(userId) {
         activationStatusSpan.textContent = "Checking activation...";
         let attempts = 0;
         const maxAttempts = 24; // Poll for 2 minutes (24 * 5 seconds)
         const intervalId = setInterval(async () => {
             attempts++;
             const isActive = await checkActivationStatus(userId);
             if (isActive) {
                 clearInterval(intervalId);
                 activationStatusSpan.textContent = "Premium Activated!";
                 activationStatusSpan.style.color = 'green';
             } else if (attempts >= maxAttempts) {
                 clearInterval(intervalId);
                 activationStatusSpan.textContent = "Activation taking longer than expected. Please check the extension later.";
                  activationStatusSpan.style.color = 'orange';
             }
         }, 5000); // Poll every 5 seconds
    }

});