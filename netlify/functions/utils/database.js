const { MongoClient } = require('mongodb');

if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config({ path: '../../.env' });
}

const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error("FATAL ERROR: MONGODB_URI environment variable is not set.");
    process.exit(1);
}

const client = new MongoClient(uri);
let dbInstance = null;

async function connectToDatabase() {
    if (dbInstance) {
        return dbInstance;
    }
    try {
        await client.connect();
        console.log("Successfully connected to MongoDB Atlas!");
        dbInstance = client.db("jobmailai");
        return dbInstance;
    } catch (error) {
        console.error("Error connecting to MongoDB:", error);

        await client.close();
        throw error;
    }
}

module.exports = { connectToDatabase, client };

process.on('SIGINT', async () => {
    if (dbInstance) {
        await client.close();
        console.log('MongoDB connection closed.');
    }
    process.exit(0);
});