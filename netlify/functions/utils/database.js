const { MongoClient } = require('mongodb');

// Load environment variables locally using dotenv
if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config({ path: '../../.env' }); // Adjust path if needed relative to function file
}

const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error("FATAL ERROR: MONGODB_URI environment variable is not set.");
    // In a real Netlify function, returning an error might be better than exiting
    // For local dev, this helps identify the issue quickly.
    process.exit(1);
}

const client = new MongoClient(uri);
let dbInstance = null;

async function connectToDatabase() {
    if (dbInstance) {
        // If already connected (cached connection), return the instance
        return dbInstance;
    }
    try {
        await client.connect();
        console.log("Successfully connected to MongoDB Atlas!");
        dbInstance = client.db("jobmailai"); // Use a specific database name, e.g., "jobmailai"
        return dbInstance;
    } catch (error) {
        console.error("Error connecting to MongoDB:", error);
        // In a real function, you might want to throw the error
        // or return a specific error object instead of exiting.
        await client.close(); // Ensure client is closed on connection error
        throw error; // Re-throw error to be caught by the function handler
    }
}

// Export the function to connect and potentially the client if needed elsewhere
module.exports = { connectToDatabase, client };

// Optional: Close the connection when the process exits (useful for local dev, might not run in serverless)
process.on('SIGINT', async () => {
    if (dbInstance) {
        await client.close();
        console.log('MongoDB connection closed.');
    }
    process.exit(0);
});