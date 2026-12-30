// Small things used by several routes

/** Answers with a readable message when something breaks, for example the database */
const guarded = (work, message) => async (req, res) => {
    try {
        await work(req, res);
    } catch (error) {
        console.error(message, error);
        if (!res.headersSent) res.status(500).json({ error: message });
    }
};

const cleanName = (name) => String(name || '').trim().slice(0, 80);
const originOf = (req) => `${req.protocol}://${req.headers.host}`;
const isEmail = (text) => typeof text === 'string' && text.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

module.exports = { guarded, cleanName, originOf, isEmail };
