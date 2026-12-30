// Web projects from the playground: saving them, their pictures and fonts, and showing them
const { randomUUID } = require('crypto');
const busboy = require('busboy');
const store = require('../store');
const { guarded, cleanName, originOf } = require('./helpers');
const { authenticateToken } = require('./session');
const { ownRecord } = require('./codes');

const pageBuilder = import('../shared/build-page.mjs'); // the same as in the playground's live preview
const FILES = 10; // per upload
const FILE_SIZE = 10 * 1024 * 1024;
const APART = 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';

function sendAsset(res, asset) {
    res.setHeader('Content-Type', asset.type);
    // An SVG opened by itself must not run scripts here
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(asset.data);
}
const sendProblem = (res, status, text) => res.status(status).type('text').send(text);

function upload(req, res) {
    const refused = [];
    const saving = [];
    let count = 0;
    let form;
    try {
        form = busboy({ headers: req.headers, limits: { fileSize: FILE_SIZE } });
    } catch {
        return res.status(400).json({ error: 'Nothing was uploaded.' });
    }
    const fail = (error) => {
        console.error('Upload error:', error);
        if (!res.headersSent) res.status(500).json({ error: 'Failed to store the files' });
    };
    form.on('file', (field, file, { filename, mimeType }) => {
        // Pictures and fonts only: anything else could be a page that runs on this address
        const type = store.assets.typeOf(filename || '');
        if (count >= FILES || !type) {
            refused.push(filename);
            return file.resume();
        }
        count += 1;
        const parts = [];
        file.on('data', (data) => parts.push(data));
        return file.on('end', () => {
            if (file.truncated) return refused.push(filename);
            const data = Buffer.concat(parts);
            const id = randomUUID();
            return saving.push(store.assets.put(id, { type, userId: String(req.user.userId), name: filename, data })
                .then(() => ({ id, filename, size: data.length, mimetype: mimeType, url: `/api/frontend/asset/${id}`, uploadedAt: new Date() })));
        });
    });
    form.on('close', () => Promise.all(saving).then((assets) => {
        if (res.headersSent) return;
        if (assets.length) res.json({ success: true, assets, refused });
        else res.status(400).json({ error: 'Nothing was uploaded. Use images or fonts of up to 10 MB each.' });
    }).catch(fail));
    form.on('error', fail);
    return req.pipe(form);
}

function routes(app) {
    app.post('/api/frontend/save', authenticateToken, guarded(async (req, res) => {
        const { files, assets, structure, id } = req.body;
        const before = id ? await store.projects.get(id) : null;
        const mine = before && before.userId === req.user.userId ? before : null;
        const project = await store.projects.put({
            id: mine ? mine.id : randomUUID(),
            name: cleanName(req.body.name) || 'Untitled Project',
            files: files || {},
            assets: assets || [],
            structure: structure || {},
            userId: req.user.userId,
            userEmail: req.user.email,
            createdAt: mine ? mine.createdAt : new Date(),
            updatedAt: new Date()
        });
        res.json({
            success: true,
            projectId: project.id,
            shareUrl: `${originOf(req)}/frontend/${project.id}/`, // the slash at the end keeps relative links inside this project
            message: 'Project saved successfully'
        });
    }, 'Failed to save project'));

    app.get('/api/frontend/projects', authenticateToken, guarded(async (req, res) => {
        const projects = await store.projects.ofUser(req.user.userId);
        res.json(projects.map((p) => ({
            id: p.id,
            name: p.name,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
            shareUrl: `${originOf(req)}/frontend/${p.id}/`,
            fileCount: Object.values(p.files || {}).reduce((n, group) => n + Object.keys(group || {}).length, 0),
            assetCount: (p.assets || []).length
        })));
    }, 'Failed to load projects'));

    // Anyone with the link may read a project, but not who made it
    app.get('/api/frontend/project/:id', guarded(async (req, res) => {
        const project = await store.projects.get(req.params.id);
        if (!project) return res.status(404).json({ error: 'Project not found' });
        const { userEmail, userId, deploymentHTML, ...open } = project;
        return res.json(open);
    }, 'Failed to load project'));

    app.put('/api/frontend/rename/:id', authenticateToken, guarded(async (req, res) => {
        const name = cleanName(req.body.name);
        if (!name) return res.status(400).json({ error: 'Name is required' });
        const project = await ownRecord('projects', req, res, 'Project');
        if (!project) return undefined;
        await store.projects.put({ ...project, name, updatedAt: new Date() });
        return res.json({ success: true, message: 'Project renamed successfully', name });
    }, 'Failed to rename project'));

    app.delete('/api/frontend/project/:id', authenticateToken, guarded(async (req, res) => {
        const project = await ownRecord('projects', req, res, 'Project');
        if (!project) return;
        await store.projects.remove(project.id);
        res.json({ success: true, message: 'Project deleted successfully' });
    }, 'Failed to delete project'));

    app.post('/api/frontend/upload-assets', authenticateToken, upload);

    app.get('/api/frontend/asset/:assetId', async (req, res) => {
        try {
            const asset = await store.assets.get(req.params.assetId);
            return asset ? sendAsset(res, asset) : sendProblem(res, 404, 'Asset not found');
        } catch (error) {
            console.error('Error serving asset:', error);
            return sendProblem(res, 500, 'Error loading asset');
        }
    });

    app.delete('/api/frontend/asset/:assetId', authenticateToken, guarded(async (req, res) => {
        const asset = await store.assets.get(req.params.assetId);
        if (!asset) return res.status(404).json({ error: 'Asset not found' });
        if (asset.userId !== String(req.user.userId)) return res.status(403).json({ error: 'This file belongs to someone else' });
        await store.assets.remove(req.params.assetId);
        return res.json({ success: true, message: 'Asset deleted' });
    }, 'Failed to delete asset'));

    // A saved web project, page by page, with its styles, scripts, pictures and fonts
    app.get('/frontend/:id/:fileName(*)?', async (req, res) => {
        try {
            const project = await store.projects.get(req.params.id);
            if (!project) return sendProblem(res, 404, 'Project not found');
            const { buildPage, findPage } = await pageBuilder;
            const wanted = req.params.fileName || '';
            const kind = wanted.endsWith('.js') ? 'js' : wanted.endsWith('.css') ? 'css' : 'html';
            const file = wanted ? project.files?.[kind]?.[wanted] : undefined;
            const page = findPage(project.files, wanted);

            if (kind !== 'html' && file !== undefined) return res.type(kind).send(file);
            if (!page) {
                const asset = (project.assets || []).find((a) => a.filename === wanted);
                const found = asset && await store.assets.get(asset.id);
                return found ? sendAsset(res, found) : sendProblem(res, 404, 'File not found in project');
            }
            // People's own pages run apart from CodeStream, so none of them can read a visitor's login
            res.setHeader('Content-Security-Policy', APART);
            return res.type('html').send(buildPage(project, page, { origin: originOf(req) }));
        } catch (error) {
            console.error('Error serving project:', error);
            return sendProblem(res, 500, 'Error loading project');
        }
    });
}

module.exports = { routes };
