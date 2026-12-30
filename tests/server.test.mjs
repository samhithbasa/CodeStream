// npm test : starts the server with a pretend database and uses it like a visitor would.
// No real database, email or AI is reached.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const PORT = 3177;
const HOME = `http://localhost:${PORT}`;
const real = process.env.TEST_MONGODB_URI; // a throwaway database; everything in it is overwritten
let server;
let log = '';

before(async () => {
    const env = {
        PORT, JWT_SECRET: 'only-for-tests', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'adminpass', RUN_SECONDS: 4,
        MONGODB_URI: real || 'mongodb://127.0.0.1:1', PYTHON_EMAIL_SERVICE_URL: 'http://127.0.0.1:9',
        GROQ_API_KEY: '', GROQ_API_KEYS: '', GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', NODE_ENV: 'test', RENDER: ''
    };
    server = spawn(process.execPath, [...(real ? [] : ['-r', './tests/pretend-db.cjs']), 'Api.js'], {
        cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), env: { ...process.env, ...env }
    });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (log += d));
    for (let i = 0; i < 100; i += 1) {
        if (await fetch(`${HOME}/health`).then((r) => r.ok, () => false)) return;
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`The server did not start:\n${log}`);
});
after(() => server.kill());

async function ask(address, { method = 'GET', body, key, headers } = {}) {
    const form = body instanceof FormData;
    const answer = await fetch(HOME + address, {
        method, redirect: 'manual', body: body && !form ? JSON.stringify(body) : body,
        headers: { ...(body && !form ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers }
    });
    const text = await answer.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* a page or a file */ }
    return { status: answer.status, text, data, headers: answer.headers };
}
const post = (address, body, key) => ask(address, { method: 'POST', body, key });
const last = async (pattern) => {
    await new Promise((r) => setTimeout(r, 400));
    return [...log.matchAll(pattern)].pop()?.[1];
};
const login = async (email, password) => (await post('/login', { email, password })).data?.token;
async function join(email, password = 'password1') {
    assert.equal((await post('/send-otp', { email })).status, 200);
    const otp = await last(/OTP Code: (\d+)/g);
    assert.equal((await post('/verify-otp', { email, otp, loginPassword: password })).status, 200);
    return login(email, password);
}
const mail = (name) => `${name}-${process.pid}@example.com`;

let ann;
let bob;
test('registering', async () => {
    const email = mail('ann');
    await post('/send-otp', { email });
    const otp = await last(/OTP Code: (\d+)/g);
    assert.equal((await post('/verify-otp', { email, otp: '000000', loginPassword: 'password1' })).status, 400, 'a wrong code');
    assert.equal((await post('/verify-otp', { email, otp: { $ne: 1 }, loginPassword: 'password1' })).status, 400, 'an object instead of a code');
    assert.equal((await post('/verify-otp', { email, otp, loginPassword: 'short' })).status, 400, 'a short password');
    assert.equal((await post('/verify-otp', { email, otp, loginPassword: 'password1' })).status, 200);
    assert.equal((await post('/login', { email, password: 'wrong' })).status, 401);
    assert.equal((await post('/login', { email: { $ne: 1 }, password: 'x' })).status, 400);
    ann = await login(email, 'password1');
    bob = await join(mail('bob'));
    assert.ok(ann && bob);
});

test('a code stops working after five wrong tries', async () => {
    const email = mail('guess');
    await post('/send-otp', { email });
    const otp = await last(/OTP Code: (\d+)/g);
    const wrong = otp === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i += 1) await post('/verify-otp', { email, otp: wrong, loginPassword: 'password1' });
    assert.equal((await post('/verify-otp', { email, otp, loginPassword: 'password1' })).status, 400);
});

test('signing out ends the key at once, but only that one', async () => {
    const first = await login(mail('bob'), 'password1');
    await new Promise((r) => setTimeout(r, 1100)); // keys made in the same second are the same
    const second = await login(mail('bob'), 'password1');
    assert.equal((await ask('/verify-token', { key: first })).status, 200);
    assert.equal((await post('/logout', {}, first)).status, 200);
    assert.equal((await ask('/verify-token', { key: first })).status, 403);
    assert.equal((await ask('/saved-codes', { key: first })).status, 403);
    assert.equal((await ask('/verify-token', { key: second })).status, 200);
    bob = second;
});

