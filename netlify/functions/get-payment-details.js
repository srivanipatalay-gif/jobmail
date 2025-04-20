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

        const paymentRecord = await paymentsCollection.findOne({ paymentId: paymentId });

        if (!paymentRecord) {
            return { statusCode: 404, body: JSON.stringify({ success: false, error: 'Payment record not found' }) };
        }

        if (paymentRecord.status === 'success') {
             console.log(`Payment ${paymentId} already completed.`);
             return {
                 statusCode: 200,
                 body: JSON.stringify({
                     success: true,
                     status: paymentRecord.status,
                     gateway: paymentRecord.gateway,
                     userId: paymentRecord.userId
                 }),
                 headers: { 'Content-Type': 'application/json' }
             };
        }
         if (paymentRecord.status === 'failed' || paymentRecord.status === 'cancelled') {
             console.log(`Payment ${paymentId} has status: ${paymentRecord.status}.`);
             return {
                 statusCode: 400,
                 body: JSON.stringify({
                     success: false,
                     status: paymentRecord.status,
                     error: `Payment was previously ${paymentRecord.status}. Please try initiating a new payment.`
                 }),
                 headers: { 'Content-Type': 'application/json' }
             };
         }

        const responsePayload = {
            success: true,
            gateway: paymentRecord.gateway,
            amount: paymentRecord.amount,
            currency: paymentRecord.currency,
            status: paymentRecord.status,
            userId: paymentRecord.userId,
            paymentId: paymentRecord.paymentId
        };

        if (paymentRecord.gateway === 'razorpay') {
             responsePayload.razorpayOrderId = paymentRecord.gatewayOrderId;
             responsePayload.razorpayKeyId = process.env.RAZORPAY_KEY_ID;
        } else if (paymentRecord.gateway === 'paypal') {
            responsePayload.paypalOrderId = paymentRecord.gatewayOrderId;
             responsePayload.paypalClientId = process.env.PAYPAL_CLIENT_ID;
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