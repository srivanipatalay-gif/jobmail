// Server/JobMail_AI/netlify/functions/admin-get-users.js
const { connectToDatabase } = require('./utils/database');
const { verifyAdminToken } = require('./utils/auth'); // Import the auth helper

exports.handler = async (event, context) => {
    // --- Authentication Check ---
    const adminUser = verifyAdminToken(event);
    if (!adminUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
    }
    // --- End Authentication Check ---

    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection("users");

        // Pagination parameters
        const page = parseInt(event.queryStringParameters?.page || '1', 10);
        const limit = parseInt(event.queryStringParameters?.limit || '25', 10); // Default 25 users per page
        const skip = (page - 1) * limit;

        // Fetch total count for pagination info
        const totalUsers = await usersCollection.countDocuments();

        // Fetch paginated users, sorting by creation date descending
        const users = await usersCollection
            .find({})
            .sort({ createdAt: -1 }) // Show newest users first
            .skip(skip)
            .limit(limit)
            .toArray();

        // Calculate 'emailsToday' for each user
        const todayStr = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        const usersWithTodayCount = users.map(user => {
            const lastResetStr = user.lastReset ? new Date(user.lastReset).toISOString().split('T')[0] : '1970-01-01';
            const emailsToday = (lastResetStr === todayStr) ? (user.emailCount || 0) : 0;
            return {
                userId: user.userId,
                isPremium: user.isPremium,
                premiumExpiration: user.premiumExpiration,
                emailsToday: emailsToday, // Calculated field
                lastReset: user.lastReset, // Include for context
                createdAt: user.createdAt
                // Add other non-sensitive fields if needed
                // Exclude sensitive fields if any exist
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