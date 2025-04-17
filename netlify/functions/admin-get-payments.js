const { connectToDatabase } = require('./utils/database');
const { verifyAdminToken } = require('./utils/auth');

exports.handler = async (event, context) => {
    const adminUser = verifyAdminToken(event);
    if (!adminUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
    }

     if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const db = await connectToDatabase();
        const paymentsCollection = db.collection("payments");

        const page = parseInt(event.queryStringParameters?.page || '1', 10);
        const limit = parseInt(event.queryStringParameters?.limit || '25', 10);
        const skip = (page - 1) * limit;

        const totalPayments = await paymentsCollection.countDocuments();

        const payments = await paymentsCollection
            .find({})
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();

        const sanitizedPayments = payments.map(p => ({
             paymentId: p.paymentId,
             userId: p.userId,
             gateway: p.gateway,
             gatewayOrderId: p.gatewayOrderId,
             amount: p.amount,
             currency: p.currency,
             status: p.status,
             createdAt: p.createdAt,
             updatedAt: p.updatedAt
        }));

        console.log(`Admin ${adminUser.email} fetched payments page ${page} (limit ${limit})`);
        return {
            statusCode: 200,
            body: JSON.stringify({
                success: true,
                data: sanitizedPayments,
                pagination: {
                    currentPage: page,
                    totalPages: Math.ceil(totalPayments / limit),
                    totalPayments: totalPayments,
                    limit: limit
                }
            }),
            headers: { 'Content-Type': 'application/json' }
        };

    } catch (error) {
         console.error(`Error in /admin-get-payments requested by ${adminUser?.email}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Internal Server Error', details: error.message }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
};