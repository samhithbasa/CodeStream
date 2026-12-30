// Apps with React, a backend and a database: saving, trying out, publishing and serving them
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { apps } = require('../store');
const { createDbGateway } = require('./dbGateway');
const { createRunner, kindOf } = require('./runner');
const { seal, unseal, isSealed } = require('./vault');
const ownDb = require('./ownDb');

const ADDRESS = /^\/app\/([a-z0-9]{12})(?:~([a-z0-9]{24}))?(\/[^?]*)?(\?.*)?$/;
const APART = 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';
const letters = (n) => { let s = ''; while (s.length < n) s += crypto.randomBytes(n).toString('base64').toLowerCase().replace(/[^a-z0-9]/g, ''); return s.slice(0, n); };
const databaseOf = (id) => `csapp_${id}`;
const sha = (x) => crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex');

/** Published apps live under /app/<id>/ and run apart from CodeStream, without storage of their own.
    This makes addresses such as /api/notes, and localStorage, work there as on any other server. */
const helper = (base) => `<script>(() => {
const base = ${JSON.stringify(base)};
const here = (u) => { u = String(u); const o = location.protocol + '//' + location.host; if (u.startsWith(o + '/')) u = u.slice(o.length); return u[0] === '/' && u[1] !== '/' && u !== base && !u.startsWith(base + '/') ? base + u : u; };
const f = window.fetch; window.fetch = (r, o) => f(r instanceof Request ? new Request(here(r.url), r) : here(r), o);
const x = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { return x.call(this, m, here(u), ...r); };
const S = window.WebSocket; window.WebSocket = class extends S { constructor(u, p) { const l = new URL(u, location.href.replace(/^http/, 'ws')); if (l.host === location.host) l.pathname = here(l.pathname); super(l.href, p); } };
const E = window.EventSource; window.EventSource = class extends E { constructor(u, o) { super(here(u), o); } };
addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href^="/"]'); if (a) a.setAttribute('href', here(a.getAttribute('href'))); }, true);
addEventListener('submit', (e) => { const a = e.target.getAttribute('action'); if (a && a[0] === '/') e.target.setAttribute('action', here(a)); }, true);
for (const name of ['localStorage', 'sessionStorage']) { try { window[name]; } catch (e) { const kept = new Map(); Object.defineProperty(window, name, { value: { getItem: (k) => kept.has(String(k)) ? kept.get(String(k)) : null, setItem: (k, v) => { kept.set(String(k), String(v)); }, removeItem: (k) => { kept.delete(String(k)); }, clear: () => kept.clear(), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } } }); } }
if (parent !== window) { addEventListener('error', (e) => { if (e.message) parent.postMessage({ type: 'PREVIEW_ERROR', message: e.message }, '*'); }); addEventListener('unhandledrejection', (e) => parent.postMessage({ type: 'PREVIEW_ERROR', message: String(e.reason && e.reason.message || e.reason) }, '*')); }
})();</script>`;
function fit(html, base) {
    const out = html.replace(/(\s(?:src|href|action|poster)\s*=\s*["'])\/(?!\/)/gi, `$1${base}/`);
    const head = helper(base);
    return /<head[^>]*>/i.test(out) ? out.replace(/<head[^>]*>/i, (t) => t + head) : /<html[^>]*>/i.test(out) ? out.replace(/<html[^>]*>/i, (t) => t + head) : /<!doctype[^>]*>/i.test(out) ? out.replace(/<!doctype[^>]*>/i, (t) => t + head) : head + out;
}

const gateway = createDbGateway(() => getDb().client);
const runner = createRunner({ openDb: (key, db) => gateway.open(key.replace('~', '_'), db), closeDb: (key) => gateway.close(key.replace('~', '_')) });

// The published part is asked for with every picture and every request, so it stays in memory a while
const near = new Map();
async function appOf(id) {
    const kept = near.get(id);
    if (kept && Date.now() - kept.at < 60000) return kept.app;
    const app = await apps.get(id);
    if (near.size > 40) near.clear();
    if (app) near.set(id, { app, at: Date.now() });
    return app;
}
const put = async (app) => { await apps.put(app); near.set(app.id, { app, at: Date.now() }); return app; };

/** What an address stands for: the published app, or the try-out of its owner, who has the key */
async function find(url) {
    const m = ADDRESS.exec(url);
    if (!m) return null;
    const [, id, key, path, query = ''] = m;
    const app = await appOf(id);
    if (!app || (key && key !== app.draftKey)) return { missing: true };
    const version = key ? app.draft : app.live;
    if (!version) return { missing: true };
    return { app, version, key: key ? `${id}~d` : id, base: `/app/${id}${key ? `~${key}` : ''}`, path, query };
}
/** The settings of an app as its program gets them */
const envOf = (app) => {
    const env = Object.fromEntries(Object.entries(app.env || {}).map(([name, value]) => [name, unseal(value, app.id)]));
    if (app.ownDb) env.MONGODB_URI = unseal(app.ownDb.address, app.id);
    return env;
};
/** The database of an app: the one of its owner, or the part of ours that belongs to it */
const dataOf = async (app) => (app.ownDb ? ownDb.reach(unseal(app.ownDb.address, app.id)) : getDb().client.db(databaseOf(app.id)));
async function emptyOurs(id) {
    // The database user may not drop a whole database; one without lists disappears by itself
    const db = getDb().client?.db(databaseOf(id));
    for (const { name } of db ? await db.listCollections({}, { nameOnly: true }).toArray() : []) if (!name.startsWith('system.')) await db.dropCollection(name);
}
const wake = (found) => runner.wake(found.key, { files: found.version.files, env: () => envOf(found.app), db: databaseOf(found.app.id) });
const hasServer = (version) => Boolean(kindOf(version.files));

/** Everything under /app/. It comes before all other parts of the server, because it passes requests on as they are. */
function serve(sendWaiting) {
    return async (req, res, next) => {
        if (!req.url.startsWith('/app/')) return next();
        const say = (status, text) => res.status(status).type('text').send(text);
        try {
            const found = await find(req.url);
            if (!found) return next();
            if (found.missing) return next();
            const { version, base, path, query } = found;
            if (!path) return res.redirect(302, `${base}/${query}`);
            res.setHeader('Access-Control-Allow-Origin', '*'); // its own pages count as strangers, because they run apart
            if (req.method === 'OPTIONS' && req.headers['access-control-request-method']) {
                res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PUT,PATCH,DELETE');
                res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
                res.setHeader('Access-Control-Max-Age', '600');
                return res.status(204).end();
            }
            const page = req.method === 'GET' && /text\/html/.test(req.headers.accept || '') && (req.headers['x-visit'] === '1' || !['empty', 'image', 'script', 'style'].includes(req.headers['sec-fetch-dest'])); // x-visit: wake-sw.js
            const server = hasServer(version);
            if (page && server && !runner.port(found.key)) {
                wake(found).catch(() => {});
                res.setHeader('Cache-Control', 'no-store');
                return sendWaiting(res);
            }
            res.setHeader('Content-Security-Policy', APART);
            res.removeHeader('X-Frame-Options');
            const client = version.client;
            const api = /^\/api(\/|$)/.test(path);
            if (client && ['GET', 'HEAD'].includes(req.method) && !api) {
                const name = decodeURIComponent(path.slice(1));
                res.setHeader('Cache-Control', 'no-cache');
                if (name === 'app.js' || name === 'app.css') return res.type(name.slice(4)).send(client[name.slice(4)] || '');
                if (page && (!server || !/\.\w+$/.test(name) || name === 'index.html')) return res.type('html').send(fit(client.html, base));
                if (!server) return say(404, 'Not found');
            }
            if (!server) return say(404, 'This app has no backend');
            return await pass(req, res, found, await wake(found));
        } catch (error) {
            if (!res.headersSent) return say(503, error.message);
            return res.destroy();
        }
    };
}

/** Never hand CodeStream's own login to somebody's app */
const cookies = (text) => String(text || '').split(/;\s*/).filter((c) => c && !/^token=/.test(c)).join('; ');
function headersFor(req) {
    const headers = { ...req.headers, 'accept-encoding': 'identity', 'x-forwarded-for': req.ip || '', 'x-forwarded-proto': req.protocol || 'https' };
    const rest = cookies(headers.cookie);
    if (rest) headers.cookie = rest; else delete headers.cookie;
    return headers;
}
function pass(req, res, found, port) {
    return new Promise((resolve) => {
        const out = runner.use(found.key);
        res.on('close', () => (out(), resolve()));
        const ask = http.request({ host: '127.0.0.1', port, method: req.method, path: found.path + found.query, headers: headersFor(req) }, (answer) => {
            res.status(answer.statusCode);
            for (const [name, value] of Object.entries(answer.headers)) {
                if (/^(connection|keep-alive|transfer-encoding|set-cookie|content-security-policy|x-frame-options|strict-transport-security|service-worker-allowed|clear-site-data|access-control-.*)$/.test(name)) continue;
                res.setHeader(name, name === 'location' && value[0] === '/' && value[1] !== '/' ? found.base + value : value);
            }
            res.setHeader('Access-Control-Expose-Headers', '*');
            if (!/text\/html/.test(answer.headers['content-type'] || '') || req.method === 'HEAD') return answer.pipe(res);
            const parts = [];
            answer.on('data', (d) => parts.push(d));
            answer.on('end', () => {
                res.removeHeader('content-length');
                res.removeHeader('etag');
                res.end(fit(Buffer.concat(parts).toString('utf8'), found.base));
            });
            return undefined;
        });
        ask.on('error', () => {
            if (!res.headersSent) res.status(502).type('text').send('The app did not answer. Its log may say why.');
            else res.destroy();
        });
        req.pipe(ask);
        res.on('close', () => ask.destroy());
    });
}

/** Live connections (WebSocket). True when the address belongs to an app. */
function upgrade(req, socket, head) {
    if (!req.url.startsWith('/app/')) return false;
    (async () => {
        const found = await find(req.url);
        if (!found || found.missing || !hasServer(found.version)) return socket.destroy();
        const port = await wake(found);
        const out = runner.use(found.key);
        const to = net.connect(port, '127.0.0.1', () => {
            const headers = headersFor(req);
            delete headers['accept-encoding'];
            to.write(`GET ${found.path || '/'}${found.query} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
            if (head.length) to.write(head);
            socket.pipe(to).pipe(socket);
        });
        const end = () => (out(), to.destroy(), socket.destroy());
        for (const s of [to, socket]) s.on('error', end).on('close', end);
        return undefined;
    })().catch(() => socket.destroy());
    return true;
}

// ---- What the studio asks for ----
const NAME = /^(client|server)\/(?:[\w@.-]+\/)*[\w@.-]+$/;
function checked({ files, client }) {
    const problem = (text) => { throw Object.assign(new Error(text), { say: true }); };
    if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) problem('The app has no files.');
    if (Object.keys(files).length > 150) problem('An app can have up to 150 files.');
    let size = 0;
    for (const [name, text] of Object.entries(files)) {
        if (!NAME.test(name) || name.split('/').some((p) => /^\.+$/.test(p)) || typeof text !== 'string') problem(`The file name "${String(name).slice(0, 80)}" cannot be used.`);
        size += text.length;
    }
    if (size > 2e6) problem('The files of an app can have up to 2 MB together.');
    const built = client && typeof client.html === 'string' ? { html: client.html, js: String(client.js || ''), css: String(client.css || '') } : null;
    if (built && built.html.length + built.js.length + built.css.length > 6e6) problem('The built page is larger than 6 MB. Remove a large package or picture.');
    return { files, client: built };
}

function routes(app, { authenticateToken, authenticateAdmin, isAdmin }) {
    const users = () => getDb().collection('users');
    const permission = async (user) => {
        if (isAdmin(user)) return 'yes';
        return (await users().findOne({ _id: new ObjectId(String(user.userId)) }))?.publisher || 'none';
    };
    const route = (work) => async (req, res) => {
        try {
            await work(req, res);
        } catch (error) {
            if (!error.say) console.error('Apps:', error);
            if (!res.headersSent) res.status(error.say ? 400 : 500).json({ error: error.say ? error.message : 'Something went wrong with this app. Please try again.' });
        }
    };
    const own = async (req, res) => {
        const found = await appOf(req.params.id);
        if (found && found.userId === String(req.user.userId)) return found;
        res.status(404).json({ error: 'App not found' });
        return null;
    };
    const allowed = async (req, res) => {
        const p = await permission(req.user);
        if (p === 'yes') return true;
        res.status(403).json({ error: p === 'asked' ? 'Your request is waiting for approval.' : 'Running a backend needs approval first.', permission: p });
        return false;
    };
    const addressOf = (req, a) => `${req.protocol}://${req.headers.host}/app/${a.id}/`;
    const outline = (req, a) => ({ id: a.id, name: a.name, createdAt: a.createdAt, updatedAt: a.updatedAt, kind: kindOf(a.files) || 'react', live: a.live ? { at: a.live.at, url: addressOf(req, a) } : null });
    const full = (req, a) => ({ ...outline(req, a), files: a.files, envNames: Object.keys(a.env || {}), ownDb: a.ownDb ? { host: a.ownDb.host, database: a.ownDb.database } : null });

    async function save(req) {
        const { files, client } = checked(req.body);
        const before = req.body.id ? await appOf(req.body.id) : null;
        const mine = before && before.userId === String(req.user.userId) ? before : null;
        if (!mine && (await apps.ofUser(req.user.userId)).length >= 20) throw Object.assign(new Error('You can keep up to 20 apps. Delete one first.'), { say: true });
        const next = {
            ...(mine || { id: letters(12), userId: String(req.user.userId), draftKey: letters(24), env: {}, live: null, draft: null, createdAt: new Date() }),
            name: String(req.body.name || mine?.name || 'Untitled app').trim().slice(0, 80) || 'Untitled app', files, updatedAt: new Date()
        };
        for (const [name, value] of Object.entries(next.env || {})) if (!isSealed(value)) next.env = { ...next.env, [name]: seal(value, next.id) }; // from before values were encrypted
        return { next, client };
    }

    app.get('/api/apps', authenticateToken, route(async (req, res) => res.json((await apps.ofUser(req.user.userId)).map((a) => outline(req, a)))));
    app.get('/api/apps/permission', authenticateToken, route(async (req, res) => res.json({ permission: await permission(req.user) })));
    app.post('/api/apps/permission', authenticateToken, route(async (req, res) => {
        if (['none', 'no'].includes(await permission(req.user))) await users().updateOne({ _id: new ObjectId(String(req.user.userId)) }, { $set: { publisher: 'asked', publisherNote: String(req.body.note || '').slice(0, 300), publisherAsked: new Date() } });
        res.json({ permission: await permission(req.user) });
    }));
    app.get('/api/admin/publishers', authenticateAdmin, route(async (req, res) => {
        const list = await users().find({ publisher: { $in: ['asked', 'yes', 'no'] } }).toArray();
        res.json(list.map((u) => ({ id: String(u._id), email: u.email, permission: u.publisher, note: u.publisherNote || '', asked: u.publisherAsked })));
    }));
    app.put('/api/admin/publishers/:id', authenticateAdmin, route(async (req, res) => {
        const publisher = req.body.allowed === true ? 'yes' : 'no';
        await users().updateOne({ _id: new ObjectId(req.params.id) }, { $set: { publisher } });
        if (publisher === 'no') for (const a of await apps.ofUser(req.params.id)) { // their backends stop as well
            for (const key of [a.id, `${a.id}~d`]) runner.stop(key);
            if (a.live && hasServer(a.live)) await put({ ...a, live: null });
        }
        res.json({ permission: publisher });
    }));

    app.post('/api/apps/save', authenticateToken, route(async (req, res) => res.json(full(req, await put((await save(req)).next)))));
    app.post('/api/apps/run', authenticateToken, route(async (req, res) => {
        const server = kindOf(req.body.files || {});
        if (server && !(await allowed(req, res))) return;
        const { next, client } = await save(req);
        const print = sha([Object.entries(next.files).filter(([n]) => n.startsWith('server/')).sort(), next.env, next.ownDb]);
        const key = `${next.id}~d`;
        const same = next.draft?.print === print && !req.body.restart;
        next.draft = { files: next.files, client, print };
        await put(next);
        if (server) {
            if (!same || runner.state(key).status === 'failed') runner.stop(key);
            runner.wake(key, { files: next.files, env: () => envOf(next), db: databaseOf(next.id), fresh: true }).catch(() => {});
        } else runner.stop(key);
        res.json({ ...full(req, next), preview: `/app/${next.id}~${next.draftKey}/` });
    }));
    app.post('/api/apps/publish', authenticateToken, route(async (req, res) => {
        const server = kindOf(req.body.files || {});
        if (server && !(await allowed(req, res))) return;
        const { next, client } = await save(req);
        if (!server && !client) throw Object.assign(new Error('There is nothing to publish yet.'), { say: true });
        const before = next.live;
        next.live = { files: next.files, client, at: new Date() };
        await put(next);
        for (const key of [next.id, `${next.id}~d`]) runner.stop(key); // the try-out makes room for the real one
        if (server) {
            // The link is handed out only when the app has really started
            try {
                await runner.wake(next.id, { files: next.files, env: () => envOf(next), db: databaseOf(next.id), fresh: true });
            } catch (error) {
                // Published, and it wakes with its first visit
                if (error.crowded) return res.json(full(req, next));
                next.live = before;
                await put(next);
                runner.stop(next.id);
                return res.status(422).json({ error: `Not published, because it does not start: ${error.message}${before ? ' The version from before is still online.' : ''}`, id: next.id, logs: 'live' });
            }
        }
        return res.json(full(req, next));
    }));
    app.get('/api/apps/:id', authenticateToken, route(async (req, res) => { const a = await own(req, res); if (a) res.json(full(req, a)); }));
    app.put('/api/apps/:id', authenticateToken, route(async (req, res) => {
        const a = await own(req, res);
        if (!a) return;
        const next = { ...a, updatedAt: new Date() };
        if (req.body.name) next.name = String(req.body.name).trim().slice(0, 80) || a.name;
        if (req.body.env) {
            const { name, value } = req.body.env;
            if (!/^[A-Za-z_]\w{0,60}$/.test(name || '') || ['PORT', 'HOST', 'PATH', 'HOME', 'NODE_OPTIONS', 'LD_PRELOAD', 'PYTHONPATH'].includes(name)) return res.status(400).json({ error: 'This name cannot be used. Letters, numbers and _ are fine.' });
            if (name === 'MONGODB_URI' && value !== null) return res.status(400).json({ error: 'Your own database has its own field, further down on this page.' });
            next.env = { ...a.env };
            if (value === null) delete next.env[name];
            else next.env[name] = seal(String(value ?? '').slice(0, 4000), a.id);
            for (const key of [a.id, `${a.id}~d`]) runner.stop(key, 'Settings changed');
        }
        return res.json(full(req, await put(next)));
    }));
    const remove = async (a) => {
        for (const key of [a.id, `${a.id}~d`]) runner.forget(key);
        near.delete(a.id);
        await apps.remove(a.id);
        await emptyOurs(a.id); // a database of its owner is never touched here
    };
    // Use the owner's MongoDB. What the app has stored with us moves there, and is then deleted here.
    app.put('/api/apps/:id/database', authenticateToken, route(async (req, res) => {
        const a = await own(req, res);
        if (!a || !(await allowed(req, res))) return undefined;
        const { uri, host, database } = ownDb.readAddress(req.body.address, a.id);
        await ownDb.tryOut(uri);
        for (const key of [a.id, `${a.id}~d`]) runner.stop(key, 'The database changed');
        let copied = 0;
        if (!a.ownDb) {
            try {
                copied = await ownDb.copy(getDb().client.db(databaseOf(a.id)), await ownDb.reach(uri));
            } catch (error) {
                console.error('Apps: moving the data failed:', error.message);
                throw Object.assign(new Error('Your data could not be moved, so nothing was changed here. The new database may hold a part of it; empty it and try again.'), { say: true });
            }
        }
        const { MONGODB_URI, ...env } = a.env || {};
        const next = await put({ ...a, env, ownDb: { address: seal(uri, a.id), host, database }, updatedAt: new Date() });
        if (copied !== null && !a.ownDb) await emptyOurs(a.id);
        return res.json({ ...full(req, next), copied });
    }));
    app.delete('/api/apps/:id/database', authenticateToken, route(async (req, res) => {
        const a = await own(req, res);
        if (!a) return;
        for (const key of [a.id, `${a.id}~d`]) runner.stop(key, 'The database changed');
        res.json(full(req, await put({ ...a, ownDb: null, updatedAt: new Date() })));
    }));
    app.delete('/api/apps/:id', authenticateToken, route(async (req, res) => { const a = await own(req, res); if (a) { await remove(a); res.json({ success: true }); } }));
    app.post('/api/apps/:id/unpublish', authenticateToken, route(async (req, res) => { const a = await own(req, res); if (a) { runner.stop(a.id); res.json(full(req, await put({ ...a, live: null }))); } }));
    app.get('/api/apps/:id/log', authenticateToken, route(async (req, res) => {
        const a = await own(req, res);
        if (!a) return;
        const { status, error, log } = runner.state(req.query.of === 'live' ? a.id : `${a.id}~d`);
        const after = Number(req.query.after) || 0;
        res.json({ status, error, lines: log.filter((l) => l.n > after) });
    }));
    app.get('/api/apps/:id/data', authenticateToken, route(async (req, res) => {
        const a = await own(req, res);
        if (!a) return;
        const db = await dataOf(a);
        const names = (await ownDb.listsOf(db)).sort();
        const lists = await Promise.all(names.slice(0, 50).map(async (name) => ({ name, count: await db.collection(name).estimatedDocumentCount() })));
        const shown = names.includes(req.query.collection) ? req.query.collection : names[0];
        res.json({ lists, shown: shown || null, documents: shown ? await db.collection(shown).find().sort({ $natural: -1 }).limit(50).toArray() : [] });
    }));
    app.delete('/api/apps/:id/data/:collection', authenticateToken, route(async (req, res) => {
        const a = await own(req, res);
        if (!a) return;
        await (await dataOf(a)).collection(req.params.collection).deleteMany({});
        res.json({ success: true });
    }));

    // The waiting page asks this while the visitor plays
    app.get('/api/app-state/:address', route(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        const found = await find(`/app/${req.params.address}/`);
        if (!found || found.missing) return res.status(404).json({ error: 'There is no app at this address' });
        if (hasServer(found.version)) wake(found).catch(() => {});
        const { status, error } = runner.state(found.key);
        return res.json({ name: found.app.name, status: hasServer(found.version) ? status : 'ready', error: error ? 'This app did not start. Its owner can see why in the App studio.' : null });
    }));

    return { removeOfUser: async (userId) => { for (const a of await apps.ofUser(userId)) await remove(a); } };
}

module.exports = { serve, upgrade, routes };