test('a new password', async () => {
    const email = mail('carl');
    const old = await join(email);
    const unknown = await post('/forgot-password', { email: mail('nobody') });
    const known = await post('/forgot-password', { email });
    assert.deepEqual([known.status, known.text], [unknown.status, unknown.text], 'the answer must not tell who has an account');
    const link = new URL(await last(/Reset Link: (\S+)/g));
    const key = link.searchParams.get('token');
    assert.equal(link.searchParams.get('email'), email);
    assert.equal((await ask('/verify-token', { key })).status, 403, 'the link must not be a login key');
    assert.equal((await post('/reset-password', { email, token: { $ne: 1 }, newPassword: 'password2' })).status, 400);
    assert.equal((await post('/reset-password', { email: mail('ann'), token: key, newPassword: 'password2' })).status, 400, 'for somebody else');
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal((await post('/reset-password', { email, token: key, newPassword: 'password2' })).status, 200);
    assert.equal((await post('/reset-password', { email, token: key, newPassword: 'password3' })).status, 400, 'a second time');
    assert.equal((await ask('/verify-token', { key: old })).status, 403, 'the old key is over');
    assert.ok(await login(email, 'password2'));
});

test('saving and sharing programs', async () => {
    const { id } = (await post('/save-code', { code: 'print(1)', lang: 'Python', name: 'one' }, ann)).data;
    assert.equal((await post('/save-code', { code: 'print(2)', lang: 'Python', name: 'one', id }, ann)).data.id, id);
    assert.notEqual((await post('/save-code', { code: 'x', lang: 'Python', name: 'steal', id }, bob)).data.id, id);
    const list = (await ask('/saved-codes', { key: ann })).data;
    assert.equal(list.length, 1);
    assert.ok(!('code' in list[0]));
    assert.equal((await ask(`/get-code/${id}`, { key: ann })).data.code, 'print(2)');
    assert.equal((await ask(`/get-code/${id}`, { key: bob })).status, 403);
    assert.equal((await ask(`/get-code/${id}`)).status, 401);
    assert.equal((await ask('/get-code/..%2F..%2Fpackage', { key: ann })).status, 404);
    assert.equal((await ask(`/rename-code/${id}`, { method: 'PUT', body: { name: 'two' }, key: ann })).data.name, 'two');
    assert.equal((await post(`/share-code/${id}`, {}, bob)).status, 403);
    const { shareId } = (await post(`/share-code/${id}`, {}, ann)).data;
    const shared = await ask(`/shared-data/${shareId}`);
    assert.equal(shared.data.code, 'print(2)');
    assert.ok(!shared.text.includes('example.com'));
    assert.equal((await ask('/shared-data/aaaaaaaa-1')).status, 404);
    assert.equal((await ask(`/delete-code/${id}`, { method: 'DELETE', key: bob })).status, 403);
    assert.equal((await ask(`/delete-code/${id}`, { method: 'DELETE', key: ann })).status, 200);
});

test('web projects and their files', async () => {
    const form = new FormData();
    form.append('assets', new Blob([Buffer.from('iVBORw0KGgo=', 'base64')]), 'dot.png');
    form.append('assets', new Blob(['<script>1</script>']), 'evil.html');
    const upload = (await post('/api/frontend/upload-assets', form, ann)).data;
    assert.equal(upload.assets.length, 1);
    assert.deepEqual(upload.refused, ['evil.html']);
    const [asset] = upload.assets;
    assert.equal((await (await fetch(HOME + asset.url)).arrayBuffer()).byteLength, 8);
    assert.equal((await ask(asset.url, { method: 'DELETE', key: bob })).status, 403);

    const files = { html: { 'index.html': '<h1>Hi</h1><img src="dot.png">', 'two.html': '<p>Two</p>' }, css: { 'style.css': 'h1{color:red}' }, js: { 'script.js': 'function hi(){}' } };
    const { projectId, shareUrl } = (await post('/api/frontend/save', { name: 'site </title>', files, assets: [asset] }, ann)).data;
    assert.equal(shareUrl, `${HOME}/frontend/${projectId}/`);
    const page = await ask(`/frontend/${projectId}/`);
    assert.match(page.text, /<h1>Hi<\/h1>/);
    assert.match(page.headers.get('content-security-policy'), /sandbox/);
    assert.match((await ask(`/frontend/${projectId}/two.html`)).text, /<p>Two<\/p>/);
    assert.equal((await ask(`/frontend/${projectId}/style.css`)).text, 'h1{color:red}');
    assert.equal((await ask(`/frontend/${projectId}/dot.png`)).headers.get('content-type'), 'image/png');
    assert.equal((await ask(`/frontend/${projectId}/none.html`)).status, 404);
    assert.ok(!(await ask(`/api/frontend/project/${projectId}`)).text.includes('example.com'));
    assert.equal((await ask('/api/frontend/projects')).status, 401);
    assert.equal((await ask('/api/frontend/projects', { key: ann })).data[0].fileCount, 4);
    assert.equal((await ask('/api/user-stats', { key: ann })).data.stats.projectCount, 1);
    assert.equal((await ask(`/api/frontend/project/${projectId}`, { method: 'DELETE', key: bob })).status, 403);
    assert.equal((await ask(`/api/frontend/project/${projectId}`, { method: 'DELETE', key: ann })).status, 200);
});

