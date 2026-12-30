// Starts the backends of published apps when somebody needs them and lets them sleep afterwards
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const semver = require('semver');
const { safeOptions, runFolder } = require('../safeRun');

const AWAKE = Number(process.env.APPS_AWAKE) || 3; // so many backends fit into 512 MB beside CodeStream
const IDLE = (Number(process.env.APPS_IDLE_MINUTES) || 10) * 60 * 1000;
const START_LIMIT = 90 * 1000;
const RUNTIME = path.join(__dirname, '..', 'runtime');
const win = os.platform() === 'win32';
const BASE = path.join(os.tmpdir(), `codestream-apps-${process.pid}`);

const kindOf = (files) => {
    const names = Object.keys(files || {});
    if (names.includes('server/package.json') || names.some((n) => /^server\/.*\.(js|mjs|cjs)$/.test(n))) return 'node';
    return names.some((n) => /^server\/.*\.py$/.test(n)) ? 'python' : null;
};

/** The package.json dependencies that are not already here */
function missingNode(pkg) {
    return Object.entries(pkg.dependencies || {}).filter(([name, range]) => {
        try {
            const { version } = JSON.parse(fs.readFileSync(path.join(RUNTIME, 'node', 'node_modules', name, 'package.json'), 'utf8'));
            return !(range === 'latest' || range === '*' || range === '' || semver.satisfies(version, range));
        } catch {
            return true;
        }
    });
}
const pythonName = (line) => line.split(/[<>=!~;[\s]/)[0].toLowerCase().replace(/_/g, '-');
// Servers without pip get their own from scripts/prepare-runtime.js
const PIP = path.join(RUNTIME, 'python', 'own-pip', 'pip');
function missingPython(text) {
    const here = fs.readFileSync(path.join(RUNTIME, 'python', 'requirements.txt'), 'utf8').split('\n').map(pythonName);
    const ready = fs.existsSync(path.join(RUNTIME, 'python', 'lib'));
    return text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !l.startsWith('-') && !(ready && here.includes(pythonName(l)) && !/==/.test(l)));
}

const freePort = () => new Promise((resolve, reject) => {
    const s = net.createServer().on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const answers = (port) => new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    const end = (ok) => (s.destroy(), resolve(ok));
    s.setTimeout(1000, () => end(false)).on('connect', () => end(true)).on('error', () => end(false));
});
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function stopTree(child) {
    if (!child || child.exitCode !== null || child.signalCode) return;
    try {
        if (win) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' });
        else process.kill(-child.pid, 'SIGKILL');
    } catch {
        child.kill('SIGKILL');
    }
}

