// const { connectToDatabase } = require('./utils/database');
// const { v4: uuidv4 } = require('uuid');
// const Razorpay = require('razorpay');

// exports.handler = async (event, context) => {
//     if (event.httpMethod !== 'POST') {
//         return { statusCode: 405, body: 'Method Not Allowed' };
//     }

//     const { userId, gateway } = JSON.parse(event.body);

//     if (!userId || !gateway) {
//         return { statusCode: 400, body: JSON.stringify({ error: 'Missing userId or gateway' }) };
//     }

//     const db = await connectToDatabase();
//     const usersCollection = db.collection('users');
//     const user = await usersCollection.findOne({ userId: userId });
//     if (!user) {
//         return { statusCode: 404, body: JSON.stringify({ error: 'User not found' }) };
//     }

//     const paymentId = uuidv4();
//     const amountINR = parseInt(process.env.PREMIUM_PRICE_INR || '17000', 10);
//     const currency = 'INR';

//     try {
//         const db = await connectToDatabase();
//         const paymentsCollection = db.collection('payments');

//         if (gateway === 'razorpay') {
//             const instance = new Razorpay({
//                 key_id: process.env.RAZORPAY_KEY_ID,
//                 key_secret: process.env.RAZORPAY_KEY_SECRET,
//             });

//             const options = {
//                 amount: amountINR,
//                 currency: currency,
//                 receipt: paymentId,
//                 notes: {
//                     paymentId: paymentId,
//                     userId: userId
//                 }
//             };

//             const order = await instance.orders.create(options);

//             if (!order || order.error) {
//                  console.error("Razorpay order creation failed:", order);
//                  throw new Error(order.error?.description || 'Razorpay order creation failed');
//             }

//             const paymentRecord = {
//                 userId: userId,
//                 paymentId: paymentId,
//                 gateway: 'razorpay',
//                 gatewayOrderId: order.id,
//                 amount: amountINR,
//                 currency: currency,
//                 status: 'pending',
//                 createdAt: new Date(),
//                 updatedAt: new Date(),
//             };
//             await paymentsCollection.insertOne(paymentRecord);
//             console.log(`Pending payment ${paymentId} created for user ${userId}, Razorpay Order: ${order.id}`);

//             const paymentPageUrl = `${process.env.APP_BASE_URL}/pay?paymentId=${paymentId}`;

//             return {
//                 statusCode: 200,
//                 body: JSON.stringify({
//                     success: true,
//                     paymentId: paymentId,
//                     paymentPageUrl: paymentPageUrl
//                 }),
//                  headers: { 'Content-Type': 'application/json' }
//             };

//         } else if (gateway === 'paypal') {
//             return { statusCode: 501, body: JSON.stringify({ error: 'PayPal not yet implemented' }) };
//         } else {
//             return { statusCode: 400, body: JSON.stringify({ error: 'Unsupported gateway' }) };
//         }

//     } catch (error) {
//         console.error(`Error in /initiate-payment for user ${userId}:`, error);
//         return {
//             statusCode: 500,
//             body: JSON.stringify({ error: 'Could not initiate payment', details: error.message }),
//              headers: { 'Content-Type': 'application/json' }
//         };
//     }
// };

// File: /AI Email Extension Dev - Migration - Copy/Server/JobMail_AI/netlify/functions/initiate-payment.js

const { connectToDatabase } = require('./utils/database');
const { v4: uuidv4 } = require('uuid');
const Razorpay = require('razorpay');
const fetch = require('node-fetch');
const { Buffer } = require('buffer'); // Needed for Basic Auth encoding

// --- PayPal API Helper ---
// Base URL for PayPal API
const PAYPAL_API_BASE = process.env.PAYPAL_ENVIRONMENT === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';

