document.addEventListener('DOMContentLoaded', async () => {
    const statusMessage = document.getElementById('status-message');
    const paymentDetailsDiv = document.getElementById('payment-details');
    const processingMessage = document.getElementById('processing-message');
    const successMessage = document.getElementById('success-message');
    const errorMessage = document.getElementById('error-message');
    const errorDetailsP = document.getElementById('error-details');
    const activationStatusSpan = document.getElementById('activation-status');
    const alreadyPaidMessage = document.getElementById('already-paid-message');

    const razorpaySection = document.getElementById('razorpay-payment-section');
    const razorpayPayButton = document.getElementById('razorpay-pay-button');
    const paypalSection = document.getElementById('paypal-payment-section');
    const paypalButtonContainer = document.getElementById('paypal-button-container');

    let paymentData = null;
    let internalPaymentId = null;

    function showSection(sectionId) {
        statusMessage.style.display = 'none';
        paymentDetailsDiv.style.display = 'none';
        processingMessage.style.display = 'none';
        successMessage.style.display = 'none';
        errorMessage.style.display = 'none';
        alreadyPaidMessage.style.display = 'none';

        razorpaySection.style.display = 'none';
        paypalSection.style.display = 'none';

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
        if (!userId) {
            console.warn("Cannot start polling without userId.");
            activationStatusSpan.textContent = "Cannot check activation (missing user info).";
            return;
        }
        activationStatusSpan.textContent = "Checking activation status...";
        activationStatusSpan.style.color = '';
        let attempts = 0;
        const maxAttempts = 60;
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
         }, 5000);
    }

    showSection('status-message');
    const urlParams = new URLSearchParams(window.location.search);
    internalPaymentId = urlParams.get('paymentId');

    if (!internalPaymentId) {
        statusMessage.textContent = 'Error: Missing required Payment ID.';
        showSection('status-message');
        return;
    }

    try {
        const response = await fetch(`/.netlify/functions/get-payment-details?paymentId=${internalPaymentId}`);

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: `Server error (${response.status})` }));
            if (errorData.status === 'success') {
                 showSection('already-paid-message');
            } else if (errorData.status === 'failed' || errorData.status === 'cancelled') {
                 errorDetailsP.textContent = errorData.error || `Payment was previously ${errorData.status}.`;
                 showSection('error-message');
            } else {
                 throw new Error(errorData.error || 'Failed to fetch payment details');
            }
            return;
        }

        paymentData = await response.json();

        if (!paymentData.success) {
             throw new Error(paymentData.error || 'Invalid payment data received.');
        }

        if (paymentData.status === 'success') {
             showSection('already-paid-message');
             // Optionally start polling here too, though webhook should handle activation
             // startPollingForActivation(paymentData.userId);
             return;
        } else if (paymentData.status !== 'pending') {
             errorDetailsP.textContent = `Payment status is '${paymentData.status}'. Cannot proceed.`;
             showSection('error-message');
             return;
        }

        // --- If status is pending, proceed to show payment options ---
                // --- Update Price Display ---
                const discountedAmount = paymentData.amount; // The actual amount to be charged
                const originalAmount = paymentData.originalAmount; // The fetched original amount
                const currency = paymentData.currency;
        
                // Format discounted amount (what the user pays)
                document.getElementById('amount').textContent = (discountedAmount / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                document.getElementById('currency').textContent = currency;
        
                // Format and display original amount (with strikethrough via CSS)
                if (originalAmount !== null) {
                     document.getElementById('original-amount').textContent = (originalAmount / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                } else {
                     // Hide original price element if calculation failed (optional)
                     document.querySelector('.original-price').style.display = 'none';
                     console.warn("Original amount missing, hiding element.");
                }
                // --- End Price Display Update ---

        showSection('payment-details');

        // --- Initialize Correct Gateway ---
        if (paymentData.gateway === 'razorpay') {
            if (!paymentData.razorpayKeyId || !paymentData.razorpayOrderId) {
                 throw new Error('Missing Razorpay configuration data.');
            }
            razorpaySection.style.display = 'block';
            razorpayPayButton.disabled = false;
            initializeRazorpay();
        } else if (paymentData.gateway === 'paypal') {
            if (!paymentData.paypalClientId || !paymentData.paypalOrderId) {
                 throw new Error('Missing PayPal configuration data.');
            }
            paypalSection.style.display = 'block';
            initializePayPal();
        } else {
            throw new Error(`Unsupported payment gateway: ${paymentData.gateway}`);
        }

    } catch (error) {
        console.error("Error fetching payment details or initializing gateway:", error);
        statusMessage.textContent = `Error: ${error.message}`;
        showSection('status-message');
    }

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
                            // Optional: Add prefill data if available
                        },
                        notes: {
                             paymentId: internalPaymentId,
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
                    createOrder: function(data, actions) {
                        console.log("PayPal createOrder called. Using Order ID:", paymentData.paypalOrderId);
                        return paymentData.paypalOrderId;
                    },

                    onApprove: function(data, actions) {
                        console.log("PayPal onApprove data:", data);
                        showSection('processing-message');

                        return fetch('/.netlify/functions/capture-paypal-payment', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ paypalOrderId: data.orderID })
                        })
                        .then(response => response.json())
                        .then(captureResult => {
                            console.log("Backend Capture Response:", captureResult);
                            if (captureResult.success) {
                                showSection('success-message');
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

                    onCancel: function (data) {
                        console.log("PayPal payment cancelled:", data);
                        errorDetailsP.textContent = "Payment process was cancelled.";
                        showSection('error-message');
                    },

                    onError: function (error) {
                        console.error("PayPal Button Error:", error);
                        errorDetailsP.textContent = `An error occurred during checkout: ${error.message}. Please try again.`;
                        showSection('error-message');
                    }
                }).render('#paypal-button-container')
                .catch(renderError => {
                    console.error("Error rendering PayPal buttons:", renderError);
                    errorDetailsP.textContent = `Could not render PayPal buttons: ${renderError.message}`;
                    showSection('error-message');
                     paypalSection.innerHTML = '<p style="color: red;">Error loading PayPal buttons.</p>';
                });
            })
            .catch(error => {
                 console.error("Failed to load PayPal SDK:", error);
                 errorDetailsP.textContent = "Could not load payment gateway script.";
                 showSection('error-message');
                 paypalSection.innerHTML = '<p style="color: red;">Error loading PayPal script.</p>';
            });
    }

});