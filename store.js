// Saved programs, shared programs, web projects and their pictures, kept in MongoDB.
//
// They used to be files next to the server, which a free Render server loses at every restart.
// Files that are still there (for example the ones in this repository) stay readable: a record is
// looked up in the database first and in its old folder second. Nothing new is written to files.
const fs = require('fs');
const path = require('path');
const { getDb } = require('./db');

const SAFE_ID = /^[a-zA-Z0-9-]{8,64}$/;
const plain = (doc) => {
    if (!doc) return null;
    const { _id, ...rest } = doc;
    return rest;
};

function createStore(collectionName, folder) {
    const collection = () => {
        const db = getDb();
        if (!db) throw new Error('The database is not connected');
        return db.collection(collectionName);
    };
    const fileOf = (id) => path.join(folder, `${id}.json`);
    const readFile = (id) => {
        try {
            return JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
        } catch {
            return null;
        }
    };
    const readFolder = () => {
        try {
            return fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => readFile(f.slice(0, -5))).filter(Boolean);
        } catch {
            return [];
        }
    };

    return {
        async get(id) {
            if (!SAFE_ID.test(String(id))) return null;
            return plain(await collection().findOne({ _id: String(id) })) || readFile(id);
        },
        async put(record) {
            await collection().replaceOne({ _id: record.id }, record, { upsert: true });
            return record;
        },
        async remove(id) {
            if (!SAFE_ID.test(String(id))) return;
            await collection().deleteOne({ _id: String(id) });
            fs.rmSync(fileOf(id), { force: true });
        },
        /** Everything one person has saved, newest first */
        async ofUser(userId) {
            const mine = (await collection().find({ userId: String(userId) }).toArray()).map(plain);
            const known = new Set(mine.map((r) => r.id));
            const old = readFolder().filter((r) => r.userId === String(userId) && !known.has(r.id));
            const when = (r) => new Date(r.updatedAt || r.createdAt || 0);
            return [...mine, ...old].sort((a, b) => when(b) - when(a));
        },
        async removeOfUser(userId) {
            for (const record of await this.ofUser(userId)) await this.remove(record.id);
        }
    };
}

const at = (name) => path.join(__dirname, name);
const codes = createStore('savedPrograms', at('saved_codes'));
const shares = createStore('sharedPrograms', at('shared_codes'));
const projects = createStore('webProjects', at('frontend_projects'));
const apps = createStore('webApps', at('saved_apps')); // apps with a backend (apps/)

// Uploaded pictures and fonts, up to 10 MB each (one MongoDB record holds at most 16 MB)
const ASSET_FOLDER = at('frontend_assets');
const TYPES = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf'
};
const typeOf = (name) => TYPES[path.extname(name).toLowerCase()] || null;
// The database hands bytes back in a wrapper. A plain Buffer also has a `.buffer`, but that is the
// memory it shares with other data of the server and must never be sent.
const bytesOf = (data) => Buffer.isBuffer(data) ? data : Buffer.from(data.buffer.subarray(0, data.position ?? data.buffer.length));

const assetCollection = () => {
    const db = getDb();
    if (!db) throw new Error('The database is not connected');
    return db.collection('webAssets');
};
const oldAsset = (id) => {
    try {
        const name = fs.readdirSync(ASSET_FOLDER).find((f) => f.startsWith(id));
        return name ? path.join(ASSET_FOLDER, name) : null;
    } catch {
        return null;
    }
};
const assets = {
    typeOf,
    async get(id) {
        if (!SAFE_ID.test(String(id))) return null;
        const found = await assetCollection().findOne({ _id: String(id) });
        if (found) return { type: found.type, userId: found.userId, data: bytesOf(found.data) };
        const file = oldAsset(id);
        return file ? { type: typeOf(file) || 'application/octet-stream', data: fs.readFileSync(file) } : null;
    },
    put: (id, { type, userId, name, data }) => assetCollection().insertOne({ _id: id, type, userId, name, data, createdAt: new Date() }),
    remove: (id) => assetCollection().deleteOne({ _id: String(id) }),
    removeOfUser: (userId) => assetCollection().deleteMany({ userId: String(userId) })
};

module.exports = { codes, shares, projects, assets, apps };
