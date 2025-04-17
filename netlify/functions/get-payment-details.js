// Server/JobMail_AI/netlify/functions/get-payment-details.js
const { connectToDatabase } = require('./utils/database');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const paymentId = event.queryStringParameters?.paymentId;

    if (!paymentId) {
        return { statusCode: 400, body: JSON.stringify({ success: false, error: 'Missing paymentId query parameter' }) };
    }

    try {
        const db = await connectToDatabase();
        const paymentsCollection = db.collection('payments');

        // Find the payment record by our internal paymentId
        const paymentRecord = await paymentsCollection.findOne({ paymentId: paymentId });

        if (!paymentRecord) {
            return { statusCode: 404, body: JSON.stringify({ success: false, error: 'Payment record not found' }) };
        }

        // Return only the necessary details for the frontend payment page
        // IMPORTANT: DO NOT return sensitive info like secrets here.
        const responsePayload = {
            success: true,
            gateway: paymentRecord.gateway,
            amount: paymentRecord.amount,
            currency: paymentRecord.currency,
            status: paymentRecord.status,
            userId: paymentRecord.userId // Needed for polling user status later
        };

        // Add gateway-specific details needed by the frontend
        if (paymentRecord.gateway === 'razorpay') {
             responsePayload.razorpayOrderId = paymentRecord.gatewayOrderId;
             responsePayload.razorpayKeyId = process.env.RAZORPAY_KEY_ID; // Send the public Key ID
        }
        // Add PayPal details here if/when implemented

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