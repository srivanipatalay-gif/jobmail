// const { connectToDatabase } = require('./utils/database');

// exports.handler = async (event, context) => {
//     if (event.httpMethod !== 'GET') {
//         return { statusCode: 405, body: 'Method Not Allowed' };
//     }

//     const paymentId = event.queryStringParameters?.paymentId;

//     if (!paymentId) {
//         return { statusCode: 400, body: JSON.stringify({ success: false, error: 'Missing paymentId query parameter' }) };
//     }

//     try {
//         const db = await connectToDatabase();
//         const paymentsCollection = db.collection('payments');

//         const paymentRecord = await paymentsCollection.findOne({ paymentId: paymentId });

//         if (!paymentRecord) {
//             return { statusCode: 404, body: JSON.stringify({ success: false, error: 'Payment record not found' }) };
//         }

//         const responsePayload = {
//             success: true,
//             gateway: paymentRecord.gateway,
//             amount: paymentRecord.amount,
//             currency: paymentRecord.currency,
//             status: paymentRecord.status,
//             userId: paymentRecord.userId
//         };

//         if (paymentRecord.gateway === 'razorpay') {
//              responsePayload.razorpayOrderId = paymentRecord.gatewayOrderId;
//              responsePayload.razorpayKeyId = process.env.RAZORPAY_KEY_ID;
//         }

//         return {
//             statusCode: 200,
//             body: JSON.stringify(responsePayload),
//             headers: { 'Content-Type': 'application/json' }
//         };

//     } catch (error) {
//         console.error(`Error in /get-payment-details for paymentId ${paymentId}:`, error);
//         return {
//             statusCode: 500,
//             body: JSON.stringify({ success: false, error: 'Internal Server Error', details: error.message }),
//             headers: { 'Content-Type': 'application/json' }
//         };
//     }
// };

// File: /AI Email Extension Dev - Migration - Copy/Server/JobMail_AI/netlify/functions/get-payment-details.js

const { connectToDatabase } = require('./utils/database');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const paymentId = event.queryStringParameters?.paymentId; // Use our internal paymentId

    if (!paymentId) {
        return { statusCode: 400, body: JSON.stringify({ success: false, error: 'Missing paymentId query parameter' }) };
    }

    try {
        const db = await connectToDatabase();
        const paymentsCollection = db.collection('payments');

        // Find record using our internal paymentId
        const paymentRecord = await paymentsCollection.findOne({ paymentId: paymentId });

        if (!paymentRecord) {
            return { statusCode: 404, body: JSON.stringify({ success: false, error: 'Payment record not found' }) };
        }

        // Check if payment is already completed - if so, maybe don't proceed on frontend?
        if (paymentRecord.status === 'success') {
             console.log(`Payment ${paymentId} already completed.`);
             // Send status so frontend can show success immediately without showing payment options
             return {
                 statusCode: 200,
                 body: JSON.stringify({
                     success: true,
                     status: paymentRecord.status, // 'success'
                     gateway: paymentRecord.gateway,
                     userId: paymentRecord.userId // Needed for polling maybe
                 }),
                 headers: { 'Content-Type': 'application/json' }
             };
        }
         // If payment is failed/cancelled previously
         if (paymentRecord.status === 'failed' || paymentRecord.status === 'cancelled') {
             console.log(`Payment ${paymentId} has status: ${paymentRecord.status}.`);
             return {
                 statusCode: 400, // Or maybe 200 with error status? Let's use 400
                 body: JSON.stringify({
                     success: false,
                     status: paymentRecord.status,
                     error: `Payment was previously ${paymentRecord.status}. Please try initiating a new payment.`
                 }),
                 headers: { 'Content-Type': 'application/json' }
             };
         }

        // If pending, prepare response based on gateway
        const responsePayload = {
            success: true,
            gateway: paymentRecord.gateway,
            amount: paymentRecord.amount,
            currency: paymentRecord.currency,
            status: paymentRecord.status, // Should be 'pending'
            userId: paymentRecord.userId,
            paymentId: paymentRecord.paymentId // Include our internal ID too
        };

        if (paymentRecord.gateway === 'razorpay') {
             responsePayload.razorpayOrderId = paymentRecord.gatewayOrderId; // Razorpay's Order ID
             responsePayload.razorpayKeyId = process.env.RAZORPAY_KEY_ID; // Public Key for Razorpay Checkout JS
        } else if (paymentRecord.gateway === 'paypal') {
            responsePayload.paypalOrderId = paymentRecord.gatewayOrderId; // PayPal's Order ID
             responsePayload.paypalClientId = process.env.PAYPAL_CLIENT_ID; // Public Client ID for PayPal JS SDK
        }

        return {
            statusCode: 200,
            body: JSON.stringify(responsePayload),
            headers: { 'Content-Type': 'application/json' }
        };

    } catch (error) {
        console.error(`Error in /get-payment-details for paymentId ${paymentId}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ success: false, error: 'Internal Server Error', details: error.message }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
};