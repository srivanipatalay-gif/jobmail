const { connectToDatabase } = require('./utils/database');
const { v4: uuidv4 } = require('uuid');
const Razorpay = require('razorpay');
const fetch = require('node-fetch');
const { Buffer } = require('buffer'); // Needed for Basic Auth encoding for PayPal token

// --- PayPal API Helper ---
const PAYPAL_API_BASE = process.env.PAYPAL_ENVIRONMENT === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';

async function getPayPalAccessToken() {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error('PayPal Client ID or Secret environment variables not configured');
    }

    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    try {
        const response = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Accept-Language': 'en_US',
                'Authorization': `Basic ${auth}`, 
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: 'grant_type=client_credentials',
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ message: 'Failed to parse error response' }));
            console.error("PayPal Auth Error Response:", errorData);
            throw new Error(`Failed to get PayPal access token: ${response.status} ${response.statusText} - ${errorData.error_description || errorData.message || JSON.stringify(errorData)}`);
        }

        const data = await response.json();
        return data.access_token;
    } catch (error) {
        console.error("Error occurred while fetching PayPal access token:", error);
        throw error;
    }
}

const requiredEnvVars = [
    'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'PREMIUM_PRICE_INR',
    'APP_BASE_URL', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET',
    'PREMIUM_PRICE_USD', 'MONGODB_URI'
];
const missingEnvVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingEnvVars.length > 0) {
    console.error(`FATAL ERROR: Missing required environment variables: ${missingEnvVars.join(', ')}`);
}

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return {
            statusCode: 405,
            body: JSON.stringify({ error: 'Method Not Allowed. Only POST requests are accepted.' })
        };
    }

    let requestBody;
    try {
        requestBody = JSON.parse(event.body);
    } catch (error) {
        console.error("Error parsing request body:", error);
        return {
            statusCode: 400,
            body: JSON.stringify({ error: 'Invalid JSON request body.' })
        };
    }

    const { userId } = requestBody;

    if (!userId) {
        return {
            statusCode: 400,
            body: JSON.stringify({ error: 'Missing required field: userId.' })
        };
    }

    let db;
    const paymentId = uuidv4();
    const appBaseUrl = process.env.APP_BASE_URL || '';
    if (!appBaseUrl) {
         console.error("FATAL: APP_BASE_URL environment variable is not set.");
         return {
             statusCode: 500,
             body: JSON.stringify({ error: 'Server configuration error: Missing application base URL.'}),
             headers: { 'Content-Type': 'application/json' }
            };
    }
    const paymentPageUrl = `${appBaseUrl}/pay?paymentId=${paymentId}`;

    try {
        db = await connectToDatabase();
        const usersCollection = db.collection('users');

        const user = await usersCollection.findOne({ userId: userId });
        if (!user) {
            console.warn(`Payment initiation attempt for non-existent User ID: ${userId}`);
            return {
                statusCode: 404,
                body: JSON.stringify({ error: 'User associated with the provided ID was not found.' })
            };
        }

        const clientIpAddress = event.headers['x-nf-client-connection-ip']
        || event.headers['client-ip']
        || event.headers['x-forwarded-for']?.split(',')[0].trim()
        || '127.0.0.1';

        const apiUrl = `http://ip-api.com/json/${clientIpAddress}`;
        console.log(`Attempting IP-based country detection using URL: ${apiUrl}`);
        const ipApiResponse = await fetch(apiUrl);
        if (ipApiResponse.ok) {
            const ipData = await ipApiResponse.json();
            console.log("ip-api.com response:", JSON.stringify(ipData));
            if (ipData.status === 'success') {
                countryCode = ipData.countryCode || 'UNKNOWN'; // Field name is countryCode
            } else {
                console.warn(`ip-api.com returned error status: ${ipData.message}`);
                countryCode = 'UNKNOWN';
            }
            console.log(`Detected Country: ${countryCode} for User ID: ${userId}`);
        } else {
            // ... handle fetch failure ...
            countryCode = 'UNKNOWN';
        }

        const paymentsCollection = db.collection('payments');

        // --- Gateway Decision Logic ---
        if (countryCode === 'IN') {
            // --- Razorpay Flow (India) ---
            console.log(`Initiating Razorpay payment for User ID: ${userId} (Country: IN)`);
            const amountINR = parseInt(process.env.PREMIUM_PRICE_INR || '17000', 10); // Amount in paise
            const currencyINR = 'INR';

            // Initialize Razorpay instance
            const razorpayInstance = new Razorpay({
                key_id: process.env.RAZORPAY_KEY_ID,
                key_secret: process.env.RAZORPAY_KEY_SECRET,
            });

            // Prepare options for Razorpay order creation
            const razorpayOptions = {
                amount: amountINR,
                currency: currencyINR,
                receipt: paymentId, // Use our internal ID as the receipt
                notes: {
                    paymentId: paymentId, // Pass our internal ID in notes
                    userId: userId
                }
            };

            // Create the order with Razorpay API
            const order = await razorpayInstance.orders.create(razorpayOptions);

            // Check for errors during Razorpay order creation
            if (!order || order.error) {
                 console.error("Razorpay order creation failed:", order);
                 // Throw specific error to be caught by the main catch block
                 throw new Error(order.error?.description || 'Razorpay order creation failed');
            }

            // Prepare the payment record for our database
            const paymentRecord = {
                userId: userId,
                paymentId: paymentId,
                gateway: 'razorpay',
                gatewayOrderId: order.id, // Store Razorpay's order ID
                amount: amountINR,
                currency: currencyINR,
                status: 'pending', // Initial status
                createdAt: new Date(),
                updatedAt: new Date(),
            };
            // Insert the pending payment record
            await paymentsCollection.insertOne(paymentRecord);
            console.log(`Pending Razorpay payment ${paymentId} created for user ${userId}, Razorpay Order ID: ${order.id}`);

            // Return success with the payment page URL for Razorpay flow
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    paymentId: paymentId, // Our internal ID
                    gateway: 'razorpay',
                    paymentPageUrl: paymentPageUrl // URL to our /pay page
                }),
                headers: { 'Content-Type': 'application/json' }
            };

        } else {
            // --- PayPal Checkout Flow (Non-India) ---
            console.log(`Initiating PayPal Checkout payment for User ID: ${userId} (Country: ${countryCode})`);
            const amountUSD = process.env.PREMIUM_PRICE_USD || '1.99'; // Amount in USD
            const currencyUSD = 'USD';

            // 1. Get PayPal Access Token
            console.log("Getting PayPal Access Token...");
            const accessToken = await getPayPalAccessToken();
            console.log("PayPal Access Token obtained.");

            // 2. Prepare PayPal Order Payload
            const orderPayload = {
                intent: 'CAPTURE', // We intend to capture the payment immediately after approval
                purchase_units: [{
                    amount: {
                        currency_code: currencyUSD,
                        value: amountUSD, // The actual amount
                    },
                    description: 'JobMail AI Premium (Monthly Subscription)', // Description shown to user
                    custom_id: paymentId, // Pass our internal payment ID for tracking
                    // soft_descriptor: 'JobMailAI' // Optional: Text appearing on card statements
                }],
                application_context: {
                    // Optional context settings
                    brand_name: 'JobMail AI', // Your brand name displayed during checkout
                    user_action: 'PAY_NOW', // Customize button text slightly ('Pay Now' vs 'Continue')
                    shipping_preference: 'NO_SHIPPING', // We are selling a digital service
                    // return_url and cancel_url are less critical here as SDK handles redirects/callbacks,
                    // but can be set as fallbacks if needed.
                    // return_url: `${appBaseUrl}/payment-success-fallback.html`,
                    // cancel_url: `${appBaseUrl}/payment-cancel-fallback.html`,
                }
            };

            // 3. Create PayPal Order via REST API
            console.log("Creating PayPal order via API...");
            const createOrderResponse = await fetch(`${PAYPAL_API_BASE}/v2/checkout/orders`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`,
                    // 'PayPal-Request-Id': uuidv4() // Optional header for idempotency
                },
                body: JSON.stringify(orderPayload),
            });

            const orderData = await createOrderResponse.json();

            // Check if PayPal order creation was successful
            if (!createOrderResponse.ok) {
                console.error("PayPal Create Order API Error Response:", orderData);
                throw new Error(`Failed to create PayPal order: ${createOrderResponse.status} ${createOrderResponse.statusText} - ${orderData.message || JSON.stringify(orderData.details)}`);
            }

            // Extract the PayPal Order ID from the successful response
            const paypalOrderId = orderData.id;
            console.log(`PayPal Order created successfully via API: ${paypalOrderId}`);

            // 4. Save Pending Payment Record to our Database
            const paymentRecord = {
                userId: userId,
                paymentId: paymentId, // Our internal ID
                gateway: 'paypal',
                gatewayOrderId: paypalOrderId, // Store PayPal's Order ID
                amount: Math.round(parseFloat(amountUSD) * 100), // Store consistently as integer cents
                currency: currencyUSD,
                status: 'pending', // Initial status
                createdAt: new Date(),
                updatedAt: new Date(),
            };
            await paymentsCollection.insertOne(paymentRecord);
            console.log(`Pending PayPal payment ${paymentId} created for user ${userId}, PayPal Order ID: ${paypalOrderId}`);

            // 5. Return success with PayPal Order ID and Payment Page URL
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    paymentId: paymentId, // Our internal ID
                    gateway: 'paypal',
                    paypalOrderId: paypalOrderId, // PayPal's order ID for the JS SDK
                    paymentPageUrl: paymentPageUrl // URL to our /pay page
                }),
                headers: { 'Content-Type': 'application/json' }
            };
        }

    } catch (error) {
        // --- Centralized Error Handling ---
        console.error(`Error during payment initiation for User ID ${userId} (Internal Payment ID: ${paymentId}):`, error);

        // Optional: Attempt to clean up pending payment record if database connection was established
        if (db && paymentId) {
            try {
                console.log(`Attempting cleanup for failed payment initiation ${paymentId}`);
                // Delete the record only if it's still pending to avoid deleting successful/failed ones
                await db.collection('payments').deleteOne({ paymentId: paymentId, status: 'pending' });
                console.log(`Cleanup successful for payment record ${paymentId}.`);
            } catch (cleanupError) {
                // Log cleanup error but don't let it mask the original error
                console.error(`Failed to cleanup pending payment record ${paymentId}:`, cleanupError);
            }
        }

        // Return a generic server error response
        return {
            statusCode: 500, // Internal Server Error
            body: JSON.stringify({
                 error: 'Could not initiate payment due to an internal server issue.',
                 // Optionally include non-sensitive error details for debugging if needed
                 details: error.message || 'An unspecified error occurred.'
                }),
            headers: { 'Content-Type': 'application/json' }
        };
        // --- End Error Handling ---
    }
};
// --- End Netlify Handler Function ---