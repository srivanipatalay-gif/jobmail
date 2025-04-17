// Server/JobMail_AI/netlify/functions/initiate-payment.js
const { connectToDatabase } = require('./utils/database');
const { v4: uuidv4 } = require('uuid');
const Razorpay = require('razorpay'); // Need to install razorpay: npm install razorpay

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const { userId, gateway } = JSON.parse(event.body); // Expect { userId: "...", gateway: "razorpay" }

    if (!userId || !gateway) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing userId or gateway' }) };
    }

    // Check if user exists (optional but good practice)
    // const db = await connectToDatabase();
    // const usersCollection = db.collection('users');
    // const user = await usersCollection.findOne({ userId: userId });
    // if (!user) {
    //     return { statusCode: 404, body: JSON.stringify({ error: 'User not found' }) };
    // }

    const paymentId = uuidv4(); // Our internal unique ID for this attempt
    const amountINR = parseInt(process.env.PREMIUM_PRICE_INR || '17000', 10);
    const currency = 'INR'; // Hardcode for Razorpay for now

    try {
        const db = await connectToDatabase();
        const paymentsCollection = db.collection('payments');

        if (gateway === 'razorpay') {
            const instance = new Razorpay({
                key_id: process.env.RAZORPAY_KEY_ID,
                key_secret: process.env.RAZORPAY_KEY_SECRET,
            });

            const options = {
                amount: amountINR, // amount in the smallest currency unit (paise)
                currency: currency,
                receipt: `receipt_order_${paymentId}`, // Unique receipt ID
                notes: { // Add any custom notes if needed
                    paymentId: paymentId,
                    userId: userId
                }
            };

            const order = await instance.orders.create(options);

            if (!order || order.error) {
                 console.error("Razorpay order creation failed:", order);
                 throw new Error(order.error?.description || 'Razorpay order creation failed');
            }

            // Store pending payment in DB BEFORE returning to client
            const paymentRecord = {
                userId: userId,
                paymentId: paymentId,
                gateway: 'razorpay',
                gatewayOrderId: order.id, // Razorpay's Order ID
                amount: amountINR,
                currency: currency,
                status: 'pending',
                createdAt: new Date(),
                updatedAt: new Date(),
            };
            await paymentsCollection.insertOne(paymentRecord);
            console.log(`Pending payment ${paymentId} created for user ${userId}, Razorpay Order: ${order.id}`);

            // Return OUR paymentId and the URL to the payment page
            const paymentPageUrl = `${process.env.APP_BASE_URL}/pay?paymentId=${paymentId}`;

            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    paymentId: paymentId,
                    paymentPageUrl: paymentPageUrl // Send URL to the dedicated page
                }),
                 headers: { 'Content-Type': 'application/json' }
            };

        } else if (gateway === 'paypal') {
            // TODO: Implement PayPal logic here in Phase 2
            return { statusCode: 501, body: JSON.stringify({ error: 'PayPal not yet implemented' }) };
        } else {
            return { statusCode: 400, body: JSON.stringify({ error: 'Unsupported gateway' }) };
        }

    } catch (error) {
        console.error(`Error in /initiate-payment for user ${userId}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Could not initiate payment', details: error.message }),
             headers: { 'Content-Type': 'application/json' }
        };
    }
};