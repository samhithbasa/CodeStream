// Who is asking: login keys, and what makes them invalid before their seven days are over
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { ADMIN_EMAILS } = require('./config');

const HS = { algorithm: 'HS256' };
const DAY = 86400;
const isAdmin = (user) => ADMIN_EMAILS.includes(user.email) || user.isAdmin === true;
const print = (token) => crypto.createHash('sha256').update(token).digest('hex');
const signedOut = () => getDb().collection('signedOut');

const loginKey = (user, more = {}) => jwt.sign(
    { userId: user._id, email: user.email, isAdmin: isAdmin(user), isGoogleAuth: false, ...more },
    process.env.JWT_SECRET,
    { ...HS, expiresIn: 7 * DAY }
);
const adminKey = () => jwt.sign({ username: 'admin', isAdmin: true }, process.env.JWT_SECRET, { ...HS, expiresIn: 8 * 3600 });

/** What the key says, or null if it is wrong, was signed out, or is older than the last new password */
async function read(token) {
    let user;
    try {
        user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
        return null;
    }
    if (await signedOut().findOne({ key: print(token) })) return null;
    if (!user.userId) return user.isAdmin ? user : null;
    const account = await getDb().collection('users').findOne({ _id: new ObjectId(user.userId) });
    if (!account) return null;
    if (account.keysFrom && user.iat * 1000 < new Date(account.keysFrom).getTime() - 1000) return null;
    return user;
}

const tokenOf = (req) => (req.headers.authorization || '').split(' ')[1];
const door = (allowed) => async (req, res, next) => {
    const token = tokenOf(req);
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
        const user = await read(token);
        if (!user) return res.status(403).json({ error: 'Invalid or expired token' });
        const refusal = allowed(user);
        if (refusal) return res.status(403).json({ error: refusal });
        req.user = user;
        return next();
    } catch (error) {
        console.error('Could not check a login:', error.message);
        return res.status(503).json({ error: 'The database cannot be reached right now. Please try again.' });
    }
};
const authenticateToken = door((user) => (user.userId ? null : 'Please sign in with your own account'));
const authenticateAdmin = door((user) => (isAdmin(user) ? null : 'Admin access required'));

/** From now on this key opens nothing. The database forgets it once it would have expired anyway. */
async function signOut(token) {
    const said = token && jwt.decode(token);
    if (!said?.exp || said.exp * 1000 < Date.now()) return;
    try {
        jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
        return; // not one of ours, so there is nothing to remember
    }
    await signedOut().updateOne({ key: print(token) }, { $set: { expiresAt: new Date(said.exp * 1000) } }, { upsert: true });
}
const prepare = () => signedOut().createIndex?.({ expiresAt: 1 }, { expireAfterSeconds: 0 });

function routes(app) {
    app.get('/verify-token', authenticateToken, (req, res) => res.json({
        valid: true,
        user: { ...req.user, isAdmin: isAdmin(req.user), isGoogleAuth: req.user.isGoogleAuth || false, picture: req.user.picture || null }
    }));
    app.get('/api/verify-admin-token', authenticateAdmin, (req, res) => res.json({ valid: true, user: req.user }));
    app.post('/logout', async (req, res) => {
        try {
            await signOut(tokenOf(req));
            res.json({ success: true, message: 'Logout successful' });
        } catch (error) {
            console.error('Could not sign out:', error.message);
            res.status(503).json({ error: 'Could not sign out on the server. Please try again.' });
        }
    });
}

module.exports = { routes, prepare, loginKey, adminKey, isAdmin, print, authenticateToken, authenticateAdmin };
