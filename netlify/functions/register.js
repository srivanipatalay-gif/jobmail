const { v4: uuidv4 } = require('uuid');
const { connectToDatabase } = require('./utils/database');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return {
            statusCode: 405,
            body: JSON.stringify({ error: 'Method Not Allowed' }),
            headers: { 'Content-Type': 'application/json' },
        };
    }

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection('users');

        const newUserId = uuidv4();
        const currentDate = new Date();
        const currentDateStr = currentDate.toISOString().split('T')[0]; 

        const newUser = {
            userId: newUserId,
            emailCount: 0,
            isPremium: false,
            premiumExpiration: null,
            lastReset: currentDateStr,
            createdAt: currentDate,
        };

        const result = await usersCollection.insertOne(newUser);

        console.log(`New user registered: ${newUserId}, DB Result ID: ${result.insertedId}`);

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
};