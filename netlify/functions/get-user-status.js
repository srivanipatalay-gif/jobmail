// --- START: File /JobMail_AI/netlify/functions/get-user-status.js ---

const { connectToDatabase } = require('./utils/database');

exports.handler = async (event, context) => {
    // Only allow GET requests for fetching status
    if (event.httpMethod !== 'GET') {
        return {
            statusCode: 405, // Method Not Allowed
            body: JSON.stringify({ error: 'Method Not Allowed' }),
            headers: { 'Content-Type': 'application/json' },
        };
    }

    // Get userId from query parameters, e.g., /api/get-user-status?userId=xyz
    const userId = event.queryStringParameters?.userId;

    if (!userId) {
        return {
            statusCode: 400, // Bad Request
            body: JSON.stringify({ error: 'Missing required query parameter: userId' }),
            headers: { 'Content-Type': 'application/json' },
        };
    }

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection('users');

        const user = await usersCollection.findOne({ userId: userId });

        if (!user) {
            // If user not found, it might be the first time after install
            // The client should handle this and call /register
            // Returning 404 signals the client to register
            return {
                statusCode: 404,
                body: JSON.stringify({ error: 'User not found. Please register.' }),
                headers: { 'Content-Type': 'application/json' },
            };
        }

        // Perform usage reset check logic, same as in generate-email
        const currentDate = new Date();
        const currentDateStr = currentDate.toISOString().split('T')[0];
        let usageCount = user.emailCount || 0;
        let lastReset = user.lastReset || '1970-01-01';
        let needsUpdate = false;

        if (lastReset !== currentDateStr) {
            console.log(`Usage reset check for user ${userId} in GET /status. Old date: ${lastReset}, New date: ${currentDateStr}`);
            usageCount = 0; // Reset count for status check
            lastReset = currentDateStr; // Update reset date
            needsUpdate = true; // Mark that DB needs update
        }

        // Update DB only if the date needs resetting
        if (needsUpdate) {
            await usersCollection.updateOne(
                { userId: userId },
                { $set: { emailCount: 0, lastReset: lastReset } }
            );
            console.log(`Usage count/date reset for user ${userId} during status check.`);
        }

        // Determine premium status and limits
        const isPremium = user.isPremium && user.premiumExpiration && new Date(user.premiumExpiration) > currentDate;
        const limit = isPremium ? 40 : 10; // Use limits consistent with generate-email

        // Prepare the status object to return
        const userStatus = {
            userId: user.userId,
            usage: {
                count: usageCount, // Return the (potentially reset) count
                limit: limit,
                isPremium: isPremium,
                canSend: usageCount < limit // Check if they can send *now*
            },
            premiumExpiration: user.premiumExpiration || null, // Send expiration if available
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

// --- END: File /JobMail_AI/netlify/functions/get-user-status.js ---