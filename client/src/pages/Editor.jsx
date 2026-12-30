import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { linter, lintGutter, setDiagnostics } from "@codemirror/lint";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import logo from "../assets/logo.webp";
import { basics, replaceAll } from "../lib/codeEditor";
import { LANGUAGES, languageOf } from "../lib/languages";
import { calm, gsap } from "../lib/scroll";
import { api, checkSession, getToken, loginPath } from "../lib/session";
import { useDark } from "../lib/theme";
import { isDemo, typeText, useDemo, wait } from "../lib/demo";
import { Account, ThemeButton } from "../ui/Bar";
import { toast } from "../ui/feedback";
import { FillFolder } from "../ui/Folder";
import SaveFolder from "../ui/SaveFolder";
import { SavedDialog, useFolder } from "../ui/SavedList";
import AiPanel from "../ui/AiPanel";
import Split, { useSplit } from "../ui/Split";
import { Chat, Download, Play, Save, Stop } from "../ui/icons";
import "../ui/Work.css";
import "./Editor.css";

const DRAFT = "codestream-draft";
const isSample = (text) => !text.trim() || LANGUAGES.some((l) => l.sample === text);
const readJson = (store, key) => {
  try {
    return JSON.parse(store.getItem(key));
  } catch {
    return null;
  }
};

const termColours = () => {
  const css = getComputedStyle(document.documentElement);
  const get = (name) => css.getPropertyValue(name).trim();
  const dark = document.documentElement.classList.contains("dark");
  return {
    background: get("--bg-2"), foreground: get("--ink"), cursor: get("--accent"), cursorAccent: get("--bg-2"), selectionBackground: "rgba(212,169,90,.35)",
    green: dark ? "#d4a95a" : "#7a5826", yellow: dark ? "#d4a95a" : "#7a5826", cyan: dark ? "#b9b2e0" : "#5c5590", blue: dark ? "#b9b2e0" : "#5c5590", magenta: dark ? "#b9b2e0" : "#5c5590",
    red: dark ? "#f0a79c" : "#9b2c22", white: get("--ink"), brightBlack: dark ? "#a7a2b8" : "#5e5a70",
  };
};