function createRunner({ openDb, closeDb }) {
    const all = new Map(); // key -> what is known about this backend
    let installing = Promise.resolve();
    // Folders of servers that no longer run. Whatever is still in use stays; it must not stop this one.
    for (const name of fs.readdirSync(os.tmpdir())) {
        const pid = Number(name.match(/^codestream-apps-(\d+)$/)?.[1]);
        if (!pid) continue;
        try {
            if (pid !== process.pid) process.kill(pid, 0);
            else throw Object.assign(new Error(), { code: 'ESRCH' });
        } catch (error) {
            if (error.code !== 'ESRCH') continue;
            if (pid === process.pid) try { fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true }); } catch { /* still in use */ }
            else fs.rm(path.join(os.tmpdir(), name), { recursive: true, force: true }, () => {});
        }
    }
    fs.mkdirSync(BASE, { recursive: true });
    // Node looks for packages in the folders above an app too
    try {
        fs.symlinkSync(path.join(RUNTIME, 'node', 'node_modules'), path.join(BASE, 'node_modules'), 'junction');
    } catch (error) {
        console.warn('Apps cannot use the prepared packages:', error.message);
    }

    const of = (key) => {
        if (!all.has(key)) all.set(key, { key, status: 'asleep', log: [], count: 0, open: 0, lastUsed: 0, failedAt: 0 });
        return all.get(key);
    };
    const say = (me, text, kind = 'out') => {
        for (const line of String(text).replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/)) {
            if (!line.trim()) continue;
            me.log.push({ n: (me.count += 1), at: Date.now(), kind, text: line.slice(0, 1000) });
        }
        if (me.log.length > 400) me.log.splice(0, me.log.length - 400);
    };
    const clean = (me) => {
        const { dir } = me;
        me.dir = null;
        if (dir) fs.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 400 }, () => {});
        closeDb(me.key);
    };
    function stop(key, why) {
        const me = all.get(key);
        if (!me || (me.status === 'asleep' && !me.child)) return;
        me.turn = (me.turn || 0) + 1;
        const { child } = me;
        me.child = null;
        me.starting = null;
        me.status = 'asleep';
        stopTree(child);
        clean(me);
        if (why) say(me, why, 'note');
    }

    function step(me, command, args, options, name) {
        return new Promise((resolve, reject) => {
            const child = spawn(command, args, { ...options, detached: !win, stdio: ['ignore', 'pipe', 'pipe'] });
            me.child = child;
            const late = setTimeout(() => stopTree(child), 240000);
            let last = '';
            const hear = (d) => { last = (last + d).slice(-1500); say(me, d); };
            child.stdout.on('data', hear);
            child.stderr.on('data', hear);
            child.on('error', (e) => (clearTimeout(late), reject(new Error(`${name} could not start: ${e.message}`))));
            child.on('close', (code) => (clearTimeout(late), code === 0 ? resolve() : reject(new Error(`${name} did not work. The log says why.`))));
        });
    }

    async function begin(me, { files, env: envOf, db }) {
        const turn = (me.turn = (me.turn || 0) + 1);
        const alive = () => { if (me.turn !== turn) throw new Error('Stopped'); };
        const kind = kindOf(files);
        if (!kind) throw new Error('This app has no backend');
        const busy = [...all.values()].filter((x) => x !== me && x.status !== 'asleep' && x.status !== 'failed');
        if (busy.length >= AWAKE) {
            const rest = busy.filter((x) => x.status === 'ready' && !x.open && Date.now() - x.lastUsed > 45000).sort((a, b) => a.lastUsed - b.lastUsed)[0];
            if (!rest) throw Object.assign(new Error('Too many apps are awake at the moment. This one starts as soon as another falls asleep.'), { crowded: true });
            stop(rest.key, 'Asleep, to make room for another app');
        }

        const dir = (me.dir = runFolder(BASE));
        for (const [name, text] of Object.entries(files)) {
            if (!name.startsWith('server/')) continue;
            const file = path.join(dir, name);
            if (!file.startsWith(dir + path.sep)) continue;
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text);
        }
        const home = path.join(dir, 'server');
        const base = safeOptions(home);
        if (base.uid !== undefined) spawnSync('chown', ['-R', `${base.uid}:${base.gid}`, dir]);
        const port = await freePort();
        const env = envOf(); // read only now, so its secrets are not kept in memory
        const uri = env.MONGODB_URI || await openDb(me.key, db);
        const libs = [path.join(home, '.packages'), path.join(RUNTIME, 'python', 'lib')].join(path.delimiter);
        const options = { ...base, env: { ...env, ...base.env, NODE_ENV: 'production', PYTHONPATH: libs, PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', MONGODB_URI: uri, PORT: String(port), HOST: '127.0.0.1' } };

        let command, args;
        const install = async (work) => {
            me.status = 'installing';
            const mine = installing.then(() => { alive(); return work(); });
            installing = mine.catch(() => {});
            await mine;
            me.child = null;
            alive();
        };
        if (kind === 'node') {
            let pkg = {};
            try {
                pkg = JSON.parse(files['server/package.json'] || '{}');
            } catch (e) {
                throw new Error(`server/package.json is not valid JSON: ${e.message}`);
            }
            const missing = missingNode(pkg);
            if (missing.length) {
                say(me, `Installing ${missing.map(([n]) => n).join(', ')}`, 'note');
                await install(() => step(me, win ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error', '--no-update-notifier', '--cache', path.join(dir, 'npm-cache')], { ...options, shell: win }, 'The installation'));
            }
            const script = pkg.scripts?.start?.match(/^node\s+([\w./-]+)$/)?.[1];
            const main = script || pkg.main || ['index.js', 'server.js', 'app.js', 'index.mjs'].find((f) => files[`server/${f}`] !== undefined);
            if (!main || files[`server/${main.replace(/^\.\//, '')}`] === undefined) throw new Error('No file to start. Name it server/index.js, or write "start": "node your-file.js" into server/package.json.');
            command = process.execPath;
            args = ['--max-old-space-size=110', main];
        } else {
            const missing = missingPython(files['server/requirements.txt'] || '');
            if (missing.length) {
                say(me, `Installing ${missing.join(', ')}`, 'note');
                await install(() => step(me, win ? 'python' : 'python3', [...(fs.existsSync(PIP) ? [PIP] : ['-m', 'pip']), 'install', '--quiet', '--no-cache-dir', '--disable-pip-version-check', '--target', path.join(home, '.packages'), ...missing], { ...options, env: { ...options.env, PIP_BREAK_SYSTEM_PACKAGES: '1' } }, 'The installation'));
            }
            const main = ['app.py', 'main.py', 'server.py'].find((f) => files[`server/${f}`] !== undefined);
            if (!main) throw new Error('No file to start. Name it server/app.py.');
            const text = files[`server/${main}`];
            const name = main.replace('.py', '');
            command = win ? 'python' : 'python3';
            if (/FastAPI\(/.test(text) && !/uvicorn\.run/.test(text)) args = ['-m', 'uvicorn', `${text.match(/(\w+)\s*=\s*FastAPI\(/)?.[1] || 'app'}`.replace(/^/, `${name}:`), '--port', String(port)];
            else if (/Flask\(/.test(text) && !/\.run\(/.test(text)) args = ['-m', 'flask', '--app', name, 'run', '--port', String(port)];
            else args = ['-u', main];
        }

        me.status = 'starting';
        say(me, 'Starting', 'note');
        const child = spawn(command, args, { ...options, detached: !win, stdio: ['ignore', 'pipe', 'pipe'] });
        me.child = child;
        me.port = port;
        child.stdout.on('data', (d) => say(me, d));
        // Python servers write everyday messages there too; those are not mistakes
        child.stderr.on('data', (d) => String(d).split(/(?<=\n)/).forEach((line) => {
            if (/^(WARNING: This is a development server|Press CTRL\+C)/.test(line.replace(/\x1b\[[\d;]*m/g, ''))) return;
            say(me, line, /^(\x1b\[[\d;]*m)*(INFO|\s\* |127\.0\.0\.1 - - )/.test(line) ? 'out' : 'bad');
        }));
        let over = null;
        child.on('error', (e) => (over = e.message));
        child.on('close', (code) => {
            over = code === 0 ? 'The program ended by itself. A backend has to keep listening on process.env.PORT.' : 'The program stopped with an error. The log says why.';
            if (me.turn !== turn || me.status !== 'ready') return;
            say(me, over, 'bad');
            Object.assign(me, { status: 'failed', error: over, failedAt: Date.now(), child: null });
            clean(me);
        });
        const until = Date.now() + START_LIMIT;
        while (!(await answers(port))) {
            alive();
            if (over) throw new Error(over);
            if (Date.now() > until) throw new Error(`Nothing answered on port ${port}. Let your server listen on process.env.PORT (Node) or os.environ["PORT"] (Python).`);
            await pause(120);
        }
        alive();
        Object.assign(me, { status: 'ready', lastUsed: Date.now(), error: null });
        say(me, 'Ready', 'note');
        return port;
    }

    setInterval(() => {
        for (const me of all.values()) if (me.status === 'ready' && !me.open && Date.now() - me.lastUsed > IDLE) stop(me.key, 'Asleep, because nobody used it. The next visit wakes it.');
    }, 20000).unref();
    process.on('exit', () => { for (const me of all.values()) stopTree(me.child); });
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));

    return {
        kindOf,
        stop,
        forget(key) { stop(key); all.delete(key); },
        state: (key) => { const { status, error, log } = of(key); return { status, error: status === 'failed' ? error : null, log }; },
        port: (key) => (all.get(key)?.status === 'ready' ? all.get(key).port : null),
        /** Counts a visitor in; the function it returns counts him out */
        use(key) {
            const me = of(key);
            me.open += 1;
            me.lastUsed = Date.now();
            let done = false;
            return () => { if (!done) { done = true; me.open -= 1; me.lastUsed = Date.now(); } };
        },
        /** The port of the running backend. Many can ask at the same time; it starts once. */
        wake(key, app) {
            const me = of(key);
            me.lastUsed = Date.now();
            if (me.status === 'ready') return Promise.resolve(me.port);
            if (me.starting) return me.starting;
            if (me.status === 'failed' && Date.now() - me.failedAt < 15000 && !app.fresh) return Promise.reject(new Error(me.error));
            me.status = 'preparing';
            me.error = null;
            const mine = begin(me, app).catch((error) => {
                if (me.starting === mine || !me.starting) {
                    if (error.message !== 'Stopped') {
                        stopTree(me.child);
                        clean(me);
                        Object.assign(me, { child: null, status: error.crowded ? 'asleep' : 'failed', error: error.message, failedAt: Date.now() });
                        say(me, error.message, 'bad');
                    }
                }
                throw error;
            }).finally(() => { if (me.starting === mine) me.starting = null; });
            me.starting = mine;
            return mine;
        }
    };
}
module.exports = { createRunner, kindOf };
