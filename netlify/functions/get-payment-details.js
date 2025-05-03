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

         let originalAmount = null;
         if (paymentRecord.amount && typeof paymentRecord.amount === 'number') {
             // Assuming 50% discount, original price is double the charged amount
             originalAmount = paymentRecord.amount * 2;
         } else {
             console.warn(`Payment record ${paymentId} is missing a valid amount for original price calculation.`);
         }
         // --- End Calculation ---
 
         const responsePayload = {
             success: true,
             gateway: paymentRecord.gateway,
             amount: paymentRecord.amount, // This is the amount to be charged (DISCOUNTED)
             originalAmount: originalAmount, // The calculated original price for display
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
 
         console.log(`Sending payment details for ${paymentId}:`, { // Log relevant parts for debugging
              gateway: responsePayload.gateway,
              amount: responsePayload.amount,
              originalAmount: responsePayload.originalAmount,
              currency: responsePayload.currency,
              status: responsePayload.status
         });
 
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