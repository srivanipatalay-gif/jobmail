const { connectToDatabase } = require('./utils/database');
const crypto = require('crypto');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const receivedSignature = event.headers['x-razorpay-signature'];
    const rawBody = event.body;

    try {
         const expectedSignature = crypto
            .createHmac('sha256', secret)
            .update(rawBody)
            .digest('hex');

         if (expectedSignature !== receivedSignature) {
             console.warn('Invalid Razorpay Webhook Signature Received.');
             return { statusCode: 401, body: 'Invalid Signature' };
         }
    } catch (error) {
         console.error('Error verifying Razorpay webhook signature:', error);
         return { statusCode: 500, body: 'Signature verification error' };
    }

    console.log("Razorpay Webhook Signature Verified. Processing event...");
    const body = JSON.parse(rawBody);

    if (body.event === 'order.paid' && body.payload?.order?.entity) {
        const order = body.payload.order.entity;
        const razorpayOrderId = order.id;
        const status = order.status;
        const notes = order.notes;
        const paymentIdFromNotes = notes?.paymentId;

        console.log(`Processing order.paid event for Razorpay Order ID: ${razorpayOrderId}, Status: ${status}`);

        if (status === 'paid' && paymentIdFromNotes) {
            try {
                const db = await connectToDatabase();
                const paymentsCollection = db.collection('payments');
                const usersCollection = db.collection('users');

                const paymentRecord = await paymentsCollection.findOne({ paymentId: paymentIdFromNotes, status: 'pending' });

                if (paymentRecord) {
                    console.log(`Found pending payment record ${paymentIdFromNotes} for user ${paymentRecord.userId}`);

                    const paymentUpdateResult = await paymentsCollection.updateOne(
                        { _id: paymentRecord._id },
                        { $set: { status: 'success', updatedAt: new Date() } }
                    );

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
                         console.log(`Successfully upgraded user ${paymentRecord.userId} to premium. Expires: ${expirationDate.toISOString()}`);
                     } else {
                         console.warn(`User ${paymentRecord.userId} already premium or not found for update.`);
                     }

                } else {
                    console.warn(`Payment record not found or already processed for Payment ID: ${paymentIdFromNotes}`);
                }
            } catch (dbError) {
                console.error('Database error processing Razorpay webhook:', dbError);
                 return { statusCode: 500, body: 'Database processing error' };
            }
        } else {
             console.log(`Ignoring event: ${body.event} or Order Status: ${status} or missing paymentId in notes.`);
        }
    } else {
        console.log(`Ignoring event type: ${body.event}`);
    }

    return { statusCode: 200, body: 'Webhook Received' };
};