// Programs that visitors run must not see this server's settings (database address, keys, passwords).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const linux = os.platform() === 'linux';
const root = linux && process.getuid() === 0;

/** The only settings a visitor's program receives */
function safeEnv(home) {
    const keep = ['PATH', 'Path', 'LANG', 'LC_ALL', 'TZ', 'JAVA_HOME', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'];
    const env = {};
    for (const name of keep) if (process.env[name] !== undefined) env[name] = process.env[name];
    return { ...env, HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home };
}

/** Options for spawn and exec. When the server is root, programs run as "nobody". */
const safeOptions = (cwd) => ({ cwd, env: safeEnv(cwd), ...(root ? { uid: 65534, gid: 65534 } : {}) });

/** An own folder for one run, so two people can never overwrite each other's files */
function runFolder(base) {
    const dir = fs.mkdtempSync(path.join(base, 'run-'));
    if (root) fs.chownSync(dir, 65534, 65534);
    return dir;
}

/** On Linux a program could still read the settings of another process of the same user in /proc.
    PR_SET_DUMPABLE = 0 closes that. Node cannot ask for it, so a three-line library does it while
    it is loaded. Afterwards it is tried out, and the log says whether anything is still open. */
function closeProc(base) {
    if (!linux) return true;
    if (root) fs.chmodSync(base, 0o1777);
    else {
        const dir = fs.mkdtempSync(path.join(base, 'guard-'));
        const lib = path.join(dir, 'guard.node');
        fs.writeFileSync(path.join(dir, 'guard.c'), '#include <sys/prctl.h>\n__attribute__((constructor)) static void hide(void) { prctl(PR_SET_DUMPABLE, 0, 0, 0, 0); }\n');
        spawnSync('gcc', ['-shared', '-fPIC', '-o', lib, path.join(dir, 'guard.c')], { env: safeEnv(dir) });
        try {
            process.dlopen({ exports: {} }, lib);
        } catch {
            /* It is not a Node module, so Node complains, but it has done its work by then */
        }
        fs.rmSync(dir, { recursive: true, force: true });
    }
    const test = 'for f in /proc/[0-9]*/environ; do if tr "\\0" "\\n" < "$f" 2>/dev/null | grep -qE "^(JWT_SECRET|MONGODB_URI)="; then echo open; fi; done';
    const seen = spawnSync('sh', ['-c', test], { ...safeOptions(base), encoding: 'utf8' });
    const closed = seen.status !== null && !String(seen.stdout).includes('open');
    console.log(closed ? 'Visitors\' programs cannot read the server settings' : 'WARNING: visitors\' programs could read the server settings');
    return closed;
}

module.exports = { safeOptions, runFolder, closeProc };
