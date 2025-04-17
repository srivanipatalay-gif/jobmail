// Server/JobMail_AI/netlify/functions/utils/auth.js
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET;

/**
 * Verifies the JWT from the Authorization header.
 * @param {object} event - The Netlify function event object.
 * @returns {object|null} The decoded JWT payload if valid, otherwise null.
 */
function verifyAdminToken(event) {
    if (!JWT_SECRET) {
        console.error("AUTH ERROR: JWT_SECRET environment variable is not set.");
        return null;
    }

    const authHeader = event.headers['authorization'] || event.headers['Authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        console.log("AUTH: Missing or invalid Authorization header.");
        return null;
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
        console.log("AUTH: Token missing after Bearer.");
        return null;
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        // Optional: Check if the role is specifically 'admin' if needed
        if (decoded.role !== 'admin') {
             console.warn(`AUTH: Token valid but role is not admin (${decoded.role})`);
             return null; // Or handle roles differently if you add more roles later
        }
        // console.log("AUTH: Token verified successfully for", decoded.email);
        return decoded; // Return the payload (contains userId, email, role)
    } catch (error) {
        console.error("AUTH: Token verification failed:", error.message);
        return null;
    }
}

module.exports = { verifyAdminToken };