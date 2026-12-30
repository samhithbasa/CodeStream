// Programs from the code editor: checking for mistakes, saving and sharing
const { randomUUID } = require('crypto');
const store = require('../store');
const limits = require('./limits');
const { guarded, cleanName } = require('./helpers');
const { authenticateToken } = require('./session');
const { LANGUAGES } = require('./languages');
const { LIMITS, finish, folder, forget } = require('./runner');

/** What a compiler said, as places in the code (counted from 0) */
function mistakes(said, lang) {
    const lines = said.split('\n');
    if (lang === 'Python') {
        const found = [];
        let line = null;
        for (const text of lines) {
            const place = text.match(/File ".*", line (\d+)/);
            if (place) line = Number(place[1]) - 1;
            else if (line !== null && /\w*Error:/.test(text)) {
                found.push({ line, column: 0, message: text.trim() });
                line = null;
            }
        }
        return found;
    }
    return lines.map((text) => text.match(/:(\d+):(?:(\d+):)?\s+(fatal error|error|warning):\s+(.*)/)).filter(Boolean)
        .map(([, line, column, kind, message]) => ({ line: line - 1, column: column ? column - 1 : 0, severity: kind === 'warning' ? 'warning' : 'error', message: message.trim() }));
}

/** The record if it belongs to the person asking; otherwise the refusal has been sent */
async function ownRecord(kind, req, res, what) {
    const record = await store[kind].get(req.params.id);
    if (!record) {
        res.status(404).json({ error: `${what} not found` });
        return null;
    }
    if (record.userId !== req.user.userId) {
        res.status(403).json({ error: `This ${what.toLowerCase()} belongs to someone else` });
        return null;
    }
    return record;
}

let checking = 0; // the editor asks after every pause in typing, so only two at a time

function routes(app, { sendSite }) {
    app.post('/lint', limits.check, guarded(async (req, res) => {
        const { code, lang } = req.body;
        if (typeof code !== 'string' || !code || !lang) return res.status(400).json({ error: 'Code and language are required!' });
        if (!Object.hasOwn(LANGUAGES, lang)) return res.status(400).json({ error: 'Unsupported language for linting!' });
        if (checking >= 2 || code.length > LIMITS.code) return res.json({ errors: [], skipped: true });
        checking += 1;
        const dir = folder();
        try {
            const { said } = await finish(LANGUAGES[lang].check(dir, code), dir, 20000);
            return res.json({ errors: mistakes(said, lang) });
        } finally {
            checking -= 1;
            forget(dir);
        }
    }, 'The code could not be checked'));

    app.post('/save-code', authenticateToken, guarded(async (req, res) => {
        const { code, lang, id } = req.body;
        const name = cleanName(req.body.name);
        if (!code || !lang || !name) return res.status(400).json({ error: 'Code, language, and name are required!' });
        // Saving again under the same name replaces the earlier version
        const before = id ? await store.codes.get(id) : null;
        const mine = before && before.userId === req.user.userId ? before : null;
        const record = await store.codes.put({
            id: mine ? mine.id : randomUUID(),
            name,
            code,
            lang,
            userId: req.user.userId,
            userEmail: req.user.email,
            createdAt: mine ? mine.createdAt : new Date(),
            updatedAt: new Date()
        });
        return res.json({ id: record.id, name, lang });
    }, 'Failed to save the code'));

    app.get('/saved-codes', authenticateToken, guarded(async (req, res) => {
        const codes = await store.codes.ofUser(req.user.userId);
        res.json(codes.map(({ id, name, lang, createdAt, updatedAt }) => ({ id, name, lang, createdAt, updatedAt })));
    }, 'Failed to retrieve saved codes'));

    app.get('/get-code/:id', authenticateToken, guarded(async (req, res) => {
        const record = await ownRecord('codes', req, res, 'Code');
        if (record) res.json(record);
    }, 'Failed to load code'));

    app.delete('/delete-code/:id', authenticateToken, guarded(async (req, res) => {
        const record = await ownRecord('codes', req, res, 'Code');
        if (!record) return;
        await store.codes.remove(record.id);
        res.json({ success: true, message: 'Code deleted successfully' });
    }, 'Failed to delete code'));

    app.put('/rename-code/:id', authenticateToken, guarded(async (req, res) => {
        const name = cleanName(req.body.name);
        if (!name) return res.status(400).json({ error: 'Name is required' });
        const record = await ownRecord('codes', req, res, 'Code');
        if (!record) return undefined;
        await store.codes.put({ ...record, name, updatedAt: new Date() });
        return res.json({ success: true, message: 'Code renamed successfully', name });
    }, 'Failed to rename code'));

    app.post('/share-code/:id', authenticateToken, guarded(async (req, res) => {
        const record = await ownRecord('codes', req, res, 'Code');
        if (!record) return;
        const shareId = randomUUID();
        const created = new Date().toISOString();
        await store.shares.put({ id: shareId, code: record.code, lang: record.lang, name: record.name, userId: record.userId, created });
        res.json({ shareId, created });
    }, 'Failed to share code'));

    app.get('/shared/:shareId', async (req, res) => {
        const share = await store.shares.get(req.params.shareId).catch(() => null);
        sendSite(res, share ? 200 : 404);
    });

    app.get('/shared-data/:shareId', guarded(async (req, res) => {
        const share = await store.shares.get(req.params.shareId);
        if (!share) return res.status(404).json({ error: 'Shared code not found' });
        return res.json({ code: share.code, lang: share.lang, name: share.name || 'Untitled', created: share.created, shareId: share.id });
    }, 'Error loading shared code'));
}

module.exports = { routes, ownRecord };
