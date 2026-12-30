// Registering, signing in, a new password, and deleting an account
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const store = require('../store');
const mail = require('./mail');
const limits = require('./limits');
const { LOCAL } = require('./config');
const { guarded, originOf, isEmail } = require('./helpers');
const { authenticateToken, loginKey, adminKey, print } = require('./session');

const MINUTE = 60 * 1000;
const WRONG_CODES = 5; // then a new code has to be asked for
const users = () => getDb().collection('users');
const otps = () => getDb().collection('otps');
const resets = () => getDb().collection('passwordResets');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(print(String(a))), Buffer.from(print(String(b))));
/** Only on the developer's own computer, where no email service may be running */
const note = (text) => LOCAL && console.log(`[only on your own computer] ${text}`);

function routes(app, { apps }) {
    app.post('/send-otp', limits.code, guarded(async (req, res) => {
        const { email } = req.body;
        if (!isEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
        if (await users().findOne({ email })) return res.status(400).json({ error: 'Email already registered' });

        const otp = String(crypto.randomInt(100000, 1000000));
        await otps().updateOne({ email }, { $set: { otp, tries: 0, expiresAt: new Date(Date.now() + 5 * MINUTE) } }, { upsert: true });
        try {
            await mail.send('otp-email', { to: email, otp });
            return res.json({ message: 'OTP sent successfully' });
        } catch (error) {
            console.error(`The code was not sent: ${error.message}`);
            note(`OTP Code: ${otp}`);
            return res.json({ simulated: true, message: 'The email could not be sent' });
        }
    }, 'Failed to send OTP'));

    app.post('/verify-otp', limits.register, guarded(async (req, res) => {
        const { email, otp, loginPassword } = req.body;
        if (typeof email !== 'string' || typeof otp !== 'string' || typeof loginPassword !== 'string') {
            return res.status(400).json({ error: 'Email, code and password are required' });
        }
        if (loginPassword.length < 8) return res.status(400).json({ error: 'Login password must be at least 8 characters' });

        const record = await otps().findOne({ email });
        if (!record) return res.status(400).json({ error: 'Invalid OTP' });
        if (new Date() > record.expiresAt) return res.status(400).json({ error: 'OTP expired' });
        if (!same(record.otp, otp)) {
            const tries = (record.tries || 0) + 1;
            if (tries >= WRONG_CODES) {
                await otps().deleteOne({ email });
                return res.status(400).json({ error: 'Too many wrong codes. Please ask for a new one.' });
            }
            await otps().updateOne({ email }, { $set: { tries } });
            return res.status(400).json({ error: 'Invalid OTP' });
        }
        if (await users().findOne({ email })) return res.status(400).json({ error: 'Email already registered' });

        await users().insertOne({ email, loginPassword: await bcrypt.hash(loginPassword, 10), createdAt: new Date() });
        await otps().deleteOne({ email });
        return res.json({ message: 'Registration successful' });
    }, 'Registration failed'));

    app.post('/login', limits.login, guarded(async (req, res) => {
        const { email, password } = req.body;
        if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Email and password are required' });

        const user = await users().findOne({ email });
        if (user && !user.loginPassword) return res.status(401).json({ error: 'This account was made with Google. Please use the Google button.' });
        if (!user || !(await bcrypt.compare(password, user.loginPassword))) return res.status(401).json({ error: 'Invalid email or password' });

        return res.json({
            message: 'Login successful',
            token: loginKey(user),
            user: { email: user.email, userId: user._id },
            redirect: '/editor'
        });
    }, 'Could not sign you in. Please try again.'));

    app.post('/admin-login', limits.login, (req, res) => {
        const { ADMIN_USERNAME: name, ADMIN_PASSWORD: password } = process.env;
        const right = name && password && same(req.body.username, name) && same(req.body.password, password);
        return right ? res.json({ token: adminKey() }) : res.status(401).json({ error: 'Invalid credentials' });
    });

    // The answer is always the same, so nobody can find out here who has an account
    app.post('/forgot-password', limits.reset, guarded(async (req, res) => {
        const { email } = req.body;
        if (!isEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
        const user = await users().findOne({ email });
        if (user) {
            // Not a login key: it can do nothing but set a new password. The database keeps only its print.
            const key = crypto.randomBytes(32).toString('base64url');
            await resets().updateOne({ email }, { $set: { token: print(key), expiresAt: new Date(Date.now() + 60 * MINUTE) } }, { upsert: true });
            const resetLink = `${originOf(req)}/reset-password?token=${key}&email=${encodeURIComponent(email)}`;
            mail.sendQuietly('reset-email', { to: email, resetLink }).then((sent) => sent || note(`Reset Link: ${resetLink}`));
        }
        return res.json({ message: 'If this email has an account, a link is on its way.' });
    }, 'Failed to process password reset'));

    app.post('/reset-password', limits.register, guarded(async (req, res) => {
        const { email, token, newPassword } = req.body;
        if (typeof email !== 'string' || typeof token !== 'string' || typeof newPassword !== 'string') {
            return res.status(400).json({ error: 'All fields are required' });
        }
        if (newPassword.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

        const record = await resets().findOne({ email, token: print(token) });
        if (!record || new Date() > new Date(record.expiresAt)) return res.status(400).json({ error: 'Invalid or expired token' });

        // Whoever was signed in with the old password is signed out everywhere
        await users().updateOne({ email }, { $set: { loginPassword: await bcrypt.hash(newPassword, 10), keysFrom: new Date() } });
        await resets().deleteOne({ email });
        return res.json({ message: 'Password updated successfully' });
    }, 'Failed to reset password'));

    app.get('/api/user-stats', authenticateToken, guarded(async (req, res) => {
        const { userId } = req.user;
        const [codes, projects, user] = await Promise.all([store.codes.ofUser(userId), store.projects.ofUser(userId), users().findOne({ _id: new ObjectId(userId) })]);
        res.json({
            success: true,
            stats: { codeCount: codes.length, projectCount: projects.length, totalItems: codes.length + projects.length, memberSince: user ? user.createdAt : new Date() }
        });
    }, 'Failed to fetch user statistics'));

    app.delete('/api/delete-account', authenticateToken, limits.login, guarded(async (req, res) => {
        const { userId } = req.user;
        const user = await users().findOne({ _id: new ObjectId(userId) });
        if (!user) return res.status(404).json({ error: 'User not found' });

        // People who came with Google have no password here
        if (user.loginPassword || !user.googleId) {
            const { password } = req.body;
            if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'Password required for account deletion' });
            if (!(await bcrypt.compare(password, user.loginPassword || ''))) return res.status(401).json({ error: 'Incorrect password' });
        }

        for (const kind of ['codes', 'shares', 'projects', 'assets']) await store[kind].removeOfUser(userId);
        await apps.removeOfUser(userId);
        await getDb().collection('codes').deleteMany({ userId: userId.toString() });
        await getDb().collection('sharedCodes').deleteMany({ userId: userId.toString() });
        await users().deleteOne({ _id: new ObjectId(userId) }); // then the account itself
        return res.json({ success: true, message: 'Account and all associated data deleted successfully' });
    }, 'Failed to delete account'));
}

module.exports = { routes };
