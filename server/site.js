// The pages of CodeStream, built from client/ into client/dist, and the rules browsers get for them
const fs = require('fs');
const path = require('path');
const express = require('express');
const { SITE, PORTFOLIO_ORIGINS } = require('./config');

// Only these public pages may be shown in the portfolio's frame; login, profile and admin never
const FRAMEABLE = new Set(['/', '/editor', '/frontend-editor', '/features', '/features.html']);
const PAGES = ['/', '/editor', '/frontend-editor', '/studio', '/play', '/features', '/login', '/reset-password', '/reset-success', '/profile', '/contact', '/help', '/privacy', '/terms', '/admin'];
// Addresses of the old pages, some of them in emails and bookmarks
const OLD_PAGES = {
    landing: '/', code: '/editor', 'frontend-editor': '/frontend-editor', login: '/login', features: '/features', contact: '/contact',
    help: '/help', privacy: '/privacy', terms: '/terms', profile: '/profile', 'reset-password': '/reset-password', 'reset-success': '/reset-success', 'admin-tickets': '/admin'
};
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', glb: 'model/gltf-binary' };
const POLICY = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://unpkg.com",
    "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' blob: ws: wss: https://accounts.google.com https://esm.sh",
    "frame-src 'self' https://accounts.google.com",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "child-src 'self' blob:"
].join('; ');

function headers(req, res, next) {
    const frameable = FRAMEABLE.has(req.path);
    res.set({
        'X-CodeStream': '1', // tells wake-sw.js that this server is awake
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'Content-Security-Policy': `${POLICY}; frame-ancestors 'self'${frameable ? ` ${PORTFOLIO_ORIGINS}` : ''}`,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'geolocation=(), microphone=(), camera=()'
    });
    // X-Frame-Options cannot name other sites, so frame-ancestors covers these pages
    if (!frameable) res.set('X-Frame-Options', 'SAMEORIGIN');
    next();
}

const sendSite = (res, status = 200) => {
    res.set('Cache-Control', 'no-cache');
    res.status(status).sendFile(path.join(SITE, 'index.html'));
};

function files(app) {
    // Built files carry a fingerprint in their name, so browsers may keep them for good
    const assets = path.join(SITE, 'assets');
    app.use('/assets', (req, res, next) => {
        const type = TYPES[path.extname(req.path).slice(1)];
        // Smaller copies made during the build
        if (type && !req.path.includes('..') && /\bbr\b/.test(req.headers['accept-encoding'] || '') && fs.existsSync(path.join(assets, `${req.path}.br`))) {
            res.set({ 'Content-Type': type, 'Content-Encoding': 'br' });
            req.url = req.url.replace(req.path, `${req.path}.br`);
        }
        res.set('Vary', 'Accept-Encoding');
        next();
    }, express.static(assets, { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(SITE, { index: false }));
}

function pages(app) {
    app.get('/:page.html', (req, res, next) => {
        const at = req.originalUrl.indexOf('?');
        const query = at < 0 ? '' : req.originalUrl.slice(at);
        if (req.params.page === 'register') return res.redirect(301, `/login?mode=register${query.replace('?', '&')}`);
        const now = Object.hasOwn(OLD_PAGES, req.params.page) && OLD_PAGES[req.params.page];
        return now ? res.redirect(301, now + query) : next();
    });
    // The address of the App studio's preview. It is empty until the studio sends it a page, and it is
    // kept apart from CodeStream, so what runs there cannot reach the account of the visitor.
    app.get('/studio-frame', (req, res) => {
        res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads; frame-ancestors 'self'");
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.type('html').send(`<!doctype html><script>addEventListener('message',function(e){if(e.source!==parent||typeof e.data.page!=='string')return;document.open();document.write(e.data.page);document.close()},{once:true});parent.postMessage({type:'FRAME_READY'},'*')</script>`);
    });
    app.get(PAGES, (req, res) => sendSite(res));
    app.get('/register', (req, res) => res.redirect('/login?mode=register'));
    app.get('/health', (req, res) => res.json({ status: 'healthy', timestamp: new Date().toISOString(), service: 'code-editor', version: '1.0.0' }));
}

module.exports = { headers, sendSite, files, pages };
