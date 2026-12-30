// The database of the published apps.
//
// An app uses the ordinary MongoDB packages (mongodb, mongoose, pymongo) with the address in
// MONGODB_URI. That address leads here, not to the real database. Every command is checked and sent on
// to the one database that belongs to the app, so an app can neither see the address and password of
// CodeStream's database nor reach the data of anyone else.
const net = require('net');
const crypto = require('crypto');
const { BSON } = require('mongodb');

const OP_REPLY = 1, OP_QUERY = 2004, OP_MSG = 2013;
const MAX_MESSAGE = 24 * 1024 * 1024;
const ROOM = 25 * 1024 * 1024; // what one app may store
const EXACT = { promoteValues: false, promoteLongs: false, promoteBuffers: false, bsonRegExp: true };

const READS = ['find', 'getMore', 'killCursors', 'aggregate', 'count', 'distinct', 'listCollections', 'listIndexes', 'collStats', 'dbStats', 'explain'];
const GROWS = ['insert', 'update', 'findAndModify', 'findandmodify', 'createIndexes', 'create'];
const SHRINKS = ['delete', 'drop', 'dropIndexes'];
const ALLOWED = new Set([...READS, ...GROWS, ...SHRINKS]);
// Session and transaction fields belong to the connection between the app and this gateway
const DROPPED = new Set(['$db', 'lsid', '$clusterTime', 'txnNumber', 'startTransaction', 'autocommit', 'apiVersion', 'apiStrict', 'apiDeprecationErrors', '$readPreference', 'readConcern', 'writeConcern']);
const FORBIDDEN = new Set(['$out', '$merge', '$currentOp', '$listSessions', '$listLocalSessions', '$listSampledQueries', '$queryStats', '$planCacheStats', '$changeStream', '$function', '$accumulator', '$where']);

const no = (errmsg, code = 13, codeName = 'Unauthorized') => ({ ok: 0, errmsg, code, codeName });

/** The name of a stage or operator that could leave the app's own database, if there is one */
function trouble(value, depth = 0) {
    if (!value || typeof value !== 'object' || value._bsontype || depth > 60) return null;
    if (Array.isArray(value)) {
        for (const v of value) { const t = trouble(v, depth + 1); if (t) return t; }
        return null;
    }
    for (const [k, v] of Object.entries(value)) {
        if (FORBIDDEN.has(k)) return k;
        // { from: { db, coll } } and { $unionWith: { db, … } } name another database
        if ((k === 'from' || k === '$unionWith' || k === '$lookup') && v && typeof v === 'object' && Object.hasOwn(v, 'db')) return `${k} from another database`;
        const t = trouble(v, depth + 1);
        if (t) return t;
    }
    return null;
}

function readMessage(buffer) {
    const requestId = buffer.readInt32LE(4);
    const op = buffer.readInt32LE(12);
    if (op === OP_QUERY) {
        const end = buffer.indexOf(0, 20);
        const at = end + 9;
        return { requestId, op, command: BSON.deserialize(buffer.subarray(at, at + buffer.readInt32LE(at)), EXACT) };
    }
    if (op !== OP_MSG) throw new Error(`Unknown message ${op}`);
    const flags = buffer.readUInt32LE(16);
    const stop = buffer.length - (flags & 1 ? 4 : 0);
    let at = 20;
    let command = null;
    const lists = {};
    while (at < stop) {
        const kind = buffer[at];
        const size = buffer.readInt32LE(at + 1);
        if (size < 5 || at + 1 + size > stop) throw new Error('Broken message');
        if (kind === 0) command = BSON.deserialize(buffer.subarray(at + 1, at + 1 + size), EXACT);
        else {
            const end = buffer.indexOf(0, at + 5);
            const list = (lists[buffer.toString('utf8', at + 5, end)] = []);
            for (let p = end + 1; p < at + 1 + size;) {
                const n = buffer.readInt32LE(p);
                if (n < 5) throw new Error('Broken message');
                list.push(BSON.deserialize(buffer.subarray(p, p + n), EXACT));
                p += n;
            }
        }
        at += 1 + size;
    }
    return { requestId, op, silent: Boolean(flags & 2), command: { ...command, ...lists } };
}

function writeMessage(to, doc) {
    const body = BSON.serialize(doc, { ignoreUndefined: true });
    const lead = to.op === OP_QUERY ? 20 : 5;
    const out = Buffer.alloc(16 + lead + body.length);
    out.writeInt32LE(out.length, 0);
    out.writeInt32LE(crypto.randomInt(1, 2 ** 31 - 1), 4);
    out.writeInt32LE(to.requestId, 8);
    out.writeInt32LE(to.op === OP_QUERY ? OP_REPLY : OP_MSG, 12);
    if (to.op === OP_QUERY) {
        out.writeInt32LE(8, 16);
        out.writeInt32LE(1, 32);
    }
    out.set(body, 16 + lead);
    return out;
}