/** Runs programs on the server and shows them in the terminal, line by line */
function useRunner() {
  const box = useRef(null);
  const term = useRef(null);
  const socket = useRef(null);
  const live = useRef({ ready: false, line: "" });
  const [state, setState] = useState("idle"); // idle, running, done, failed
  const dark = useDark();

  useEffect(() => {
    const t = new Terminal({ cursorBlink: !calm, fontSize: 14, lineHeight: 1.35, fontFamily: '"JetBrains Mono Variable", Consolas, monospace', convertEol: true, theme: termColours(), scrollback: 4000 });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(box.current);
    term.current = t;
    let frame = 0;
    const size = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fit.fit());
    });
    size.observe(box.current);
    document.fonts.ready.then(() => term.current === t && fit.fit());
    t.write("\x1b[90mPress Run to see the result here.\x1b[0m\r\n");
    t.onData((data) => {
      const s = socket.current;
      if (s?.readyState !== WebSocket.OPEN || !live.current.ready) return;
      for (const ch of data.replace(/\r\n/g, "\r")) {
        if (ch === "\r" || ch === "\n") {
          s.send(JSON.stringify({ type: "input", data: `${live.current.line}\n` }));
          live.current.line = "";
          t.write("\r\n");
        } else if (ch === "\x7f" || ch === "\b") {
          if (live.current.line) {
            live.current.line = [...live.current.line].slice(0, -1).join("");
            t.write("\b \b");
          }
        } else if (ch === "\x03") {
          s.close();
        } else if (ch >= " ") {
          live.current.line += ch;
          t.write(ch);
        }
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      socket.current?.close();
      t.dispose();
      term.current = null;
    };
  }, []);
  useEffect(() => void (term.current && (term.current.options.theme = termColours())), [dark]);

  const stop = useCallback(() => socket.current?.close(), []);
  const run = useCallback((code, lang) => new Promise((resolve) => {
    const t = term.current;
    if (socket.current) {
      socket.current.onclose = null;
      socket.current.close();
    }
    t.reset();
    live.current = { ready: false, line: "" };
    setState("running");
    let said = "";
    let ended = false;
    const end = (next, note) => {
      if (ended) return;
      ended = true;
      live.current.ready = false;
      if (note && term.current) t.write(note);
      if (term.current) setState(next);
      resolve({ ok: next === "done", said });
    };
    const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/terminal`);
    socket.current = s;
    s.onopen = () => s.send(JSON.stringify({ type: "execute", code, lang }));
    s.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.type === "output" && s === socket.current) {
        said += m.data;
        t.write(m.data);
      } else if (m.type === "program_running") {
        live.current.ready = true;
        t.focus();
      } else if (m.type === "exit") {
        end(/✗|❌|Compilation failed|error:/i.test(said) || (Number(m.data) || 0) !== 0 ? "failed" : "done");
        s.close();
      }
    };
    s.onclose = () => end("failed", "\r\n\x1b[90mStopped.\x1b[0m\r\n");
    s.onerror = () => end("failed", "\r\n\x1b[31mCould not reach the server. Please try again.\x1b[0m\r\n");
  }), []);
  return { box, state, run, stop };
}

export default function Editor() {
  const holder = useRef(null);
  const view = useRef(null);
  const [mode] = useState(() => new Compartment());
  const [lang, setLang] = useState(() => (isDemo() ? "Python" : readJson(localStorage, DRAFT)?.lang ?? "Python"));
  const langRef = useRef(lang);
  const [name, setName] = useState(() => (isDemo() ? "" : readJson(localStorage, DRAFT)?.name ?? ""));
  const nameRef = useRef(name);
  nameRef.current = name;
  const fileId = useRef(isDemo() ? null : readJson(localStorage, DRAFT)?.id ?? null);
  const [showSaved, setShowSaved] = useState(false);
  const [showAi, setShowAi] = useState(false);
  const [split, setSplit] = useSplit("codestream-split", 60);
  const [inside, shelf] = useFolder("programs");
  const folder = useRef(null);
  const savedBtn = useRef(null);
  const { box, state, run, stop } = useRunner();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const runBtn = useRef(null);
  const floor = useRef(null);
  const thread = useRef(null);
  const rail = useRef(null);
  const pill = useRef(null);

  const code = () => view.current.state.doc.toString();
  const keep = useCallback(() => {
    if (!isDemo() && view.current) localStorage.setItem(DRAFT, JSON.stringify({ code: view.current.state.doc.toString(), lang: langRef.current, name: nameRef.current, id: fileId.current }));
  }, []);

  const choose = useCallback((next, text) => {
    const v = view.current;
    if (text === undefined && isSample(v.state.doc.toString())) text = languageOf(next).sample;
    langRef.current = next;
    setLang(next);
    v.dispatch({ effects: mode.reconfigure(languageOf(next).support()) });
    v.dispatch(setDiagnostics(v.state, []));
    if (text !== undefined) replaceAll(v, text);
    keep();
  }, [keep, mode]);

  // A thin gold thread runs from the button to the terminal
  const go = useCallback(async () => {
    const text = view.current.state.doc.toString();
    if (!text.trim()) {
      toast("There is nothing to run yet. Write some code first.", true);
      return { ok: false, said: "" };
    }
    if (!calm && thread.current && innerWidth > 760) {
      const f = floor.current.getBoundingClientRect();
      const b = runBtn.current.getBoundingClientRect();
      const t = box.current.getBoundingClientRect();
      const x0 = b.left + b.width / 2 - f.left;
      const y = t.top - f.top - 1;
      const x1 = t.left - f.left + 18;
      const bend = Math.sign(x1 - x0) * Math.min(26, Math.abs(x1 - x0));
      thread.current.setAttribute("d", `M${x0} 0 V${y - 24} Q${x0} ${y} ${x0 + bend} ${y} H${x1}`);
      const long = thread.current.getTotalLength();
      gsap.killTweensOf(thread.current);
      gsap.timeline().set(thread.current, { strokeDasharray: long, strokeDashoffset: long, opacity: 1 })
        .to(thread.current, { strokeDashoffset: 0, duration: 0.45, ease: "power2.inOut" })
        .to(thread.current, { strokeDashoffset: -long, duration: 0.5, ease: "power2.in" });
    }
    return run(text, langRef.current);
  }, [box, run]);

  const save = useCallback((auto = false) => {
    if (!view.current.state.doc.toString().trim()) return void toast("There is nothing to save yet.", true);
    return folder.current.save({
      what: "program", name: nameRef.current.trim(), extension: languageOf(langRef.current).ext, auto, target: () => savedBtn.current.querySelector("svg"), landed: shelf.landed,
      async store(title) {
        const text = view.current.state.doc.toString();
        if (!getToken()) {
          sessionStorage.setItem("pendingCode", JSON.stringify({ code: text, lang: langRef.current, name: title }));
          navigate(loginPath("/editor"), { viewTransition: true });
          return false;
        }
        const saved = await api("/save-code", { method: "POST", body: { code: text, lang: langRef.current, name: title, id: fileId.current } });
        fileId.current = saved.id;
        nameRef.current = saved.name;
        setName(saved.name);
        keep();
        return saved.name;
      },
    });
  }, [keep, navigate, shelf]);

  const load = useCallback((record, { mine = true, quiet } = {}) => {
    fileId.current = mine ? record.id : null;
    nameRef.current = record.name ?? "";
    setName(record.name ?? "");
    choose(languageOf(record.lang).lang, record.code);
    if (!quiet) toast(`${record.name} is open.`);
  }, [choose]);

  const download = () => {
    const file = `${name.trim() || (lang === "Java" ? "Main" : "code")}.${languageOf(lang).ext}`;
    const text = code();
    folder.current.download({
      file,
      start() {
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
        Object.assign(document.createElement("a"), { href: url, download: file }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
    });
  };

  const actions = useRef({});
  actions.current = { go, save };

  useEffect(() => {
    document.title = "Code editor, CodeStream IDE";
    const draft = isDemo() ? null : readJson(localStorage, DRAFT);
    const start = languageOf(langRef.current);
    let timer = 0;
    const check = linter(async (v) => {
      const text = v.state.doc.toString();
      if (!text.trim() || isDemo()) return [];
      const asked = langRef.current;
      const { errors = [] } = await api("/lint", { method: "POST", body: { code: text, lang: asked } }).catch(() => ({}));
      if (asked !== langRef.current || v.state.doc.toString() !== text) return [];
      return errors.filter((e) => e.message).map((e) => {
        const line = v.state.doc.line(Math.max(1, Math.min(v.state.doc.lines, e.line + 1)));
        const from = Math.min(line.to, line.from + Math.max(0, e.column || 0));
        return { from, to: line.to, severity: e.severity === "warning" ? "warning" : "error", message: e.message };
      });
    }, { delay: 900 });
    const v = new EditorView({
      parent: holder.current,
      state: EditorState.create({
        doc: isDemo() ? "" : draft?.code ?? start.sample,
        extensions: [
          Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (actions.current.go(), true) }, { key: "Mod-s", run: () => (actions.current.save(), true) }])),
          basics, mode.of(start.support()), lintGutter(), check, EditorView.contentAttributes.of({ "aria-label": "Your code" }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            clearTimeout(timer);
            timer = setTimeout(keep, 500);
          }),
        ],
      }),
    });
    view.current = v;
    const keys = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented) return;
      if (e.key === "s") (e.preventDefault(), actions.current.save());
      if (e.key === "Enter") (e.preventDefault(), actions.current.go());
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("pagehide", keep);
    return () => {
      clearTimeout(timer);
      keep();
      window.removeEventListener("keydown", keys);
      window.removeEventListener("pagehide", keep);
      v.destroy();
      view.current = null;
    };
  }, [keep, mode]);

  // Coming from the profile, a shared page, or back from signing in
  useEffect(() => {
    const open = params.get("open");
    const shared = params.get("shared");
    const pending = readJson(sessionStorage, "pendingCode");
    if (open) api(`/get-code/${encodeURIComponent(open)}`).then((r) => load(r)).catch((e) => toast(e.message, true));
    else if (shared) api(`/shared-data/${encodeURIComponent(shared)}`).then((r) => load(r, { mine: false })).catch((e) => toast(e.message, true));
    else if (pending && getToken()) {
      sessionStorage.removeItem("pendingCode");
      load({ ...pending, id: null }, { quiet: true });
      checkSession().then((user) => user && actions.current.save(true));
    }
    if (open || shared) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const place = (d) => {
      const on = rail.current?.querySelector('[aria-pressed="true"]');
      if (on) gsap.to(pill.current, { x: on.offsetLeft, y: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight, duration: calm ? 0 : d, ease: "elastic.out(1, 0.85)", overwrite: true });
    };
    place(0.6);
    const again = () => place(0);
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, [lang]);

  const demo = useRef({});
  demo.current = {
    async type() {
      choose("Python", "");
      await typeText('print("Hello from CodeStream!")', (text) => replaceAll(view.current, text));
    },
    async run() {
      const answer = await Promise.race([go(), wait(20000).then(() => ({ said: "" }))]);
      return answer.said.includes("Hello from CodeStream!");
    },
  };
  useDemo(demo);

  const running = state === "running";
  return (
    <main className="work">
      <h1 className="sr">Code editor</h1>
      <div className="tools">
        <Link to="/" viewTransition className="home" aria-label="CodeStream home"><img src={logo} alt="" width="34" height="34" /></Link>
        <input className="name" aria-label="Name of this program" placeholder="Untitled program" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && e.target.blur()} />
        <button className="btn plain" title="Save (Ctrl + S)" aria-label="Save" onClick={() => save()}><Save /> <span>Save</span></button>
        <button ref={savedBtn} className="btn plain" title="Saved programs" aria-label="Saved programs" onClick={() => setShowSaved(true)}><FillFolder {...inside} /> <span>Saved</span></button>
        <button className="btn plain" title="Download" aria-label="Download" onClick={download}><Download /> <span>Download</span></button>
        <span className="space" />
        <button ref={runBtn} className={`btn gold run${running ? " on" : ""}`} title={running ? "Stop" : "Run (Ctrl + Enter)"} onClick={running ? stop : go}>{running ? <><Stop size={16} /> Stop</> : <><Play size={16} /> Run</>}</button>
        <button className="btn plain" aria-label="Ask AI" title="Ask AI" aria-expanded={showAi} onClick={() => setShowAi(!showAi)}><Chat /> <span>Ask AI</span></button>
        <span className="rule" />
        <ThemeButton /><Account />
      </div>
      <div className="floor code-floor" ref={floor} style={{ "--split": `${split}%` }}>
        <div className="rail" ref={rail} role="group" aria-label="Language">
          <i ref={pill} />
          {LANGUAGES.map((l) => <button key={l.lang} aria-pressed={l.lang === lang} onClick={() => l.lang !== lang && choose(l.lang)}><span className="logo"><img src={l.logo} alt="" /></span>{l.name}</button>)}
        </div>
        <div className="panes">
          <div className="code-pane" ref={holder} />
          <Split value={split} onChange={setSplit} label="Resize the terminal" />
          <section className={`term-pane is-${state}`} aria-label="Terminal">
            <header><h2>Terminal</h2><span className="state" role="status">{{ idle: "", running: "Running", done: "Finished", failed: "Stopped" }[state]}</span><i /></header>
            <div className="term" ref={box} />
          </section>
        </div>
        <svg className="thread" aria-hidden="true"><path ref={thread} /></svg>
        <AiPanel open={showAi} onClose={() => setShowAi(false)} mode="code" lang={lang} hint="Ask about the code in the editor. It can explain it, look for a mistake, or write the next part. Your code is sent along with the question."
          getContext={code} onUse={(text) => (replaceAll(view.current, text), toast("The code is in the editor. Ctrl + Z brings yours back."))} />
      </div>
      <SaveFolder ref={folder} />
      <SavedDialog anchor={savedBtn} onCount={shelf.count} kind="programs" back="/editor" open={showSaved} onClose={() => setShowSaved(false)} onOpen={(r) => (load(r), setShowSaved(false))} onGone={(id) => id === fileId.current && (fileId.current = null)} onRenamed={(id, title) => id === fileId.current && setName(title)} />
    </main>
  );
}
