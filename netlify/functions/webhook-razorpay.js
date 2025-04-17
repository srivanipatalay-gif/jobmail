// Server/JobMail_AI/netlify/functions/webhook-razorpay.js
const { connectToDatabase } = require('./utils/database');
const crypto = require('crypto'); // Built-in Node.js module

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const receivedSignature = event.headers['x-razorpay-signature'];
    const rawBody = event.body; // Netlify provides the raw body

    // --- 1. Verify Webhook Signature ---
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

    // --- 2. Process the Event (Signature is Valid) ---
    console.log("Razorpay Webhook Signature Verified. Processing event...");
    const body = JSON.parse(rawBody);

    // Check if it's the event we care about: order.paid
    if (body.event === 'order.paid' && body.payload?.order?.entity) {
        const order = body.payload.order.entity;
        const razorpayOrderId = order.id;
        const status = order.status; // should be 'paid'
        const notes = order.notes; // Contains our paymentId and userId if added during creation
        const paymentIdFromNotes = notes?.paymentId; // Retrieve our internal ID

        console.log(`Processing order.paid event for Razorpay Order ID: ${razorpayOrderId}, Status: ${status}`);

        if (status === 'paid' && paymentIdFromNotes) {
            try {
                const db = await connectToDatabase();
                const paymentsCollection = db.collection('payments');
                const usersCollection = db.collection('users');

                // Find the payment record using OUR paymentId from notes
                const paymentRecord = await paymentsCollection.findOne({ paymentId: paymentIdFromNotes, status: 'pending' });

                if (paymentRecord) {
                    console.log(`Found pending payment record ${paymentIdFromNotes} for user ${paymentRecord.userId}`);

                     // Update payment status
                    const paymentUpdateResult = await paymentsCollection.updateOne(
                        { _id: paymentRecord._id },
                        { $set: { status: 'success', updatedAt: new Date() } }
                    );

                     // Grant premium access to user
                    const durationMonths = parseInt(process.env.PREMIUM_DURATION_MONTHS || '1', 10);
                    const expirationDate = new Date();
                    expirationDate.setMonth(expirationDate.getMonth() + durationMonths);

                    const userUpdateResult = await usersCollection.updateOne(
                        { userId: paymentRecord.userId },
                        {
                            $set: {
                                isPremium: true,
                                premiumExpiration: expirationDate,
                                updatedAt: new Date() // Optional: track user record update time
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
                // Don't send 500 back to Razorpay if possible, as they might retry. Log thoroughly.
                // If critical, maybe return 500, but be aware of retries.
                 return { statusCode: 500, body: 'Database processing error' }; // Or 200 if you want to prevent retries
            }
        } else {
             console.log(`Ignoring event: ${body.event} or Order Status: ${status} or missing paymentId in notes.`);
        }
    } else {
        console.log(`Ignoring event type: ${body.event}`);
    }

    // --- 3. Acknowledge Receipt ---
    // Respond quickly to Razorpay to prevent timeouts/retries
    return { statusCode: 200, body: 'Webhook Received' };
};