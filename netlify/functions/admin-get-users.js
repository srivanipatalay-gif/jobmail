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
        const usersCollection = db.collection("users");

        const page = parseInt(event.queryStringParameters?.page || '1', 10);
        const limit = parseInt(event.queryStringParameters?.limit || '25', 10);
        const skip = (page - 1) * limit;

        const totalUsers = await usersCollection.countDocuments();

        const users = await usersCollection
            .find({})
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();

        const todayStr = new Date().toISOString().split('T')[0];
        const usersWithTodayCount = users.map(user => {
            const lastResetStr = user.lastReset ? new Date(user.lastReset).toISOString().split('T')[0] : '1970-01-01';
            const emailsToday = (lastResetStr === todayStr) ? (user.emailCount || 0) : 0;
            return {
                userId: user.userId,
                isPremium: user.isPremium,
                premiumExpiration: user.premiumExpiration,
                emailsToday: emailsToday, 
                lastReset: user.lastReset,
                createdAt: user.createdAt
            };
        });

        console.log(`Admin ${adminUser.email} fetched users page ${page} (limit ${limit})`);
        return {
            statusCode: 200,
            body: JSON.stringify({
                success: true,
                data: usersWithTodayCount,
                pagination: {
                    currentPage: page,
                    totalPages: Math.ceil(totalUsers / limit),
                    totalUsers: totalUsers,
                    limit: limit
                }
            }),
            headers: { 'Content-Type': 'application/json' }
        };

    } catch (error) {
        console.error(`Error in /admin-get-users requested by ${adminUser?.email}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Internal Server Error', details: error.message }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
};