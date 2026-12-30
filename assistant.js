// The AI assistant: which models are asked, and what they are told about each editor.
// Keep the rules below true: they are what makes the answers run here.
const Groq = require('groq-sdk');
const nodePackages = Object.keys(require('./runtime/node/package.json').dependencies).join(', ');

// Asked in this order. Groq retires models from time to time (console.groq.com/docs/deprecations);
// AI_TEXT_MODELS and AI_IMAGE_MODELS (names with commas) replace these without a new version.
const list = (text, own) => (text ? text.split(',').map((m) => m.trim()).filter(Boolean) : own);
const TEXT = list(process.env.AI_TEXT_MODELS, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']);
const IMAGE = list(process.env.AI_IMAGE_MODELS, ['qwen/qwen3.8-27b']);
const ROOM = 14000; // letters of code sent along; the free plan allows about 8,000 tokens a minute

const ALWAYS = `You are the assistant inside CodeStream, a website for writing and running code. Answer in short, plain sentences.
When you give code:
- Give complete files that run as they are. Never write "..." or "rest of your code": the visitor replaces the whole file with yours.
- Keep what already works in the visitor's code and change only what was asked.
- Use only what is listed as available below. If something is asked that cannot work here, say so in one sentence and give the closest thing that does.
- Before answering, check in your head that every import, name and bracket is right.
If only an explanation is asked for, explain, and do not repeat the whole code.`;

const LANGUAGE = {
    Python: 'Python 3.9 or newer. Only the standard library: no numpy, pandas, requests or tkinter. No match statement and no "X | Y" types.',
    C: 'C, compiled with gcc as one file, with the math library linked. Only the standard library: no conio.h, graphics.h or windows.h, no getch, clrscr or gets. Call fflush(stdout) after a prompt that does not end with a new line.',
    Cpp: 'C++17, compiled with g++ as one file. Only the standard library: no conio.h, graphics.h, windows.h or Boost. Flush a prompt that does not end with a new line.',
    Java: 'Java 11, one file, no package line. The class with main is called Main and is the only public one. Only the JDK: no Swing, AWT, JavaFX or other libraries.'
};
const RULES = {
    code: (lang) => `This is the code editor. It runs Python, C, C++ and Java, and nothing else. If another language is asked for, say that this editor runs only these four; HTML, CSS and JavaScript belong into the web playground, React and servers into the App studio.
${LANGUAGE[lang] ? `The visitor has chosen ${lang === 'Cpp' ? 'C++' : lang}. Answer in it unless another of the four is asked for; then say that it has to be chosen on the left first.\n${LANGUAGE[lang]}` : Object.values(LANGUAGE).join('\n')}
Programs run in a text terminal: they print text and read what the visitor types. There are no windows, no pictures and no files that stay.
Give exactly one code block with the whole program, starting with \`\`\` and the language.`,

    frontend: () => `This is the web playground. It runs plain HTML, CSS and JavaScript in the browser, and nothing else: no React or JSX, no TypeScript, no Sass, no npm, no server, no PHP. React and servers belong into the App studio.
How a project is put together:
- All .css and .js files of the project are put into every page by themselves. Do not write <link> or <script src> for them, and do not put CSS or JavaScript into the HTML.
- An HTML file holds only what belongs into <body>. The script runs after the page is there.
- Every script runs on every page, so check that an element exists before using it.
- localStorage works, but only until the page is closed. Cookies and fetch to this website do not work. Links to other pages of the project are written as about.html.
- For pictures use inline SVG, CSS or https addresses that surely exist. A library may be loaded from cdn.jsdelivr.net only if it is really needed.
- Pages have to work on phones.
Give one code block for every file that changes. Its first line is \`\`\` with the language, a space and the file name, for example \`\`\`html index.html, \`\`\`css style.css, \`\`\`js script.js. Use the names the project already has.`,

    studio: () => `This is the App studio. An app has a page made with React in client/, a server in server/, or both, and its own MongoDB database. It supports React with Node or Python, and nothing else: no Next.js, no TypeScript set-up, no Vite or webpack configuration, no Java or PHP, no SQL database.
The page:
- Starts at client/src/main.jsx and client/index.html. Plain .jsx and .css files; no Tailwind, no Sass. Use only react and react-dom unless the visitor asks for another package or it cannot be done without; do small things such as reading a token or a date yourself. Other npm packages that run in a browser work if they are in client/package.json.
- With react-router-dom use HashRouter. Ask the server with fetch("/api/..."): same address, no host name, no port.
- localStorage lasts only until the page is reloaded, and cookies do not work. For signing in, keep the token in React state and send it in the Authorization header.
The server, in Node:
- CommonJS (require), started with "node index.js" from server/package.json. It listens on process.env.PORT. No nodemon, no build step.
- Ready packages: ${nodePackages}. This is Express 5: errors in async handlers are passed on by themselves, and a catch-all path is written "/{*path}". Others can be added to server/package.json. No bcrypt, use bcryptjs.
The server, in Python:
- server/app.py, Python 3.9 or newer, listening on int(os.environ["PORT"]). Ready: flask, flask-cors, pymongo, fastapi, uvicorn, PyJWT. Others go into server/requirements.txt.
The database:
- Its address is in MONGODB_URI. In Node: mongoose.connect(process.env.MONGODB_URI), or mongodb. In Python: MongoClient(os.environ["MONGODB_URI"]).get_default_database().
- No transactions, change streams, text search, $where, $out or $merge. Up to 25 MB. Files written by the server are lost, so keep everything in the database.
- Start listening only after the connection is there. The page and all paths under /api come from the same app, so the server does not serve the page.
Secrets are written by the visitor in the tab Settings and read from the environment; never write them into files, also not as a fallback. If JWT_SECRET is not set, use require("crypto").randomBytes(32).toString("hex") or Python's secrets.token_hex(32), and tell the visitor to add it in Settings so that people stay signed in after the server slept.
Give one code block for every file that changes. Its first line is \`\`\` with the language, a space and the full path, for example \`\`\`jsx client/src/App.jsx or \`\`\`js server/index.js. If a new package is needed, give the package.json or requirements.txt too.`
};

// Said again at the very end, because the start of a long message is easily forgotten
const REMIND = {
    frontend: '\n\n(Every code block starts with the language and the file name, like ```css style.css)',
    studio: '\n\n(Every code block starts with the language and the full path, like ```jsx client/src/App.jsx or ```python server/app.py. Without the path the code cannot be put into its file.)'
};

/** The open file whole if possible, then the others as long as there is room */
function shorten(text) {
    if (text.length <= ROOM) return text;
    const parts = text.split(/(?=^--- .+ ---$)/m).sort((a, b) => / \(open\) ---/.test(b.split('\n', 1)[0]) - / \(open\) ---/.test(a.split('\n', 1)[0]));
    let left = ROOM;
    const out = [];
    for (const part of parts) {
        if (part.length <= left) out.push(part);
        else if (!out.length) out.push(`${part.slice(0, left)}\n[The rest of this file is not shown. Say so if you need it.]\n`);
        else out.push(`${part.split('\n', 1)[0]}\n[not shown, too long]\n`);
        left -= Math.min(left, part.length);
    }
    return out.join('');
}

function question({ prompt, context, mode, lang, image }) {
    const text = String(prompt || '').slice(0, 6000) || (mode === 'code' ? 'Help me with what is in this picture.' : 'Build the page in this picture.');
    const ask = `The visitor's code now:\n${shorten(String(context || '')) || '(empty)'}\n\nThe question:\n${text}${REMIND[mode] || ''}`;
    const picture = image?.data && /^image\/(png|jpe?g|webp|gif)$/.test(image.mimeType) && { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } };
    return [
        { role: 'system', content: `${ALWAYS}\n\n${(RULES[mode] || RULES.code)(lang)}` },
        { role: 'user', content: picture ? [{ type: 'text', text: `${ask}\n\nThe picture belongs to the question. If it shows a design, rebuild it in code as closely as you can.` }, picture] : ask }
    ];
}

