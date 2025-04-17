const { connectToDatabase } = require('./utils/database');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'GET') {
        return {
            statusCode: 405,
            body: JSON.stringify({ error: 'Method Not Allowed' }),
            headers: { 'Content-Type': 'application/json' },
        };
    }

    const userId = event.queryStringParameters?.userId;

    if (!userId) {
        return {
            statusCode: 400,
            body: JSON.stringify({ error: 'Missing required query parameter: userId' }),
            headers: { 'Content-Type': 'application/json' },
        };
    }

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection('users');

        const user = await usersCollection.findOne({ userId: userId });

        if (!user) {
            return {
                statusCode: 404,
                body: JSON.stringify({ error: 'User not found. Please register.' }),
                headers: { 'Content-Type': 'application/json' },
            };
        }

        const currentDate = new Date();
        const currentDateStr = currentDate.toISOString().split('T')[0];
        let usageCount = user.emailCount || 0;
        let lastReset = user.lastReset || '1970-01-01';
        let needsUpdate = false;

        if (lastReset !== currentDateStr) {
            console.log(`Usage reset check for user ${userId} in GET /status. Old date: ${lastReset}, New date: ${currentDateStr}`);
            usageCount = 0;
            lastReset = currentDateStr; 
            needsUpdate = true;
        }

        if (needsUpdate) {
            await usersCollection.updateOne(
                { userId: userId },
                { $set: { emailCount: 0, lastReset: lastReset } }
            );
            console.log(`Usage count/date reset for user ${userId} during status check.`);
        }

        const isPremium = user.isPremium && user.premiumExpiration && new Date(user.premiumExpiration) > currentDate;
        const limit = isPremium ? 40 : 10;

        const userStatus = {
            userId: user.userId,
            usage: {
                count: usageCount,
                limit: limit,
                isPremium: isPremium,
                canSend: usageCount < limit
            },
            premiumExpiration: user.premiumExpiration || null,
        };

        return {
            statusCode: 200,
            body: JSON.stringify(userStatus),
            headers: { 'Content-Type': 'application/json' },
        };

    } catch (error) {
        console.error(`Error in /get-user-status for user ${userId}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Internal Server Error', details: error.message }),
            headers: { 'Content-Type': 'application/json' },
        };
    }
};