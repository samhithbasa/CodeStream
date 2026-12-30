// How often one visitor may ask for something. Everything that costs money, sends an email or can be
// guessed at has a limit.
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

/** The visitor's address. On Render all requests come through Cloudflare, which writes it here itself. */
function addressOf(req) {
    const seen = process.env.RENDER && req.headers['cf-connecting-ip'];
    return seen || req.ip || req.socket?.remoteAddress || 'unknown';
}
const byAddress = (req) => ipKeyGenerator(addressOf(req));
const byEmail = (req) => `mail:${String(req.body?.email || '').trim().toLowerCase().slice(0, 200)}`;

const MINUTE = 60 * 1000;
const limit = (minutes, max, error, more = {}) => rateLimit({
    windowMs: minutes * MINUTE,
    limit: max,
    keyGenerator: byAddress,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error },
    ...more
});

module.exports = {
    addressOf,
    // Only wrong attempts count, so nobody is locked out by signing in often
    login: limit(15, 10, 'Too many wrong attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true }),
    register: limit(15, 15, 'Too many attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true }),
    // A school shares one address, so the address may ask more often than a single email
    code: [
        limit(15, 3, 'Three codes were sent to this email already. Please wait 15 minutes and try again.', { keyGenerator: byEmail }),
        limit(15, 12, 'Too many codes were asked for. Please wait 15 minutes and try again.')
    ],
    reset: [
        limit(60, 3, 'Too many password resets for this email. Please try again in an hour.', { keyGenerator: byEmail }),
        limit(60, 12, 'Too many password resets. Please try again in an hour.')
    ],
    contact: limit(15, 4, 'You have sent a few messages already. Please try again in 15 minutes.'),
    check: limit(1, 40, 'The code is being checked very often. Please wait a minute.'),
    ai: [
        limit(1, 8, 'That was a lot of questions at once. Please wait a minute.'),
        limit(24 * 60, 120, 'You have reached the number of questions for today. Please come back tomorrow.')
    ]
};
