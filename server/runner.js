// Runs the programs of visitors, a few at a time, and stops those that do not end
const fs = require('fs');
const { spawn } = require('child_process');
const { safeOptions, runFolder } = require('../safeRun');
const { TEMP } = require('./config');
const { win } = require('./languages');

const SECOND = 1000;
const LIMITS = {
    together: 4, // programs at the same time on the whole server, which has 512 MB
    each: 2, // of them for one visitor
    starts: 20, // per visitor and minute
    code: 200 * 1000, // letters
    output: 1000 * 1000, // letters a program may print
    compile: 60 * SECOND,
    alone: (Number(process.env.RUN_SECONDS) || 20) * SECOND, // for a program that does not ask for anything
    asking: 5 * 60 * SECOND, // for one that waits for the visitor
    processor: 10 // seconds of real work, on Linux
};

const running = new Map(); // visitor -> how many
const started = new Map(); // visitor -> times
const total = () => [...running.values()].reduce((a, b) => a + b, 0);

/** A place for one program, or the reason why there is none */
function takePlace(visitor) {
    const now = Date.now();
    for (const [who, times] of started) if (now - times.at(-1) > 60 * SECOND) started.delete(who);
    const recent = (started.get(visitor) || []).filter((t) => now - t < 60 * SECOND);
    if (recent.length >= LIMITS.starts) return { refusal: 'You started many programs in a short time. Please wait a minute.' };
    if ((running.get(visitor) || 0) >= LIMITS.each) return { refusal: 'You already have two programs running. Stop one of them first.' };
    if (total() >= LIMITS.together) return { refusal: 'Many programs are running right now. Please try again in a few seconds.' };
    started.set(visitor, [...recent, now]);
    running.set(visitor, (running.get(visitor) || 0) + 1);
    let given = false;
    return {
        leave() {
            if (given) return;
            given = true;
            const left = running.get(visitor) - 1;
            if (left > 0) running.set(visitor, left);
            else running.delete(visitor);
        }
    };
}

/** Ends a program and everything it has started */
function stopTree(child) {
    if (!child?.pid || child.exitCode !== null || child.signalCode) return;
    if (win) {
        spawn('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' }).on('error', () => child.kill());
        return;
    }
    try {
        process.kill(-child.pid, 'SIGKILL');
    } catch {
        child.kill('SIGKILL');
    }
}

/** Starts a command in `dir`. On Linux the system itself limits its work, its files and its memory. */
function start([command, args], dir, { limited = false, memory = false } = {}) {
    const options = { ...safeOptions(dir), stdio: ['pipe', 'pipe', 'pipe'], detached: !win, windowsHide: true };
    if (win || !limited) return spawn(command, args, options);
    const rules = `ulimit -t ${LIMITS.processor}; ulimit -f 20480; ${memory ? 'ulimit -v 262144; ' : ''}exec "$@"`;
    return spawn('sh', ['-c', rules, 'sh', command, ...args], options);
}

/** Runs a command to its end and gives back what it said */
function finish(command, dir, limit = LIMITS.compile, onChild) {
    return new Promise((resolve) => {
        const child = start(command, dir);
        onChild?.(child);
        let said = '';
        let late = false;
        const timer = setTimeout(() => ((late = true), stopTree(child)), limit);
        const hear = (data) => { if (said.length < 100000) said += data; };
        child.stdin.end();
        child.stdout.on('data', hear);
        child.stderr.on('data', hear);
        child.on('error', (error) => (clearTimeout(timer), resolve({ code: 1, said, missing: error.code === 'ENOENT' })));
        child.on('close', (code) => (clearTimeout(timer), resolve({ code: code ?? 1, said, late })));
    });
}

const folder = () => runFolder(TEMP);
// Windows keeps a program's file locked for a moment after it ends
const forget = (dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }, () => {});

module.exports = { LIMITS, takePlace, stopTree, start, finish, folder, forget };
