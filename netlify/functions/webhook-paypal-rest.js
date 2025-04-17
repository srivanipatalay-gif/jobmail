// File: /AI Email Extension Dev - Migration - Copy/Server/JobMail_AI/netlify/functions/webhook-paypal-rest.js

const { connectToDatabase } = require('./utils/database');
const fetch = require('node-fetch');
const crypto = require('crypto'); // Needed for potential verification if not using SDK

// --- PayPal API Helper (Copied again, could be refactored into a util) ---
const PAYPAL_API_BASE = process.env.PAYPAL_ENVIRONMENT === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';

async function getPayPalAccessToken() {
    // ... (Same getPayPalAccessToken function as in initiate-payment.js) ...
    // It's recommended to put this in a shared utils/paypal.js file
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
    if (!clientId || !clientSecret) { throw new Error('PayPal Client ID or Secret not configured'); }
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    try {
        const response = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
            method: 'POST',
            headers: { 'Accept': 'application/json', 'Authorization': `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'grant_type=client_credentials',
        });
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            console.error("PayPal Auth Error Response:", errorData);
            throw new Error(`Failed to get PayPal access token: ${response.status} ${response.statusText}`);
        }
        const data = await response.json();
        return data.access_token;
    } catch (error) { console.error("Error fetching PayPal access token:", error); throw error; }
}
// --- End PayPal API Helper ---

// Ensure required webhook ID is set for verification
if (!process.env.PAYPAL_WEBHOOK_ID) {
    console.warn("WARNING: PAYPAL_WEBHOOK_ID environment variable is not set. Webhook verification will be skipped (INSECURE for production).");
}

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    console.log("PayPal REST Webhook Received.");
    const rawBody = event.body;
    const headers = event.headers;

    // --- 1. Verify Webhook Signature (CRUCIAL for security) ---
    // Ref: https://developer.paypal.com/docs/api/webhooks/v1/#verify-webhook-signature
    let isVerified = false;
    if (!process.env.PAYPAL_WEBHOOK_ID) {
        console.warn("Skipping webhook verification because PAYPAL_WEBHOOK_ID is not set.");
        // In a real production scenario, you should FAIL here if verification is skipped.
        // For testing/dev, you might allow it to proceed, but log heavily.
        isVerified = true; // DANGEROUS - REMOVE FOR PRODUCTION WITHOUT VERIFICATION
    } else {
        try {
            const accessToken = await getPayPalAccessToken();
            const verifyPayload = {
                transmission_id: headers['paypal-transmission-id'],
                transmission_time: headers['paypal-transmission-time'],
                cert_url: headers['paypal-cert-url'],
                auth_algo: headers['paypal-auth-algo'],
                transmission_sig: headers['paypal-transmission-sig'],
                webhook_id: process.env.PAYPAL_WEBHOOK_ID,
                webhook_event: JSON.parse(rawBody) // The event body itself
            };

            // Log the payload being sent for verification (mask sensitive parts if necessary later)
            // console.log("Verifying webhook with payload:", JSON.stringify(verifyPayload));

            const verifyResponse = await fetch(`${PAYPAL_API_BASE}/v1/notifications/verify-webhook-signature`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`
                },
                body: JSON.stringify(verifyPayload)
            });

            const verifyResult = await verifyResponse.json();

            if (verifyResponse.ok && verifyResult.verification_status === 'SUCCESS') {
                isVerified = true;
                console.log("PayPal Webhook Signature VERIFIED.");
            } else {
                console.error("PayPal Webhook Signature Verification FAILED.", verifyResult);
            }

        } catch (verificationError) {
            console.error("Error during PayPal webhook verification API call:", verificationError);
            // Return 500 to signal an internal error during verification attempt
            return { statusCode: 500, body: 'Webhook Verification Error' };
        }
    }
    // --- End Webhook Verification ---


    // --- 2. Process Verified Webhook ---
    if (!isVerified) {
        console.warn("Webhook not verified. Aborting processing.");
        // Return 401 Unauthorized if verification failed
        return { statusCode: 401, body: 'Webhook Verification Failed' };
    }

    try {
        const webhookEvent = JSON.parse(rawBody);
        const eventType = webhookEvent.event_type;
        const resource = webhookEvent.resource;

        console.log(`Processing Verified Webhook Event Type: ${eventType}`);

        // --- Handle PAYMENT.CAPTURE.COMPLETED ---
        if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
            const captureId = resource.id;
            const captureStatus = resource.status; // Should be COMPLETED
            const paypalOrderId = resource.links?.find(link => link.rel === 'up')?.href.split('/').pop(); // Extract Order ID from links
            const capturedAmount = resource.amount?.value;
            const capturedCurrency = resource.amount?.currency_code;
            // Attempt to get our internal ID from the order details (requires an extra API call)
            // Or rely on finding payment by gatewayOrderId (paypalOrderId)

            if (!paypalOrderId) {
                console.error(`Could not extract PayPal Order ID from webhook resource links for capture ${captureId}.`);
                return { statusCode: 400, body: 'Webhook payload missing order link.' };
            }

            console.log(`Webhook: Payment Capture Completed. CaptureID: ${captureId}, OrderID: ${paypalOrderId}, Status: ${captureStatus}`);

            if (captureStatus !== 'COMPLETED') {
                console.warn(`Webhook: Received capture event but status is ${captureStatus}. Ignoring.`);
                return { statusCode: 200, body: 'Webhook Ignored - Capture Not Completed' };
            }

            // --- Database Update (Idempotent) ---
            const db = await connectToDatabase();
            const paymentsCollection = db.collection('payments');
            const usersCollection = db.collection('users');

            const paymentRecord = await paymentsCollection.findOne({ gatewayOrderId: paypalOrderId, gateway: 'paypal' });

            if (!paymentRecord) {
                console.warn(`Webhook: Payment record not found for PayPal Order ID ${paypalOrderId}. Cannot update user.`);
                return { statusCode: 200, body: 'Webhook Processed - Payment Record Not Found' };
            }

            if (paymentRecord.status === 'success') {
                console.log(`Webhook: Payment record ${paymentRecord.paymentId} (PayPal: ${paypalOrderId}) already 'success'. No update needed.`);
                return { statusCode: 200, body: 'Webhook Processed - Already Completed' };
            }

            // --- Security Check: Verify Amount Again ---
            const expectedAmount = process.env.PREMIUM_PRICE_USD || '1.99';
            if (capturedAmount !== expectedAmount || capturedCurrency !== 'USD') {
                console.warn(`Webhook Security Alert: Captured amount/currency mismatch for ${paypalOrderId}. Expected ${expectedAmount} USD, Captured ${capturedAmount} ${capturedCurrency}.`);
                // Mark payment as failed or requires review? For now, just log and don't upgrade.
                 await paymentsCollection.updateOne( { _id: paymentRecord._id }, { $set: { status: 'failed', statusReason: 'Webhook amount mismatch', updatedAt: new Date() } });
                return { statusCode: 200, body: 'Webhook Processed - Amount Mismatch' };
            }

            // Update Payment and User records
            const paymentUpdateResult = await paymentsCollection.updateOne(
                { _id: paymentRecord._id },
                {
                    $set: {
                        status: 'success',
                        gatewayTransactionId: captureId,
                        updatedAt: new Date(),
                        webhookData: webhookEvent // Optional: store webhook event
                    }
                }
            );

            const durationMonths = parseInt(process.env.PREMIUM_DURATION_MONTHS || '1', 10);
            const expirationDate = new Date();
            expirationDate.setMonth(expirationDate.getMonth() + durationMonths);

            const userUpdateResult = await usersCollection.updateOne(
                { userId: paymentRecord.userId },
                { $set: { isPremium: true, premiumExpiration: expirationDate, updatedAt: new Date() } }
            );

            console.log(`Webhook: Payment ${paymentRecord.paymentId} status updated: ${paymentUpdateResult.modifiedCount > 0}. User ${paymentRecord.userId} premium updated: ${userUpdateResult.modifiedCount > 0}.`);

        } else if (eventType === 'CHECKOUT.ORDER.APPROVED') {
             // Optional: Handle order approved event, maybe update status to 'approved'
             const paypalOrderId = resource.id;
             console.log(`Webhook: Checkout Order Approved: ${paypalOrderId}. Payer: ${resource.payer?.email_address}`);
             // You might update your payment record status here if desired, but capture is the confirmation.
             // const db = await connectToDatabase();
             // await db.collection('payments').updateOne({ gatewayOrderId: paypalOrderId, status: 'pending' }, { $set: { status: 'approved', updatedAt: new Date() } });

        } else {
            console.log(`Webhook: Received unhandled event type: ${eventType}. Ignoring.`);
        }

        // Return 200 OK to PayPal to acknowledge receipt
        return { statusCode: 200, body: 'Webhook Processed' };

    } catch (error) {
        console.error("Error processing PayPal webhook body or database update:", error);
        // Return 500 to indicate an internal processing error; PayPal might retry.
        return { statusCode: 500, body: 'Webhook Processing Error' };
    }
};