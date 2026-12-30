// The terminal of the code editor: runs a program and passes on what it prints and what is typed
const WebSocket = require('ws');
const { LANGUAGES, reads } = require('./languages');
const { LIMITS, takePlace, stopTree, start, finish, folder, forget } = require('./runner');
const { addressOf } = require('./limits');

const wss = new WebSocket.Server({ noServer: true, maxPayload: 1024 * 1024 });
const red = (text) => `\x1b[31m${text}\x1b[0m`;
const green = (text) => `\x1b[32m${text}\x1b[0m`;
const yellow = (text) => `\x1b[33m${text}\x1b[0m`;

wss.on('connection', (ws, request) => {
    const visitor = addressOf(request);
    let now = null; // the program that is running: { child, end }

    const send = (type, data) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type, data }));
    const say = (text) => send('output', text);

    async function run(code, lang) {
        const language = Object.hasOwn(LANGUAGES, lang) && LANGUAGES[lang];
        if (!language) return (say('Unsupported language\r\n'), send('exit', 1));
        if (typeof code !== 'string' || code.length > LIMITS.code) return (say(red('This program is too long to run here.\r\n')), send('exit', 1));
        const place = takePlace(visitor);
        if (place.refusal) return (say(yellow(`${place.refusal}\r\n`)), send('exit', 1));

        let dir;
        let timer;
        const me = {
            child: null,
            over: false,
            /** Ends this program for good; `why` is told to the visitor */
            end(why, exit = 1) {
                if (me.over) return;
                me.over = true;
                clearTimeout(timer);
                stopTree(me.child);
                place.leave();
                if (dir) forget(dir);
                if (now !== me) return;
                now = null;
                say(why);
                send('exit', exit);
            }
        };
        now = me;
        try {
            dir = folder();
            const plan = language.prepare(dir, code);
            if (plan.compile) {
                const result = await finish(plan.compile, dir, LIMITS.compile, (child) => (me.child = child));
                if (me.over) return undefined;
                if (result.missing) return me.end(red(`${lang === 'Cpp' ? 'C++' : lang} is not installed on this server.\r\n`));
                if (result.late) return me.end(red('✗ Compiling took too long and was stopped.\r\n'));
                if (result.code !== 0) return me.end(`${red('✗ Compilation failed:')}\r\n${result.said.replaceAll(dir, '').replace(/^[\\/]/gm, '')}\r\n`, result.code);
                say(`${green('✓ Compilation successful!')}\r\n\r\n`);
            }
            runPrepared(me, plan, reads(code));
        } catch (error) {
            console.error('A program could not be started:', error.message);
            me.end(red('The program could not be started. Please try again.\r\n'));
        }
        return undefined;

        function runPrepared(it, plan, asks) {
            const child = start(plan.run, dir, { limited: true, memory: plan.memory });
            it.child = child;
            const limit = asks ? LIMITS.asking : LIMITS.alone;
            timer = setTimeout(() => it.end(yellow(`\r\n■ Stopped after ${limit / 1000} seconds. ${asks ? 'Programs can run for up to five minutes.' : 'Is there a loop that never ends?'}\r\n`)), limit);

            let printed = 0;
            const print = (data, paint = (text) => text) => {
                if (it.over) return;
                printed += data.length;
                if (printed > LIMITS.output) return it.end(yellow('\r\n■ Stopped, because the program printed too much. Is there a loop that never ends?\r\n'));
                say(paint(data));
                return undefined;
            };
            send('program_running'); // from now on the visitor can type
            child.stdout.setEncoding('utf8').on('data', (data) => print(data));
            child.stderr.setEncoding('utf8').on('data', (data) => print(data, red));
            child.stdin.on('error', () => {}); // it ended while something was being typed
            child.on('error', (error) => it.end(red(`The program could not be started: ${error.code || error.message}\r\n`)));
            child.on('close', (exit, signal) => {
                const worked = signal === 'SIGXCPU' || signal === 'SIGKILL' || exit === 137 || exit === 152;
                if (exit === 0) it.end(green('✓ Program completed successfully\r\n'), 0);
                else if (worked) it.end(yellow('\r\n■ Stopped, because the program worked for too long. Is there a loop that never ends?\r\n'));
                else it.end(yellow(`Program finished with exit code: ${exit ?? signal}\r\n`), exit ?? 1);
            });
        }
    }

    ws.on('message', (data) => {
        let message;
        try {
            message = JSON.parse(data);
        } catch {
            return;
        }
        if (message?.type === 'execute') {
            const before = now;
            now = null; // the old one ends without a word
            before?.end();
            run(message.code, message.lang);
        } else if (message?.type === 'input' && typeof message.data === 'string') {
            const stdin = now?.child?.stdin;
            if (stdin && !stdin.destroyed) stdin.write(message.data.endsWith('\n') ? message.data : `${message.data}\n`);
            else say(yellow('⚠ Input not sent, the program may have ended\r\n'));
        }
    });
    const leave = () => {
        const last = now;
        now = null;
        last?.end();
    };
    ws.on('close', leave);
    ws.on('error', leave);
});

/** Takes over a connection to /terminal */
const upgrade = (request, socket, head) => wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));

module.exports = { upgrade };
