// File: /AI Email Extension Dev - Migration - Copy/Server/JobMail_AI/netlify/functions/capture-paypal-payment.js

const { connectToDatabase } = require('./utils/database');
const fetch = require('node-fetch');
const { Buffer } = require('buffer');

// --- PayPal API Helper (Copied from initiate-payment for re-use) ---
const PAYPAL_API_BASE = process.env.PAYPAL_ENVIRONMENT === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';

async function getPayPalAccessToken() {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
    if (!clientId || !clientSecret) { throw new Error('PayPal Client ID or Secret not configured'); }
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    try {
        const response = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
            method: 'POST',
            headers: {
                'Accept': 'application/json', 'Accept-Language': 'en_US',
                'Authorization': `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded',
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
    } catch (error) { console.error("Error fetching PayPal access token:", error); throw error; }
}
// --- End PayPal API Helper ---


// Ensure required environment variables are present
if (!process.env.PREMIUM_PRICE_USD || !process.env.PREMIUM_DURATION_MONTHS) {
    console.error("FATAL ERROR: Missing one or more required PayPal capture environment variables.");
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

    const { paypalOrderId } = requestBody; // Expecting the PayPal Order ID from frontend

    if (!paypalOrderId) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing paypalOrderId' }) };
    }

    console.log(`Attempting to capture PayPal Order ID: ${paypalOrderId}`);

    try {
        // 1. Get Access Token
        const accessToken = await getPayPalAccessToken();

        // 2. Capture the PayPal Order
        const captureUrl = `${PAYPAL_API_BASE}/v2/checkout/orders/${paypalOrderId}/capture`;
        console.log(`Calling PayPal Capture API: ${captureUrl}`);

        const captureResponse = await fetch(captureUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${accessToken}`,
                // 'Prefer': 'return=representation' // Optional: Gets full capture details in response
            },
            // No body needed for capture usually
        });

        const captureData = await captureResponse.json();

        if (!captureResponse.ok) {
             // Handle potential errors like order already captured, invalid ID, etc.
             console.error(`PayPal Capture API Error (${captureResponse.status}):`, captureData);
             const errorMessage = captureData.message || `Failed to capture PayPal order ${paypalOrderId}`;
             // Specific check for already completed orders
             if (captureData.details && captureData.details.some(d => d.issue === 'ORDER_ALREADY_CAPTURED')) {
                 console.warn(`Order ${paypalOrderId} already captured according to PayPal.`);
                  // Proceed to check DB status as it might be a retry/webhook scenario
                  // We will still update DB if needed below
             } else {
                 return { statusCode: 400, body: JSON.stringify({ success: false, error: errorMessage }) };
             }
        } else {
             console.log(`PayPal Order ${paypalOrderId} captured successfully via API. Status: ${captureData.status}`);
        }

        // 3. Verify Capture Details (Status should be COMPLETED) and Update Database
        // Even if API reported already captured, we check DB
        if (captureData.status !== 'COMPLETED' && !(captureData.details && captureData.details.some(d => d.issue === 'ORDER_ALREADY_CAPTURED'))) {
             console.warn(`PayPal capture status for ${paypalOrderId} is not COMPLETED (${captureData.status}). Not upgrading user yet.`);
              return { statusCode: 400, body: JSON.stringify({ success: false, error: `Payment status is ${captureData.status}` }) };
        }

        // Extract necessary details from the capture data (if needed)
        const captureId = captureData.purchase_units?.[0]?.payments?.captures?.[0]?.id;
        const capturedAmount = captureData.purchase_units?.[0]?.payments?.captures?.[0]?.amount?.value;
        const capturedCurrency = captureData.purchase_units?.[0]?.payments?.captures?.[0]?.amount?.currency_code;

        // --- Database Update ---
        const db = await connectToDatabase();
        const paymentsCollection = db.collection('payments');
        const usersCollection = db.collection('users');

        // Find our payment record using PayPal's Order ID
        const paymentRecord = await paymentsCollection.findOne({ gatewayOrderId: paypalOrderId, gateway: 'paypal' });

        if (!paymentRecord) {
            // This is unexpected if initiate-payment worked correctly
            console.error(`CRITICAL: Payment record not found in DB for captured PayPal Order ID: ${paypalOrderId}.`);
            // Still return success to frontend maybe? Or error? Let's return error.
            return { statusCode: 404, body: JSON.stringify({ success: false, error: 'Internal payment record not found.' }) };
        }

        // Check if already processed (by webhook maybe?)
        if (paymentRecord.status === 'success') {
             console.log(`Payment record ${paymentRecord.paymentId} (PayPal: ${paypalOrderId}) already marked as success in DB. Capture flow redundant.`);
             return { statusCode: 200, body: JSON.stringify({ success: true, message: 'Already processed' }) };
        }

        // -- Security Check: Verify Amount --
        const expectedAmount = process.env.PREMIUM_PRICE_USD || '1.99';
        if (capturedAmount !== expectedAmount || capturedCurrency !== 'USD') {
            console.warn(`Security Alert: Captured amount/currency mismatch for ${paypalOrderId}. Expected ${expectedAmount} USD, Captured ${capturedAmount} ${capturedCurrency}.`);
             // Don't update DB, return error
             return { statusCode: 400, body: JSON.stringify({ success: false, error: 'Captured amount mismatch.' }) };
        }

        // Update Payment Record
        const paymentUpdateResult = await paymentsCollection.updateOne(
            { _id: paymentRecord._id },
            {
                $set: {
                    status: 'success',
                    gatewayTransactionId: captureId, // Store the capture ID from PayPal
                    updatedAt: new Date(),
                    captureData: captureData // Optional: Store full capture response
                }
            }
        );
        console.log(`Payment record ${paymentRecord.paymentId} updated to success. Matched: ${paymentUpdateResult.matchedCount}, Modified: ${paymentUpdateResult.modifiedCount}`);


        // Update User Record
        const durationMonths = parseInt(process.env.PREMIUM_DURATION_MONTHS || '1', 10);
        const expirationDate = new Date();
        expirationDate.setMonth(expirationDate.getMonth() + durationMonths);

        const userUpdateResult = await usersCollection.updateOne(
            { userId: paymentRecord.userId },
            {
                $set: {
                    isPremium: true,
                    premiumExpiration: expirationDate,
                    updatedAt: new Date()
                }
            }
        );

        if (userUpdateResult.modifiedCount > 0) {
            console.log(`Successfully upgraded user ${paymentRecord.userId} to premium via PayPal Capture. Expires: ${expirationDate.toISOString()}`);
        } else {
            console.warn(`User ${paymentRecord.userId} NOT updated by capture flow. Matched: ${userUpdateResult.matchedCount}. User might be already premium or not found.`);
        }

        // 4. Return success to Frontend
        return {
            statusCode: 200,
            body: JSON.stringify({ success: true, message: 'Payment captured successfully' }),
            headers: { 'Content-Type': 'application/json' }
        };

    } catch (error) {
        console.error(`Error capturing PayPal payment for Order ID ${paypalOrderId}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ success: false, error: 'Could not capture payment', details: error.message }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
};