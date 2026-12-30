// Signing in with Google
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { getDb } = require('../db');
const { GOOGLE, LOCAL } = require('./config');
const { loginKey } = require('./session');

const COOKIE = 'gstate';
const client = () => new OAuth2Client(GOOGLE.id, GOOGLE.secret, GOOGLE.back); // one per visitor, so no two get mixed up
/** Only to a page of this site: the address can be written by anyone */
const safe = (path) => (typeof path === 'string' && /^\/(?![/\\])/.test(path) ? path : '/login');

function routes(app) {
    app.get('/auth/google', (req, res) => {
        // Comes back with the answer and has to match, so nobody can sign a visitor in to a strange account
        const state = crypto.randomBytes(16).toString('hex');
        res.cookie(COOKIE, JSON.stringify([state, req.query.redirect ? safe(req.query.redirect) : '/login']), { httpOnly: true, sameSite: 'lax', secure: !LOCAL, maxAge: 10 * 60 * 1000, path: '/auth/google' });
        res.redirect(client().generateAuthUrl({
            prompt: 'select_account',
            scope: ['openid', 'https://www.googleapis.com/auth/userinfo.profile', 'https://www.googleapis.com/auth/userinfo.email'],
            state
        }));
    });

    app.get('/auth/google/callback', async (req, res) => {
        try {
            const kept = (req.headers.cookie || '').match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`))?.[1];
            const [state, back] = JSON.parse(decodeURIComponent(kept || '%5B%5D'));
            res.clearCookie(COOKIE, { path: '/auth/google' });
            // Cancelled at Google, or the page was open too long
            if (!req.query.code || !state || state !== req.query.state) return res.redirect('/login');

            const google = client();
            const { tokens } = await google.getToken(String(req.query.code));
            const person = (await google.verifyIdToken({ idToken: tokens.id_token, audience: GOOGLE.id })).getPayload();
            if (!person.email || !person.email_verified) return res.redirect('/login');

            const users = getDb().collection('users');
            let user = await users.findOne({ email: person.email });
            if (!user) {
                const fresh = { email: person.email, name: person.name, googleId: person.sub, picture: person.picture, createdAt: new Date(), isGoogleAuth: true };
                user = { ...fresh, _id: (await users.insertOne(fresh)).insertedId };
            }
            const target = safe(back);
            const token = loginKey(user, { isGoogleAuth: true, picture: user.picture });
            return res.redirect(`${target}${target.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`); // the page puts it away at once
        } catch (error) {
            console.error('Google sign-in did not work:', error.message);
            return res.status(500).type('text').send('Signing in with Google did not work. Please go back and try again.');
        }
    });
}

module.exports = { routes };