// Function to get PayPal Access Token
async function getPayPalAccessToken() {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error('PayPal Client ID or Secret not configured');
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
            const errorData = await response.json().catch(() => ({}));
            console.error("PayPal Auth Error Response:", errorData);
            throw new Error(`Failed to get PayPal access token: ${response.status} ${response.statusText} - ${errorData.error_description || JSON.stringify(errorData)}`);
        }

        const data = await response.json();
        return data.access_token;
    } catch (error) {
        console.error("Error fetching PayPal access token:", error);
        throw error; // Re-throw after logging
    }
}
// --- End PayPal API Helper ---

// Ensure required environment variables are present
if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET || !process.env.PREMIUM_PRICE_INR || !process.env.APP_BASE_URL || !process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET || !process.env.PREMIUM_PRICE_USD) {
    console.error("FATAL ERROR: Missing one or more required payment environment variables (Razorpay keys/price or PayPal client ID/Secret/price).");
}

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    let requestBody;
    try {
        requestBody = JSON.parse(event.body);
    } catch (error) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON body' }) };
    }

    const { userId } = requestBody;

    if (!userId) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing userId' }) };
    }

    let db;
    let paymentId = uuidv4(); // Generate unique ID upfront

    try {
        db = await connectToDatabase();
        const usersCollection = db.collection('users');
        const user = await usersCollection.findOne({ userId: userId });
        if (!user) {
            return { statusCode: 404, body: JSON.stringify({ error: 'User not found' }) };
        }

        // IP Detection (same as before)
        const clientIpAddress = event.headers['x-nf-client-connection-ip'] || event.headers['client-ip'] || event.headers['x-forwarded-for']?.split(',')[0].trim() || '127.0.0.1';
        let countryCode = 'UNKNOWN';
        try {
            console.log(`Detecting country for IP: ${clientIpAddress}`);
            const ipApiResponse = await fetch(`https://ipapi.co/${clientIpAddress}/json/`);
            if (ipApiResponse.ok) {
                const ipData = await ipApiResponse.json();
                countryCode = ipData.country_code || 'UNKNOWN';
                console.log(`Detected Country: ${countryCode} for User ID: ${userId}`);
            } else {
                console.warn(`IP API lookup failed for ${clientIpAddress}: ${ipApiResponse.status} ${ipApiResponse.statusText}`);
            }
        } catch (ipError) {
            console.error(`Error during IP detection for ${clientIpAddress}:`, ipError);
        }

        const paymentsCollection = db.collection('payments');

        // Gateway Logic
        if (countryCode === 'IN') {
            // --- Razorpay Flow (India) ---
            console.log(`Initiating Razorpay payment for User ID: ${userId} (Country: IN)`);
            const amountINR = parseInt(process.env.PREMIUM_PRICE_INR || '17000', 10);
            const currencyINR = 'INR';

            const razorpayInstance = new Razorpay({
                key_id: process.env.RAZORPAY_KEY_ID,
                key_secret: process.env.RAZORPAY_KEY_SECRET,
            });

            const razorpayOptions = {
                amount: amountINR, currency: currencyINR, receipt: paymentId,
                notes: { paymentId: paymentId, userId: userId }
            };
            const order = await razorpayInstance.orders.create(razorpayOptions);

            if (!order || order.error) { throw new Error(order.error?.description || 'Razorpay order creation failed'); }

            const paymentRecord = {
                userId: userId, paymentId: paymentId, gateway: 'razorpay',
                gatewayOrderId: order.id, amount: amountINR, currency: currencyINR,
                status: 'pending', createdAt: new Date(), updatedAt: new Date(),
            };
            await paymentsCollection.insertOne(paymentRecord);
            console.log(`Pending Razorpay payment ${paymentId} created, Razorpay Order: ${order.id}`);

            const paymentPageUrl = `${process.env.APP_BASE_URL || ''}/pay?paymentId=${paymentId}`;
            return {
                statusCode: 200,
                body: JSON.stringify({ success: true, paymentId: paymentId, gateway: 'razorpay', paymentPageUrl: paymentPageUrl }),
                headers: { 'Content-Type': 'application/json' }
            };

        } else {
            // --- PayPal Checkout Flow (Non-India) ---
            console.log(`Initiating PayPal Checkout payment for User ID: ${userId} (Country: ${countryCode})`);
            const amountUSD = process.env.PREMIUM_PRICE_USD || '1.99';
            const currencyUSD = 'USD';

            // 1. Get Access Token
            const accessToken = await getPayPalAccessToken();

            // 2. Create PayPal Order using REST API
            const orderPayload = {
                intent: 'CAPTURE', // Important: We intend to capture immediately after approval
                purchase_units: [{
                    amount: {
                        currency_code: currencyUSD,
                        value: amountUSD,
                    },
                    description: 'JobMail AI Premium (Monthly)',
                    custom_id: paymentId, // Pass our internal ID here for tracking/webhooks
                    // soft_descriptor: 'JobMailAI' // Optional: What appears on bank statements
                }],
                application_context: {
                    // Optional context, return/cancel URLs are primarily handled by SDK but can be set as fallback
                    // return_url: process.env.PAYPAL_RETURN_URL || `${process.env.APP_BASE_URL}/payment-success`,
                    // cancel_url: process.env.PAYPAL_CANCEL_URL || `${process.env.APP_BASE_URL}/payment-cancel`,
                    brand_name: 'JobMail AI',
                    user_action: 'PAY_NOW', // Changes button text slightly
                    shipping_preference: 'NO_SHIPPING'
                }
            };

            console.log("Creating PayPal order with payload:", JSON.stringify(orderPayload));
            const createOrderResponse = await fetch(`${PAYPAL_API_BASE}/v2/checkout/orders`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`,
                    // 'PayPal-Request-Id': uuidv4() // Optional: for idempotency/debugging
                },
                body: JSON.stringify(orderPayload),
            });

            const orderData = await createOrderResponse.json();

            if (!createOrderResponse.ok) {
                console.error("PayPal Create Order Error Response:", orderData);
                throw new Error(`Failed to create PayPal order: ${createOrderResponse.status} ${createOrderResponse.statusText} - ${orderData.message || JSON.stringify(orderData.details)}`);
            }

            const paypalOrderId = orderData.id;
            console.log(`PayPal Order created successfully: ${paypalOrderId}`);

            // 3. Save Pending Payment Record
            const paymentRecord = {
                userId: userId, paymentId: paymentId, gateway: 'paypal',
                gatewayOrderId: paypalOrderId, // Store PayPal's Order ID
                amount: parseFloat(amountUSD) * 100, // Store consistently? Or as float. Let's keep * 100 for now.
                currency: currencyUSD, status: 'pending',
                createdAt: new Date(), updatedAt: new Date(),
            };
            await paymentsCollection.insertOne(paymentRecord);
            console.log(`Pending PayPal payment ${paymentId} created for user ${userId}, PayPal Order: ${paypalOrderId}`);

            // 4. Return PayPal Order ID to Frontend
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    paymentId: paymentId, // Our internal ID
                    gateway: 'paypal',
                    paypalOrderId: paypalOrderId // Send PayPal's Order ID
                }),
                headers: { 'Content-Type': 'application/json' }
            };
        }

    } catch (error) {
        console.error(`Error in /initiate-payment for user ${userId} (Payment ID: ${paymentId}):`, error);
        // Optional: Attempt cleanup only if DB connection was successful
        if (db) {
            try {
                console.log(`Attempting cleanup for failed payment initiation ${paymentId}`);
                await db.collection('payments').deleteOne({ paymentId: paymentId, status: 'pending' });
            } catch (cleanupError) {
                console.error(`Failed to cleanup pending payment record ${paymentId}:`, cleanupError);
            }
        }
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Could not initiate payment', details: error.message }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
};