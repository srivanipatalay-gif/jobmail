const { v4: uuidv4 } = require('uuid');
const { connectToDatabase } = require('./utils/database'); // Adjust path if utils is inside functions

exports.handler = async (event, context) => {
    // Only allow POST requests for registration
    if (event.httpMethod !== 'POST') {
        return {
            statusCode: 405, // Method Not Allowed
            body: JSON.stringify({ error: 'Method Not Allowed' }),
            headers: { 'Content-Type': 'application/json' },
        };
    }

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection('users');

        const newUserId = uuidv4();
        const currentDate = new Date();
        const currentDateStr = currentDate.toISOString().split('T')[0]; // YYYY-MM-DD

        const newUser = {
            userId: newUserId,
            emailCount: 0,
            isPremium: false,
            premiumExpiration: null,
            lastReset: currentDateStr, // Set last reset date to today
            createdAt: currentDate,
        };

        // Insert the new user document into the 'users' collection
        const result = await usersCollection.insertOne(newUser);

        console.log(`New user registered: ${newUserId}, DB Result ID: ${result.insertedId}`);

        // Return the new User ID to the extension
        return {
            statusCode: 200,
            body: JSON.stringify({ userId: newUserId }),
            headers: { 'Content-Type': 'application/json' },
        };

    } catch (error) {
        console.error("Error in /register function:", error);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Internal Server Error', details: error.message }),
            headers: { 'Content-Type': 'application/json' },
        };
    }
    // Note: MongoDB connection closing is handled by caching or process exit handler in database.js
    // In serverless, connections are often reused across invocations.
};