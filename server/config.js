// Settings that several parts of the server need
const os = require('os');
const path = require('path');

const list = (text, own) => (text ? text.split(/[\s,]+/).filter(Boolean) : own);

module.exports = {
    PORT: process.env.PORT || 3000,
    TEMP: path.join(os.tmpdir(), 'compilex_temp'), // programs of visitors are written and run here
    SITE: path.join(__dirname, '..', 'client', 'dist'),
    // On the visitor's own computer codes and links may be shown in the log; never on the real server
    LOCAL: !process.env.RENDER && process.env.NODE_ENV !== 'production',
    // The portfolio may show some public pages in a frame
    PORTFOLIO_ORIGINS: list(process.env.PORTFOLIO_ORIGINS, ['https://portfolio-one-drab-78.vercel.app', 'http://localhost:5173']).join(' '),
    ADMIN_EMAILS: list(process.env.ADMIN_EMAILS, ['samhith_basa@srmap.edu.in', 'samhithbasa12@gmail.com']),
    GOOGLE: {
        id: process.env.GOOGLE_CLIENT_ID,
        secret: process.env.GOOGLE_CLIENT_SECRET,
        back: process.env.GOOGLE_REDIRECT_URL || 'http://localhost:3000/auth/google/callback'
    }
};