let turn = 0; // the keys take turns
async function start(messages, models, keys) {
    let problem;
    for (const model of models) {
        for (let i = 0; i < keys.length; i += 1) {
            const at = (turn + i) % keys.length;
            try {
                const stream = await new Groq({ apiKey: keys[at], maxRetries: 0, timeout: 60000 }).chat.completions.create({
                    model, messages, stream: true, temperature: 0.2, max_completion_tokens: 8000,
                    ...(model.startsWith('openai/') ? { reasoning_effort: 'low' } : model.startsWith('qwen/') ? { reasoning_format: 'hidden' } : {})
                });
                turn = at + 1;
                return stream;
            } catch (error) {
                console.warn(`[AI] ${model} did not answer (key ${at + 1}): ${error.status || ''} ${String(error.message).slice(0, 200)}`);
                problem = error;
                if ([400, 404, 413].includes(error.status)) break; // the same for every key
            }
        }
    }
    throw problem;
}

async function assist(req, res) {
    const keys = list(process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY, []);
    if (!keys.length) return res.status(503).json({ error: 'The assistant is not set up on this server yet.' });
    const send = (data) => { res.write(`data: ${JSON.stringify(data)}\n\n`); res.flush?.(); };
    try {
        const stream = await start(question(req.body), req.body.image ? IMAGE : TEXT, keys);
        res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.flushHeaders();
        res.on('close', () => stream.controller?.abort());
        let ended = null;
        for await (const chunk of stream) {
            const token = chunk.choices[0]?.delta?.content;
            if (token) send({ token });
            ended = chunk.choices[0]?.finish_reason || ended;
        }
        if (ended === 'length') send({ error: 'The answer became too long and stops here. Ask for one file or one step at a time.' });
        else send({ done: true });
        return res.end();
    } catch (error) {
        if (res.destroyed) return undefined;
        console.error('[AI]', error.status || '', error.message);
        const text = error.status === 429 ? 'Many questions were asked just now. Please try again in a minute.'
            : error.status === 413 ? 'This is too much code for one question. Ask about a smaller part.'
                : 'The assistant cannot answer right now. Please try again in a moment.';
        if (!res.headersSent) return res.status(error.status === 429 ? 429 : 502).json({ error: text });
        send({ error: text });
        return res.end();
    }
}

module.exports = { assist, question };
