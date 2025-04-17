const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET;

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
        if (decoded.role !== 'admin') {
             console.warn(`AUTH: Token valid but role is not admin (${decoded.role})`);
             return null;
        }
        return decoded;
    } catch (error) {
        console.error("AUTH: Token verification failed:", error.message);
        return null;
    }
}

module.exports = { verifyAdminToken };