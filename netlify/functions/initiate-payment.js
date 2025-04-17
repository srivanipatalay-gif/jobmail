const { connectToDatabase } = require('./utils/database');
const { v4: uuidv4 } = require('uuid');
const Razorpay = require('razorpay');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const { userId, gateway } = JSON.parse(event.body);

    if (!userId || !gateway) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing userId or gateway' }) };
    }

    const db = await connectToDatabase();
    const usersCollection = db.collection('users');
    const user = await usersCollection.findOne({ userId: userId });
    if (!user) {
        return { statusCode: 404, body: JSON.stringify({ error: 'User not found' }) };
    }

    const paymentId = uuidv4();
    const amountINR = parseInt(process.env.PREMIUM_PRICE_INR || '17000', 10);
    const currency = 'INR';

    try {
        const db = await connectToDatabase();
        const paymentsCollection = db.collection('payments');

        if (gateway === 'razorpay') {
            const instance = new Razorpay({
                key_id: process.env.RAZORPAY_KEY_ID,
                key_secret: process.env.RAZORPAY_KEY_SECRET,
            });

            const options = {
                amount: amountINR,
                currency: currency,
                receipt: paymentId,
                notes: {
                    paymentId: paymentId,
                    userId: userId
                }
            };

            const order = await instance.orders.create(options);

            if (!order || order.error) {
                 console.error("Razorpay order creation failed:", order);
                 throw new Error(order.error?.description || 'Razorpay order creation failed');
            }

            const paymentRecord = {
                userId: userId,
                paymentId: paymentId,
                gateway: 'razorpay',
                gatewayOrderId: order.id,
                amount: amountINR,
                currency: currency,
                status: 'pending',
                createdAt: new Date(),
                updatedAt: new Date(),
            };
            await paymentsCollection.insertOne(paymentRecord);
            console.log(`Pending payment ${paymentId} created for user ${userId}, Razorpay Order: ${order.id}`);

            const paymentPageUrl = `${process.env.APP_BASE_URL}/pay?paymentId=${paymentId}`;

            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    paymentId: paymentId,
                    paymentPageUrl: paymentPageUrl
                }),
                 headers: { 'Content-Type': 'application/json' }
            };

        } else if (gateway === 'paypal') {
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