test('tickets, only for the admin', async () => {
    const letter = { name: 'Bo', email: 'bo@example.com', subject: 'support', message: '<b>hello</b> there' };
    assert.equal((await post('/api/contact', { ...letter, message: 'x'.repeat(5001) })).status, 400);
    const { ticketId } = (await post('/api/contact', letter)).data;
    assert.ok(ticketId);
    assert.equal((await post('/admin-login', { username: 'admin', password: 'wrong' })).status, 401);
    const admin = (await post('/admin-login', { username: 'admin', password: 'adminpass' })).data.token;
    assert.equal((await ask('/api/admin/tickets', { key: ann })).status, 403);
    assert.equal((await ask('/saved-codes', { key: admin })).status, 403, 'the admin key belongs to no account');
    const ticket = (await ask('/api/admin/tickets', { key: admin })).data.find((t) => t.ticketId === ticketId);
    const at = `/api/admin/tickets/${ticket._id}`;
    assert.equal((await ask(at, { method: 'PUT', body: { status: 'resolved', resolutionNotes: 'done' }, key: admin })).status, 200);
    assert.equal((await ask('/api/admin/tickets', { key: admin })).data.find((t) => t.ticketId === ticketId).resolutionNotes, 'done');
    assert.equal((await ask(at, { method: 'DELETE', key: admin })).status, 200);
    assert.equal((await ask(at, { method: 'DELETE', key: admin })).status, 404);
});

