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

    let paymentData;

    try {
        const response = await fetch(`/.netlify/functions/get-payment-details?paymentId=${paymentId}`);
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: `Server error (${response.status})` }));
            throw new Error(errorData.error || 'Failed to fetch payment details');
        }
        paymentData = await response.json();

        if (!paymentData.success || paymentData.gateway !== 'razorpay' || paymentData.status !== 'pending') {
            throw new Error(paymentData.error || 'Invalid or already processed payment ID.');
        }

        document.getElementById('amount').textContent = (paymentData.amount / 100).toFixed(2);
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

    payButton.addEventListener('click', () => {
        const options = {
            key: paymentData.razorpayKeyId, 
            amount: paymentData.amount,    
            currency: paymentData.currency, 
            name: "JobMail AI",
            description: "Premium Monthly Subscription",
            image: "/icon.png", 
            order_id: paymentData.razorpayOrderId, 
            handler: function (response) {
                console.log("Razorpay Success Response:", response);
                showSection('processing-message'); 

                setTimeout(() => {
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

        rzp.open();
    });


    async function checkActivationStatus(userId) {
        console.log(`Polling for activation status for user ${userId}...`);
         try {
            const response = await fetch(`/.netlify/functions/get-user-status?userId=${userId}`);
            if (!response.ok) {
                 console.warn(`Polling: Status check failed (${response.status})`);
                 return false;
            }
            const userData = await response.json();
            if (userData && userData.usage && userData.usage.isPremium) {
                console.log("Polling: Premium status confirmed!");
                return true;
            } else {
                 console.log("Polling: Premium not yet active.");
                 return false;
            }
         } catch (error) {
            console.error("Polling error:", error);
            return false;
         }
    }

    function startPollingForActivation(userId) {
         activationStatusSpan.textContent = "Checking activation...";
         let attempts = 0;
         const maxAttempts = 60;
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
         }, 5000);
    }

});