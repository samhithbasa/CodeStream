// CodeStream's server. This file only puts the parts together; each of them is in server/.
require('dotenv').config();
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { connect, getDb } = require('./db');
const { closeProc } = require('./safeRun');
const { assist } = require('./assistant');
const apps = require('./apps');
const { PORT, TEMP } = require('./server/config');
const limits = require('./server/limits');
const site = require('./server/site');
const session = require('./server/session');
const terminal = require('./server/terminal');

fs.mkdirSync(TEMP, { recursive: true });
closeProc(TEMP);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(site.headers);
app.use(apps.serve((res) => site.sendSite(res))); // published apps, before anything reads or changes their requests
app.use(cors());
// Projects, apps and pictures for the assistant may be large, everything else is small
app.use(['/api/frontend', '/api/apps', '/api/ai', '/save-code'], express.json({ limit: '16mb' }));
app.use(express.json({ limit: '300kb' }));

site.files(app);
site.pages(app);
session.routes(app);
const appRoutes = apps.routes(app, session);
require('./server/google').routes(app);
require('./server/accounts').routes(app, { apps: appRoutes });
require('./server/support').routes(app);
require('./server/codes').routes(app, site);
require('./server/projects').routes(app);
app.post('/api/ai/generate', limits.ai, assist);
app.get('*', (req, res) => site.sendSite(res, 404)); // the page itself says that nothing is here

// Requests that could not even be read
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error('A request failed:', error);
    return res.status(status).json({ error: status === 413 ? 'This is too large to send.' : status === 500 ? 'Something went wrong. Please try again.' : 'The request could not be read.' });
});

async function start() {
    await connect();
    if (!getDb()) throw new Error('There is no database');
    await session.prepare();
    const server = app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
    server.on('upgrade', (request, socket, head) => {
        if (request.url.split('?')[0] === '/terminal') terminal.upgrade(request, socket, head);
        else if (!apps.upgrade(request, socket, head)) socket.destroy();
    });
}
start().catch((error) => {
    console.error('Failed to start server:', error.message);
    process.exit(1);
});

// One broken request must not take the server down for everybody
process.on('uncaughtException', (error) => console.error('[Uncaught Exception]', error));
process.on('unhandledRejection', (reason) => console.error('[Unhandled Rejection]', reason));
