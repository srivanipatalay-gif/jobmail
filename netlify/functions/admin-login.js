// Server/JobMail_AI/netlify/functions/admin-login.js
const { connectToDatabase } = require('./utils/database');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error("FATAL ERROR: JWT_SECRET environment variable is not set.");
    // In a real app, you might prevent startup or return a specific error
}

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }
    if (!JWT_SECRET) {
         return { statusCode: 500, body: JSON.stringify({ error: 'Server configuration error: Missing JWT Secret' }) };
    }

    try {
        const { email, password } = JSON.parse(event.body);

        if (!email || !password) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Email and password are required' }) };
        }

        const db = await connectToDatabase();
        const adminsCollection = db.collection("admins");

        const admin = await adminsCollection.findOne({ email: email });

        if (!admin) {
            console.log(`Login attempt failed for email: ${email} - Admin not found`);
            return { statusCode: 401, body: JSON.stringify({ error: 'Invalid credentials' }) };
        }

        // Verify password
        const isMatch = await bcrypt.compare(password, admin.passwordHash);

        if (!isMatch) {
            console.log(`Login attempt failed for email: ${email} - Password mismatch`);
            return { statusCode: 401, body: JSON.stringify({ error: 'Invalid credentials' }) };
        }

        // --- Password is valid - Generate JWT ---
        const payload = {
            userId: admin._id, // Use MongoDB ObjectId as internal ID
            email: admin.email,
            role: admin.role || 'admin' // Use role from DB or default
        };

        const token = jwt.sign(
            payload,
            JWT_SECRET,
            { expiresIn: '8h' } // Token valid for 8 hours
        );

        console.log(`Successful login for admin: ${email}`);
        return {
            statusCode: 200,
            body: JSON.stringify({
                success: true,
                message: 'Login successful',
                token: token,
                admin: { email: admin.email, role: admin.role || 'admin' } // Send back basic admin info
            }),
            headers: { 'Content-Type': 'application/json' }
        };

    } catch (error) {
        console.error('Error during admin login:', error);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Internal Server Error', details: error.message }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
    // MongoDB connection closing is handled globally or by cache timeout
};