/** `client()` gives the server's MongoClient. */
function createDbGateway(client) {
    const doors = new Map(); // user name -> { password, db, session, full, checked }
    let listening = null;
    let port = 0;

    async function run(door, command) {
        const name = Object.keys(command)[0];
        if (!ALLOWED.has(name)) return no(`The command "${name}" is not available to apps on CodeStream`, 59, 'CommandNotFound');
        const bad = trouble(command);
        if (bad) return no(`${bad} is not available to apps on CodeStream`);
        if (GROWS.includes(name)) {
            if (Date.now() - door.checked > 20000) {
                door.checked = Date.now();
                const s = await client().db(door.db).command({ dbStats: 1 });
                door.full = Number(s.dataSize) + Number(s.indexSize) > ROOM;
            }
            if (door.full) return no(`The database of this app is full (${ROOM / 1024 / 1024} MB). Delete something first.`, 8000, 'AtlasError');
        } else if (SHRINKS.includes(name)) door.checked = 0;
        const clean = Object.fromEntries(Object.entries(command).filter(([k]) => !DROPPED.has(k)));
        try {
            return await client().db(door.db).command(clean, { ...EXACT, session: door.session });
        } catch (error) {
            if (error.code === undefined) throw error;
            const { errmsg, message, code, codeName, keyPattern, keyValue } = { ...error.errorResponse, message: error.message, code: error.code, codeName: error.codeName };
            return { ok: 0, errmsg: errmsg || message, code, codeName, keyPattern, keyValue };
        }
    }

    function serve(socket) {
        let door = null;
        let waiting = Buffer.alloc(0);
        let line = Promise.resolve();
        socket.setNoDelay(true);
        socket.on('error', () => socket.destroy());

        const answer = async (command) => {
            const name = Object.keys(command)[0];
            const lower = name.toLowerCase();
            if (lower === 'hello' || lower === 'ismaster') {
                return { helloOk: true, ismaster: true, isWritablePrimary: true, maxBsonObjectSize: 16777216, maxMessageSizeBytes: MAX_MESSAGE, maxWriteBatchSize: 100000, localTime: new Date(), minWireVersion: 0, maxWireVersion: 21, readOnly: false, ok: 1 };
            }
            if (lower === 'ping' || lower === 'endsessions' || lower === 'logout') return { ok: 1 };
            if (lower === 'buildinfo') return { version: '7.0.0', versionArray: [7, 0, 0, 0], ok: 1 };
            if (lower === 'saslstart') {
                const [, user, password] = Buffer.from(command.payload.buffer ?? command.payload).toString('utf8').split('\0');
                const found = doors.get(user);
                const right = found && String(command.mechanism) === 'PLAIN' && password?.length === found.password.length && crypto.timingSafeEqual(Buffer.from(password), Buffer.from(found.password));
                if (!right) return no('Authentication failed. Use the address in MONGODB_URI as it is.', 18, 'AuthenticationFailed');
                door = found;
                return { conversationId: 1, done: true, payload: new BSON.Binary(Buffer.alloc(0)), ok: 1 };
            }
            if (!door || !doors.has(door.user)) return no('Please connect with the address in MONGODB_URI');
            return run(door, command);
        };

        socket.on('data', (chunk) => {
            waiting = waiting.length ? Buffer.concat([waiting, chunk]) : chunk;
            while (waiting.length >= 16) {
                const size = waiting.readInt32LE(0);
                if (size < 26 || size > MAX_MESSAGE + 16384) return socket.destroy();
                if (waiting.length < size) return undefined;
                const raw = waiting.subarray(0, size);
                waiting = waiting.subarray(size);
                line = line.then(async () => {
                    const message = readMessage(raw);
                    const reply = await answer(message.command).catch((error) => no(error.message || 'The database did not answer', 8000, 'InternalError'));
                    if (!message.silent && !socket.destroyed) socket.write(writeMessage(message, reply));
                }).catch(() => socket.destroy());
            }
            return undefined;
        });
    }

    return {
        async listen() {
            listening ??= new Promise((resolve, reject) => {
                const server = net.createServer(serve);
                server.on('error', reject);
                server.listen(0, '127.0.0.1', () => ((port = server.address().port), server.unref(), resolve()));
            });
            await listening;
        },
        /** Opens the way to one database and gives the address for it */
        async open(user, db) {
            await this.listen();
            this.close(user);
            const password = crypto.randomBytes(24).toString('hex');
            doors.set(user, { user, password, db, session: client().startSession({ causalConsistency: false }), full: false, checked: 0 });
            return `mongodb://${user}:${password}@127.0.0.1:${port}/${db}?authMechanism=PLAIN&directConnection=true`;
        },
        close(user) {
            const door = doors.get(user);
            doors.delete(user);
            door?.session.endSession().catch(() => {});
        }
    };
}

module.exports = { createDbGateway, trouble };