test('Google sign-in', async () => {
    const away = await ask('/auth/google?redirect=//evil.example');
    assert.match(away.headers.get('location'), /^https:\/\/accounts\.google\.com\//);
    assert.match(decodeURIComponent(away.headers.get('set-cookie')), /"\/login"/, 'only back to this site');
    assert.equal((await ask('/auth/google/callback?code=x&state=y')).headers.get('location'), '/login', 'an answer nobody asked for');
});

test('pages, old addresses and wrong requests', async () => {
    for (const [from, to] of [['/login.html?redirect=%2Feditor', '/login?redirect=%2Feditor'], ['/register.html?x=1', '/login?mode=register&x=1'], ['/landing.html', '/'], ['/code.html', '/editor']]) {
        const answer = await ask(from);
        assert.deepEqual([answer.status, answer.headers.get('location')], [301, to]);
    }
    assert.equal((await ask('/studio-frame')).status, 200);
    const broken = { status: (await fetch(`${HOME}/login`, { method: 'POST', body: '{', headers: { 'Content-Type': 'application/json' } })).status };
    assert.equal(broken.status, 400);
    assert.equal((await post('/login', { email: 'x'.repeat(400000), password: 'x' })).status, 413);
    assert.equal((await post('/api/ai/generate', { prompt: 'hi' })).status, 503, 'without a key the assistant says so');
});

/** Runs a program in the terminal; `answer` is typed when it asks. Gives back all it printed. */
function run(lang, code, answer) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${PORT}/terminal`);
        const late = setTimeout(() => reject(new Error(`No end. So far: ${said}`)), 60000);
        let said = '';
        let typed = false;
        ws.onopen = () => ws.send(JSON.stringify({ type: 'execute', lang, code }));
        ws.onerror = () => reject(new Error('The terminal cannot be reached'));
        ws.onmessage = ({ data }) => {
            const m = JSON.parse(data);
            if (m.type === 'output') said += m.data;
            if (answer && !typed && /[?:] ?$/.test(said)) {
                typed = true;
                ws.send(JSON.stringify({ type: 'input', data: answer }));
            }
            if (m.type !== 'exit') return;
            clearTimeout(late);
            ws.close();
            resolve({ said, exit: m.data });
        };
    });
}
test('running programs', async (t) => {
    await t.test('Python asks and answers', async () => assert.match((await run('Python', 'n = input("Name? ")\nprint("Hi", n)', 'Bo')).said, /Hi Bo/));
    await t.test('C shows a question at once', async () => assert.match((await run('C', '#include <stdio.h>\nint main(){int a;printf("Number: ");scanf("%d",&a);printf("%d\\n",a*2);return 0;}', '21')).said, /42/));
    await t.test('C++', async () => assert.match((await run('Cpp', '#include <iostream>\nint main(){std::cout<<"cpp ok"<<std::endl;}')).said, /cpp ok/));
    await t.test('Java', async () => assert.match((await run('Java', 'import java.util.*;\npublic class Hello{public static void main(String[] a){Scanner s=new Scanner(System.in);System.out.print("Name? ");System.out.println("java ok "+s.nextLine()+List.of(1,2));}}', 'Bo')).said, /java ok Bo\[1, 2\]/));
    await t.test('Java without a class', async () => assert.match((await run('Java', 'System.out.println("short " + (1+1));')).said, /short 2/));
    await t.test('a mistake names its own line', async () => {
        const { said, exit } = await run('C', 'int main(){\n  int a = ;\n}');
        assert.match(said, /main\.c:2:/);
        assert.notEqual(exit, 0);
    });
    await t.test('settings of the server are out of reach', async () => assert.match((await run('Python', 'import os\nprint(os.environ.get("JWT_SECRET"))')).said, /None/));
});
test('endless loops are stopped', async (t) => {
    await t.test('one that prints', async () => assert.match((await run('Python', 'while True: print("x" * 500)')).said, /printed too much/));
    await t.test('one that is silent', async () => assert.match((await run('C', 'int main(){for(;;);}')).said, /Stopped/));
    await t.test('one in Java', async () => assert.match((await run('Java', 'public class A{public static void main(String[] a){while(true){}}}')).said, /Stopped/));
    await t.test('one that asks first', { skip: os.platform() !== 'linux' && 'only Linux measures the work of a program' }, async () => assert.match((await run('Python', 'input("Go? ")\nwhile True: pass', 'y')).said, /Stopped/));
    await t.test('a third program at the same time has to wait', async () => {
        const slow = () => run('Python', 'import time\ntime.sleep(3)\nprint("slept")');
        const [a, b] = [slow(), slow()];
        await new Promise((r) => setTimeout(r, 700));
        assert.match((await run('Python', 'print(1)')).said, /already have two/);
        assert.match((await a).said + (await b).said, /slept[\s\S]*slept/);
    });
});
test('checking code while typing', async () => {
    assert.equal((await post('/lint', { code: 'print(', lang: 'Python' })).data.errors.length, 1);
    assert.deepEqual((await post('/lint', { code: 'print(1)', lang: 'Python' })).data.errors, []);
    assert.equal((await post('/lint', { code: 'int main(){\nint a = ;}', lang: 'C' })).data.errors[0].line, 1);
    assert.equal((await post('/lint', { code: 'public class A{\nint a = ;}', lang: 'Java' })).data.errors[0].line, 1);
    assert.equal((await post('/lint', { code: 'x', lang: 'constructor' })).status, 400);
});

test('deleting an account takes everything with it', async () => {
    const key = await join(mail('dora'));
    const { id } = (await post('/save-code', { code: 'x', lang: 'Python', name: 'x' }, key)).data;
    const { shareId } = (await post(`/share-code/${id}`, {}, key)).data;
    assert.equal((await ask('/api/delete-account', { method: 'DELETE', body: { password: 'bad' }, key })).status, 401);
    assert.equal((await ask('/api/delete-account', { method: 'DELETE', body: { password: 'password1' }, key })).status, 200);
    assert.equal((await ask(`/shared-data/${shareId}`)).status, 404);
    assert.equal((await ask('/verify-token', { key })).status, 403);
});

// Last, because afterwards this address has to wait
test('limits', async (t) => {
    const until429 = async (most, go) => {
        for (let i = 1; i <= most; i += 1) {
            const answer = await go();
            if (answer.status === 429) {
                assert.ok(answer.data.error, 'says why');
                return i;
            }
        }
        return assert.fail(`no limit after ${most} requests`);
    };
    await t.test('codes for one email', () => until429(4, () => post('/send-otp', { email: mail('flood') })));
    await t.test('password resets', () => until429(4, () => post('/forgot-password', { email: mail('flood') })));
    await t.test('messages', () => until429(5, () => post('/api/contact', { name: 'a', email: 'a@example.com', subject: 's', message: 'm' })));
    await t.test('the assistant', () => until429(9, () => post('/api/ai/generate', { prompt: 'hi' })));
    await t.test('passwords', () => until429(11, () => post('/login', { email: mail('ann'), password: 'wrong' })));
    await t.test('registering', () => until429(16, () => post('/verify-otp', { email: mail('x'), otp: '1', loginPassword: 'password1' })));
    await t.test('checking code', () => until429(41, () => post('/lint', { code: 'x', lang: 'none' })));
});
