/*
 * Guided demo, used by the portfolio site.
 *
 *   /editor?demo=1           types a one-line Python program and runs it
 *   /frontend-editor?demo=1  types a small page and shows its live preview
 *
 * Opened directly, the demo plays by itself. Inside the portfolio's frame it
 * waits for { type: 'codestream-demo', action: 'type' | 'run' } so it can keep
 * time with the voice-over, and reports back 'ready', 'typed' and 'done'.
 * The code it runs is fixed here: the parent page can never supply its own.
 */
(function () {
    if (new URLSearchParams(window.location.search).get('demo') !== '1') return;

    const PYTHON = 'print("Hello from CodeStream!")';
    const PAGE = '<h1>Hello from CodeStream!</h1>\n<p>Built live in the web playground.</p>\n<button onclick="this.textContent = \'It works!\'">Click me</button>';
    const framed = window.parent !== window;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const tell = (event, extra) => {
        if (framed) window.parent.postMessage({ type: 'codestream-demo', event, ...extra }, '*');
    };

    async function typeText(text, write) {
        for (let i = 1; i <= text.length; i++) {
            write(text.slice(0, i));
            await wait(text[i - 1] === '\n' ? 180 : 40);
        }
    }

    // Python in the code editor
    const codeEditor = {
        async type() {
            document.getElementById('python').click();
            await typeText(PYTHON, (text) => {
                editor.setValue(text);
                editor.setCursor(editor.lineCount(), 0);
            });
        },
        run() {
            return new Promise((resolve) => {
                document.getElementById('run-button').click();
                // The click handler has just opened a new connection
                let ok = false;
                const finish = () => { clearTimeout(timer); resolve(ok); };
                const timer = setTimeout(finish, 20000);
                socket.addEventListener('message', (event) => {
                    const message = JSON.parse(event.data);
                    if (message.type === 'output' && message.data.includes('Hello from CodeStream!')) ok = true;
                    if (message.type === 'exit') finish();
                });
                socket.addEventListener('close', finish);
            });
        }
    };

    // HTML in the web playground
    const playground = {
        prepare() {
            // Never let the demo replace a visitor's own saved project
            window.frontendEditor.saveToLocalStorage = () => {};
        },
        async type() {
            const html = document.getElementById('html-editor');
            window.frontendEditor.switchTab('html');
            await typeText(PAGE, (text) => {
                html.value = text;
                html.dispatchEvent(new Event('input', { bubbles: true }));
            });
        },
        async run() {
            const app = window.frontendEditor;
            if (!app.previewVisible) {
                app.previewVisible = true;
                app.updatePreviewToggleUI();
            }
            app.updatePreview();
            await wait(600);
            return true;
        }
    };

    window.addEventListener('load', async () => {
        const demo = document.getElementById('run-button') ? codeEditor : playground;
        if (demo.prepare) demo.prepare();

        let busy = false;
        const steps = {
            async type() { await demo.type(); tell('typed'); },
            async run() { tell('done', { ok: await demo.run() }); }
        };
        const play = async (action) => {
            if (busy || !Object.prototype.hasOwnProperty.call(steps, action)) return;
            busy = true;
            try { await steps[action](); } finally { busy = false; }
        };

        if (framed) {
            window.addEventListener('message', (event) => {
                if (event.source !== window.parent || !event.data || event.data.type !== 'codestream-demo') return;
                play(event.data.action);
            });
            tell('ready');
        } else {
            await wait(800);
            await play('type');
            await wait(500);
            await play('run');
        }
    });
})();
