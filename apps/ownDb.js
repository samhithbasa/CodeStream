// An app can keep its data in a MongoDB that belongs to its owner, for example a free one at Atlas
const net = require('net');
const { MongoClient } = require('mongodb');
const no = (text) => Object.assign(new Error(text), { say: true });
const OPTIONS = { serverSelectionTimeoutMS: 9000, connectTimeoutMS: 9000, maxPoolSize: 3, appName: 'CodeStream' };

const inside = (host) => {
    const name = host.replace(/^\[|\]$/g, '').toLowerCase();
    if (name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.internal') || name.endsWith('.local')) return true;
    if (net.isIPv4(name)) return /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(name);
    return net.isIPv6(name) && /^(::|f[cd]|fe80)/.test(name);
};

/** Checks an address before anything connects to it. Every app gets a database of its own there,
    unless the address already names one. */
function readAddress(text, id) {
    const uri = String(text || '').trim();
    const m = uri.match(/^(mongodb(?:\+srv)?:\/\/)(?:([^/?]*)@)?([^/?@]+)(?:\/([^/?]*))?(?:\?(.*))?$/);
    if (!m || uri.length > 1500) throw no(/^mongodb(\+srv)?:\/\//.test(uri) ? 'This address cannot be read. If the password has signs such as @ : / ? # %, write them encoded, for example %40 for @.' : 'The address has to start with mongodb+srv:// or mongodb://');
    const [, start, who = '', hosts, name, options = ''] = m;
    if (/[<>]/.test(who)) throw no('Put your real password in place of <password>, without the < and > signs.');
    if (who.includes('@')) throw no('The password has an @ sign. Write it as %40 in the address.');
    if (!who.includes(':')) throw no('The address needs a user name and a password.');
    if (process.env.APPS_ALLOW_LOCAL_DB !== '1' && hosts.split(',').some((h) => inside(h.replace(/:\d+$/, '')))) throw no('This address is only reachable on your own computer. The database has to be on the internet, for example at MongoDB Atlas.');
    if (/(^|&)(tls\w*file|ssl\w*(file|cert|key)\w*|proxy\w*|authmechanism\w*)=/i.test(options)) throw no('Certificates, proxies and special sign-in methods are not supported. Use a user name and a password.');
    const database = decodeURIComponent(name || '') || `codestream_${id}`;
    if (['admin', 'local', 'config'].includes(database)) throw no(`"${database}" belongs to MongoDB itself. Use another database name.`);
    // Without a name in the address, users are looked up in "admin"; that has to stay so
    const query = [options, !name && !/(^|&)authsource=/i.test(options) && start === 'mongodb://' ? 'authSource=admin' : ''].filter(Boolean).join('&');
    return { uri: `${start}${who}@${hosts}/${encodeURIComponent(database)}${query ? `?${query}` : ''}`, host: hosts.split(',')[0].replace(/:\d+$/, ''), database };
}

const explain = (error) => {
    const text = String(error.message);
    if (error.say) return error;
    if (error.code === 18 || error.code === 8000 || /auth/i.test(text)) return no('The user name or the password is not right. In Atlas you find both under Database Access; it is not your Atlas login.');
    if (error.code === 13 || /not allowed|not authorized/i.test(text)) return no('This database user may not write. In Atlas, give it the role "Read and write to any database".');
    if (/ENOTFOUND|ENODATA|querySrv/i.test(text)) return no('There is no database server at this address. Copy it again from Atlas (Connect, then Drivers).');
    return no('The database did not answer. In Atlas, open Network Access and add 0.0.0.0/0, because this server has no fixed address. A paused cluster has to be resumed first.');
};

/** Connects, writes and removes one entry; an error says what the owner has to change */
async function tryOut(uri) {
    let client;
    try {
        client = await new MongoClient(uri, OPTIONS).connect();
        const probe = client.db().collection('_codestream_check');
        const { insertedId } = await probe.insertOne({ at: new Date() });
        await probe.deleteOne({ _id: insertedId });
        await probe.drop().catch(() => {}); // some users may not drop; an empty list does no harm
    } catch (error) {
        throw explain(error);
    } finally {
        await client?.close().catch(() => {});
    }
}

// The Database tab asks every few seconds, so its connections stay open for a while
const open = new Map();
async function reach(uri) {
    let kept = open.get(uri);
    if (!kept) {
        kept = { client: new MongoClient(uri, OPTIONS) };
        open.set(uri, kept);
    }
    clearTimeout(kept.timer);
    kept.timer = setTimeout(() => leave(uri), 120000);
    kept.timer.unref();
    try {
        await kept.client.connect();
        return kept.client.db();
    } catch (error) {
        leave(uri);
        throw explain(error);
    }
}
function leave(uri) {
    const kept = open.get(uri);
    open.delete(uri);
    if (kept) (clearTimeout(kept.timer), kept.client.close().catch(() => {}));
}

const listsOf = async (db) => (await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.') && n !== '_codestream_check');

/** Copies everything from one database into another one that has none of it yet. Returns how many
    entries were copied, or null if the target already holds data. */
async function copy(from, to) {
    const names = await listsOf(from);
    for (const name of await listsOf(to)) if (await to.collection(name).findOne()) return null;
    let copied = 0;
    for (const name of names) {
        let part = [];
        const flush = async () => {
            if (part.length) copied += (await to.collection(name).insertMany(part)).insertedCount;
            part = [];
        };
        for await (const d of from.collection(name).find()) if (part.push(d) >= 200) await flush();
        await flush();
        for (const { key, name: index, unique, sparse, expireAfterSeconds, partialFilterExpression } of await from.collection(name).listIndexes().toArray()) {
            if (index !== '_id_') await to.collection(name).createIndex(key, Object.fromEntries(Object.entries({ name: index, unique, sparse, expireAfterSeconds, partialFilterExpression }).filter(([, v]) => v !== undefined)));
        }
        if ((await to.collection(name).countDocuments()) < (await from.collection(name).countDocuments())) throw new Error(`${name} was not copied completely`);
    }
    return copied;
}
module.exports = { readAddress, tryOut, reach, leave, listsOf, copy, explain };
