// File: /AI Email Extension Dev - Migration - Copy/Server/JobMail_AI/payment-page/pay.js

document.addEventListener('DOMContentLoaded', async () => {
    const statusMessage = document.getElementById('status-message');
    const paymentDetailsDiv = document.getElementById('payment-details');
    const processingMessage = document.getElementById('processing-message');
    const successMessage = document.getElementById('success-message');
    const errorMessage = document.getElementById('error-message');
    const errorDetailsP = document.getElementById('error-details');
    const activationStatusSpan = document.getElementById('activation-status');
    const alreadyPaidMessage = document.getElementById('already-paid-message');

    // Specific Gateway Sections
    const razorpaySection = document.getElementById('razorpay-payment-section');
    const razorpayPayButton = document.getElementById('razorpay-pay-button');
    const paypalSection = document.getElementById('paypal-payment-section');
    const paypalButtonContainer = document.getElementById('paypal-button-container');

    let paymentData = null; // Store fetched payment data globally in this scope
    let internalPaymentId = null; // Store our internal paymentId

    // --- Helper Functions ---
    function showSection(sectionId) {
        // Hide all major sections first
        statusMessage.style.display = 'none';
        paymentDetailsDiv.style.display = 'none';
        processingMessage.style.display = 'none';
        successMessage.style.display = 'none';
        errorMessage.style.display = 'none';
        alreadyPaidMessage.style.display = 'none';

        // Hide specific gateway sections within payment details
        razorpaySection.style.display = 'none';
        paypalSection.style.display = 'none';

        // Show the requested major section
        const sectionElement = document.getElementById(sectionId);
        if (sectionElement) {
            sectionElement.style.display = 'block';
        }
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = reject;
            document.body.appendChild(script);
        });
    }

    async function checkActivationStatus(userId) {
        console.log(`Polling for activation status for user ${userId}...`);
         try {
            // Use the same endpoint as background script for consistency
            const response = await fetch(`/.netlify/functions/get-user-status?userId=${userId}`);
            if (!response.ok) {
                 console.warn(`Polling: Status check failed (${response.status})`);
                 return false; // Don't update status text on failure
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
        if (!userId) {
            console.warn("Cannot start polling without userId.");
            activationStatusSpan.textContent = "Cannot check activation (missing user info).";
            return;
        }
        activationStatusSpan.textContent = "Checking activation status...";
        activationStatusSpan.style.color = ''; // Reset color
        let attempts = 0;
        const maxAttempts = 60; // Poll for 5 minutes (60 * 5s)
        const intervalId = setInterval(async () => {
             attempts++;
             const isActive = await checkActivationStatus(userId);
             if (isActive) {
                 clearInterval(intervalId);
                 activationStatusSpan.textContent = "Premium Activated! You can close this page.";
                 activationStatusSpan.style.color = 'green';
             } else if (attempts >= maxAttempts) {
                 clearInterval(intervalId);
                 activationStatusSpan.textContent = "Activation taking longer than expected. Please check the extension later or contact support if needed.";
                 activationStatusSpan.style.color = 'orange';
             } else {
                 // Optional: Update status while polling
                 // activationStatusSpan.textContent = `Checking activation status... (Attempt ${attempts}/${maxAttempts})`;
             }
         }, 5000); // Check every 5 seconds
    }


    // --- Main Logic ---
    showSection('status-message'); // Show loading initially
    const urlParams = new URLSearchParams(window.location.search);
    internalPaymentId = urlParams.get('paymentId'); // Get our internal payment ID

    if (!internalPaymentId) {
        statusMessage.textContent = 'Error: Missing required Payment ID.';
        showSection('status-message'); // Keep showing status
        return;
    }

    // Fetch Payment Details from Backend
    try {
        const response = await fetch(`/.netlify/functions/get-payment-details?paymentId=${internalPaymentId}`);

        if (!response.ok) {
            // Handle cases like 404 Not Found or 400 Bad Request (e.g., already failed/cancelled)
            const errorData = await response.json().catch(() => ({ error: `Server error (${response.status})` }));
             // Check if the backend specifically sent a status for already paid/failed
            if (errorData.status === 'success') {
                 showSection('already-paid-message');
            } else if (errorData.status === 'failed' || errorData.status === 'cancelled') {
                 errorDetailsP.textContent = errorData.error || `Payment was previously ${errorData.status}.`;
                 showSection('error-message');
            } else {
                 throw new Error(errorData.error || 'Failed to fetch payment details');
            }
            return; // Stop further processing if already handled
        }

        paymentData = await response.json();

        if (!paymentData.success) {
             // Should be caught by !response.ok, but as fallback
             throw new Error(paymentData.error || 'Invalid payment data received.');
        }

        // --- Handle different payment statuses fetched ---
        if (paymentData.status === 'success') {
             showSection('already-paid-message');
             // Optionally start polling here too, though webhook should handle activation
             // startPollingForActivation(paymentData.userId);
             return; // Stop processing
        } else if (paymentData.status !== 'pending') {
             // Handle unexpected statuses like failed/cancelled if not caught by !response.ok
             errorDetailsP.textContent = `Payment status is '${paymentData.status}'. Cannot proceed.`;
             showSection('error-message');
             return; // Stop processing
        }

        // --- If status is pending, proceed to show payment options ---
        document.getElementById('amount').textContent = (paymentData.amount / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        document.getElementById('currency').textContent = paymentData.currency;

        showSection('payment-details'); // Show the details container

        // --- Initialize Correct Gateway ---
        if (paymentData.gateway === 'razorpay') {
            if (!paymentData.razorpayKeyId || !paymentData.razorpayOrderId) {
                 throw new Error('Missing Razorpay configuration data.');
            }
            razorpaySection.style.display = 'block'; // Show Razorpay button section
            razorpayPayButton.disabled = false; // Enable the button
            initializeRazorpay();
        } else if (paymentData.gateway === 'paypal') {
            if (!paymentData.paypalClientId || !paymentData.paypalOrderId) {
                 throw new Error('Missing PayPal configuration data.');
            }
            paypalSection.style.display = 'block'; // Show PayPal button container
            initializePayPal();
        } else {
            throw new Error(`Unsupported payment gateway: ${paymentData.gateway}`);
        }

    } catch (error) {
        console.error("Error fetching payment details or initializing gateway:", error);
        statusMessage.textContent = `Error: ${error.message}`;
        showSection('status-message'); // Show error in the status area
    }

    // --- Razorpay Initialization and Handling ---
    function initializeRazorpay() {
        loadScript('https://checkout.razorpay.com/v1/checkout.js')
            .then(() => {
                razorpayPayButton.addEventListener('click', () => {
                    const options = {
                        key: paymentData.razorpayKeyId,
                        amount: paymentData.amount,
                        currency: paymentData.currency,
                        name: "JobMail AI",
                        description: "Premium Monthly Subscription",
                        image: "/icon.png", // Make sure this path is correct relative to domain root
                        order_id: paymentData.razorpayOrderId,
                        handler: function (response) {
                            console.log("Razorpay Success Response:", response);
                            showSection('processing-message');
                            // Webhook should handle DB update. Poll for visual confirmation.
                            setTimeout(() => {
                                 showSection('success-message');
                                 startPollingForActivation(paymentData.userId);
                            }, 1500); // Small delay to allow webhook processing maybe
                        },
                        prefill: {
                            // Optional: Add prefill data if available
                        },
                        notes: {
                             paymentId: internalPaymentId, // Pass our internal ID
                             userId: paymentData.userId
                        },
                        theme: {
                            color: "#5e72e4"
                        },
                        modal: {
                            ondismiss: function () {
                                 console.log('Razorpay checkout modal dismissed.');
                                 errorDetailsP.textContent = "Payment process was cancelled or closed.";
                                 showSection('error-message');
                             }
                        }
                    };

                    try {
                        const rzpInstance = new Razorpay(options);
                        rzpInstance.on('payment.failed', function (response) {
                            console.error("Razorpay Failed Response:", response);
                            errorDetailsP.textContent = `Payment failed: ${response.error.description} (Code: ${response.error.code})`;
                            showSection('error-message');
                            // Optional: Update backend status to failed? Depends on requirements.
                        });
                        rzpInstance.open();
                    } catch (rzpError) {
                         console.error("Error initializing Razorpay instance:", rzpError);
                         errorDetailsP.textContent = `Could not initiate Razorpay checkout: ${rzpError.message}`;
                         showSection('error-message');
                    }
                });
            })
            .catch(error => {
                 console.error("Failed to load Razorpay SDK:", error);
                 errorDetailsP.textContent = "Could not load payment gateway script.";
                 showSection('error-message');
                 razorpayPayButton.disabled = true;
            });
    }

    // --- PayPal Initialization and Handling ---
    function initializePayPal() {
        loadScript(`https://www.paypal.com/sdk/js?client-id=${paymentData.paypalClientId}&currency=${paymentData.currency}`)
            .then(() => {
                if (!window.paypal) {
                     throw new Error("PayPal SDK loaded but 'paypal' object not found.");
                }
                paypal.Buttons({
                    // --- createOrder ---
                    // Tells the SDK to use the Order ID created on your server
                    createOrder: function(data, actions) {
                        console.log("PayPal createOrder called. Using Order ID:", paymentData.paypalOrderId);
                        return paymentData.paypalOrderId;
                    },

                    // --- onApprove ---
                    // Called when the buyer approves the payment in the PayPal modal
                    onApprove: function(data, actions) {
                        console.log("PayPal onApprove data:", data); // Contains orderID, payerID etc.
                        showSection('processing-message'); // Show processing message

                        // Call your backend to capture the payment
                        return fetch('/.netlify/functions/capture-paypal-payment', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ paypalOrderId: data.orderID }) // Send PayPal's Order ID
                        })
                        .then(response => response.json())
                        .then(captureResult => {
                            console.log("Backend Capture Response:", captureResult);
                            if (captureResult.success) {
                                showSection('success-message');
                                // Start polling for visual confirmation, although backend should have updated user
                                startPollingForActivation(paymentData.userId);
                            } else {
                                throw new Error(captureResult.error || 'Payment capture failed on server.');
                            }
                        })
                        .catch(captureError => {
                             console.error("Error capturing payment:", captureError);
                             errorDetailsP.textContent = `Payment approved but failed to finalize: ${captureError.message}. Please contact support.`;
                             showSection('error-message');
                        });
                    },

                    // --- onCancel ---
                    // Called when the buyer cancels the payment in the PayPal modal
                    onCancel: function (data) {
                        console.log("PayPal payment cancelled:", data);
                        errorDetailsP.textContent = "Payment process was cancelled.";
                        showSection('error-message');
                        // Optional: Update backend status to cancelled?
                    },

                    // --- onError ---
                    // Handles errors during the PayPal checkout flow (e.g., validation, API errors)
                    onError: function (error) {
                        console.error("PayPal Button Error:", error);
                        errorDetailsP.textContent = `An error occurred during checkout: ${error.message}. Please try again.`;
                        showSection('error-message');
                    }
                }).render('#paypal-button-container') // Render the buttons in the container div
                .catch(renderError => {
                    console.error("Error rendering PayPal buttons:", renderError);
                    errorDetailsP.textContent = `Could not render PayPal buttons: ${renderError.message}`;
                    showSection('error-message');
                     paypalSection.innerHTML = '<p style="color: red;">Error loading PayPal buttons.</p>'; // Show error inside container
                });
            })
            .catch(error => {
                 console.error("Failed to load PayPal SDK:", error);
                 errorDetailsP.textContent = "Could not load payment gateway script.";
                 showSection('error-message');
                 paypalSection.innerHTML = '<p style="color: red;">Error loading PayPal script.</p>';
            });
    }

}); // End DOMContentLoaded