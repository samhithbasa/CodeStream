import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { json } from "@codemirror/lang-json";
import logo from "../assets/logo.webp";
import { basics, replaceAll } from "../lib/codeEditor";
import { calm, gsap } from "../lib/scroll";
import { api, checkSession, getToken, loginPath } from "../lib/session";
import { TEMPLATES } from "../lib/templates";
import AiPanel from "../ui/AiPanel";
import { Account, ThemeButton } from "../ui/Bar";
import { Dialog, ask, toast } from "../ui/feedback";
import { BigFolder, FillFolder } from "../ui/Folder";
import PreviewFrame from "../ui/PreviewFrame";
import PublishPlane from "../ui/PublishPlane";
import SaveFolder from "../ui/SaveFolder";
import { SavedDialog, useFolder } from "../ui/SavedList";
import Split, { useSplit } from "../ui/Split";
import { Alert, Chat, Close, Expand, Folder, Pen, Plane, Play, Plus, Refresh, Save, Trash } from "../ui/icons";
import "../ui/Work.css";
import "./Playground.css";
import "./Studio.css";

const LANG = { html, css, js: () => javascript({ jsx: true }), jsx: () => javascript({ jsx: true }), mjs: () => javascript(), cjs: () => javascript(), ts: () => javascript({ jsx: true, typescript: true }), tsx: () => javascript({ jsx: true, typescript: true }), py: python, json };
const STORE = "codestream-app-draft";
const NAME = /^(client|server)\/(?:[\w@-][\w@.-]*\/)*[\w@-][\w@.-]*\.\w+$/;
const hasServer = (files) => Object.keys(files).some((f) => /^server\/(package\.json$|.*\.(js|mjs|cjs|py)$)/.test(f));
const hasClient = (files) => Object.keys(files).some((f) => f.startsWith("client/"));
const STEPS = { asleep: "The server is asleep", preparing: "Getting ready", installing: "Installing packages", starting: "Starting the server", ready: "The server is running", failed: "The server did not start" };
const read = () => {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE));
    return kept?.files && Object.keys(kept.files).length ? kept : null;
  } catch {
    return null;
  }
};
const firstFile = (files) => ["client/src/App.jsx", "server/index.js", "server/app.py", "client/src/main.jsx"].find((f) => files[f] !== undefined) ?? Object.keys(files)[0];
const bundler = () => import("../lib/bundle");

/** client/src/App.jsx becomes three rows, one inside the other */
function rowsOf(names) {
  const rows = [];
  const seen = new Set();
  const byFolder = [...names].sort((a, b) => {
    const [x, y] = [a.split("/"), b.split("/")];
    for (let i = 0; ; i += 1) {
      if (x[i] === y[i]) continue;
      const [fx, fy] = [i === x.length - 1, i === y.length - 1];
      return fx === fy ? x[i].localeCompare(y[i]) : fx ? 1 : -1; // folders first
    }
  });
  for (const file of byFolder) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      const folder = parts.slice(0, i).join("/");
      if (!seen.has(folder)) (seen.add(folder), rows.push({ folder, name: parts[i - 1], deep: i - 1 }));
    }
    rows.push({ file, name: parts.at(-1), deep: parts.length - 1 });
  }
  return rows;
}

export default function Studio() {
  const [first] = useState(read);
  const app = useRef(first ?? { files: {}, name: "", id: null }); // the text changes with every key, so it lives outside React
  const [names, setNames] = useState(() => Object.keys(app.current.files));
  const [active, setActive] = useState(() => (first ? (first.files[first.active] !== undefined ? first.active : firstFile(first.files)) : null));
  const activeRef = useRef(active);
  const [name, setName] = useState(app.current.name);
  const [tab, setTab] = useState("page");
  const [split, setSplit] = useSplit("codestream-app-split", 50);
  const [server, setServer] = useState({ status: "asleep", lines: [] });
  const [address, setAddress] = useState(null); // where the try-out runs
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState("");
  const [permission, setPermission] = useState(null);
  const [showAi, setShowAi] = useState(false);
  const [showApps, setShowApps] = useState(false);
  const [inside, shelf] = useFolder("apps");
  const [holder, setHolder] = useState(null);
  const view = useRef(null);
  const states = useRef(new Map());
  const frame = useRef(null);
  const inner = useRef(null);
  const pane = useRef(null);
  const folder = useRef(null);
  const plane = useRef(null);
  const appsBtn = useRef(null);
  const publishBtn = useRef(null);
  const timers = useRef({});
  const turn = useRef(0);
  const busy = useRef(false);
  const seenLines = useRef(0);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const files = app.current.files;
  const withServer = hasServer(Object.fromEntries(names.map((n) => [n, ""])));
  const withClient = hasClient(Object.fromEntries(names.map((n) => [n, ""])));

  const keep = useCallback(() => {
    try {
      const { files: f, name: n, id } = app.current;
      localStorage.setItem(STORE, JSON.stringify({ files: f, name: n, id, active: activeRef.current }));
    } catch {
      toast("This browser has no room left to keep a draft. Save the app to keep it.", true);
    }
  }, []);

  // A page without a server is built and shown while someone types
  const refresh = useCallback(async () => {
    clearTimeout(timers.current.page);
    if (!hasClient(app.current.files) || hasServer(app.current.files)) return;
    const mine = (turn.current += 1);
    const slow = setTimeout(() => mine === turn.current && setWorking("Getting the packages of the page"), 500);
    try {
      const { bundle, inOnePiece } = await bundler();
      const built = await bundle(app.current.files);
      if (mine !== turn.current) return;
      setProblem("");
      frame.current?.show(inOnePiece(built));
    } catch (error) {
      if (mine === turn.current) setProblem(error.message);
    } finally {
      clearTimeout(slow);
      if (mine === turn.current) setWorking("");
    }
  }, []);
  const changed = useCallback(() => {
    clearTimeout(timers.current.page);
    clearTimeout(timers.current.keep);
    timers.current.page = setTimeout(refresh, 500);
    timers.current.keep = setTimeout(keep, 500);
  }, [keep, refresh]);

  const actions = useRef({});
  const stateFor = useCallback((file) => {
    if (states.current.has(file)) return states.current.get(file);
    const language = LANG[file.split(".").pop()];
    const made = EditorState.create({
      doc: app.current.files[file],
      extensions: [
        Prec.highest(keymap.of([{ key: "Mod-s", run: () => (actions.current.save(), true) }, { key: "Mod-Enter", run: () => (actions.current.run(), true) }])),
        basics, language ? language() : [], EditorView.contentAttributes.of({ "aria-label": `Code of ${file}` }),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          app.current.files[activeRef.current] = u.state.doc.toString();
          actions.current.changed();
        }),
      ],
    });
    states.current.set(file, made);
    return made;
  }, []);
  const open = useCallback((file) => {
    const v = view.current;
    if (v && states.current.has(activeRef.current)) states.current.set(activeRef.current, v.state);
    activeRef.current = file;
    setActive(file);
    v?.setState(stateFor(file));
  }, [stateFor]);

  const use = useCallback((next) => {
    app.current = { files: { ...next.files }, name: next.name ?? "", id: next.id ?? null };
    states.current.clear();
    activeRef.current = next.open ?? firstFile(next.files);
    setNames(Object.keys(app.current.files));
    setActive(activeRef.current);
    setName(app.current.name);
    setAddress(null);
    setProblem("");
    setServer({ status: "asleep", lines: [] });
    seenLines.current = 0;
    setTab("page");
    view.current?.setState(stateFor(activeRef.current));
    keep();
    setTimeout(refresh);
  }, [keep, refresh, stateFor]);

  /** True when someone is signed in; otherwise it leads to the sign-in page and comes back to `after` */
  const signedIn = useCallback((after) => {
    if (getToken()) return true;
    keep();
    sessionStorage.setItem("pendingApp", after);
    navigate(loginPath("/studio"), { viewTransition: true });
    return false;
  }, [keep, navigate]);
  const refused = useCallback((error) => {
    if (error.data?.permission) setPermission(error.data.permission);
    else toast(error.message, true);
  }, []);
  const build = useCallback(async () => (hasClient(app.current.files) ? (await bundler()).bundle(app.current.files) : null), []);
  const known = useCallback((saved) => {
    app.current.id = saved.id;
    keep();
  }, [keep]);

  const save = useCallback((auto = false) => folder.current.save({
    what: "app", name: app.current.name.trim(), auto, target: () => appsBtn.current.querySelector("svg"), landed: shelf.landed,
    async store(title) {
      app.current.name = title;
      setName(title);
      if (!signedIn("save")) return false;
      const { files: f, id } = app.current;
      known(await api("/api/apps/save", { method: "POST", body: { id, name: title, files: f } }));
      return title;
    },
  }), [known, shelf, signedIn]);

  const run = useCallback(async (restart = false) => {
    if (!hasServer(app.current.files)) return refresh();
    if (busy.current || !signedIn("run")) return undefined;
    busy.current = true;
    setProblem("");
    setAddress(null);
    setTab("page");
    seenLines.current = 0;
    setServer({ status: "preparing", lines: [] });
    try {
      const client = await build();
      const { files: f, id, name: title } = app.current;
      const saved = await api("/api/apps/run", { method: "POST", body: { id, name: title, files: f, client, restart } });
      known(saved);
      shelf.count(1);
      setAddress(saved.preview);
    } catch (error) {
      setServer({ status: "asleep", lines: [] });
      if (error.status) refused(error);
      else setProblem(error.message);
    }
    busy.current = false;
    return undefined;
  }, [build, known, refresh, refused, shelf, signedIn]);

  const publish = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const title = app.current.name.trim() || (await ask({ title: "Publish this app", field: "Name", yes: "Publish" }));
    if (title) {
      app.current.name = title;
      setName(title);
      if (signedIn("publish")) {
        try {
          if (hasServer(app.current.files)) {
            const { permission: p } = await api("/api/apps/permission");
            if (p !== "yes") throw Object.assign(new Error(), { data: { permission: p } });
          }
          const client = await build();
          const { files: f, id } = app.current;
          const link = api("/api/apps/publish", { method: "POST", body: { id, name: title, files: f, client } }).then((saved) => (known(saved), shelf.landed(), setAddress(null), setServer({ status: "asleep", lines: [] }), saved.live.url));
          link.catch((error) => error.data?.id && known(error.data));
          await plane.current.fly(publishBtn.current.querySelector("svg"), link);
        } catch (error) {
          if (error.data) refused(error);
          else setProblem(error.message);
        }
      }
    }
    busy.current = false;
  }, [build, known, refused, shelf, signedIn]);
  actions.current = { changed, save, run, publish };

  useEffect(() => {
    if (!holder) return undefined;
    const v = new EditorView({ parent: holder, state: stateFor(activeRef.current) });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, [holder, stateFor]);
  useEffect(() => {
    document.title = "App studio, CodeStream IDE";
    refresh();
    const t = timers.current;
    const leave = () => names.length && keep();
    window.addEventListener("pagehide", leave);
    const id = params.get("open");
    const waiting = sessionStorage.getItem("pendingApp");
    if (id) {
      api(`/api/apps/${encodeURIComponent(id)}`).then(use).catch((e) => toast(e.message, true));
      setParams({}, { replace: true });
    } else if (waiting && getToken()) {
      sessionStorage.removeItem("pendingApp");
      checkSession().then((user) => user && actions.current[waiting]?.(waiting === "save"));
    }
    return () => {
      clearTimeout(t.page);
      clearTimeout(t.keep);
      if (Object.keys(app.current.files).length) keep();
      window.removeEventListener("pagehide", leave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What the server says, often while it starts and calmly afterwards
  const status = server.status;
  useEffect(() => {
    if (!address) return undefined;
    let gone = false;
    let timer = 0;
    (async function look() {
      const now = await api(`/api/apps/${app.current.id}/log?after=${seenLines.current}`).catch(() => null);
      if (gone) return;
      if (now) {
        seenLines.current = now.lines.at(-1)?.n ?? seenLines.current;
        setServer((s) => ({ status: now.status, error: now.error, lines: [...s.lines, ...now.lines].slice(-400) }));
      }
      timer = setTimeout(look, now && ["ready", "failed", "asleep"].includes(now.status) ? 2500 : 500);
    })();
    return () => ((gone = true), clearTimeout(timer));
  }, [address]);
  useEffect(() => void (status === "failed" && setTab("log")), [status]);
  useEffect(() => {
    const heard = (e) => e.source === inner.current?.contentWindow && e.data?.type === "PREVIEW_ERROR" && setProblem(String(e.data.message).slice(0, 300));
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, []);

  const checkName = (text, now) => (!NAME.test(text) ? "Start with client/ or server/ and add an ending, for example server/routes.js" : text !== now && names.includes(text) ? "There is already a file with this name." : "");
  const list = () => setNames(Object.keys(app.current.files));
  const addFile = async () => {
    const at = active?.split("/").slice(0, -1).join("/") ?? "client/src";
    const file = await ask({ title: "New file", text: "client/ holds the page, server/ holds the backend.", field: "File name", value: `${at}/`, yes: "Add", check: (t) => checkName(t) });
    if (!file) return;
    app.current.files[file] = "";
    list();
    open(file);
    changed();
    view.current.focus();
  };
  const renameFile = async (file) => {
    const next = await ask({ title: `Rename ${file.split("/").at(-1)}`, text: "Imports of the old name in your code stay as they are.", field: "File name", value: file, yes: "Rename", check: (t) => checkName(t, file) });
    if (!next || next === file) return;
    app.current.files[next] = app.current.files[file];
    delete app.current.files[file];
    states.current.delete(file);
    activeRef.current = null;
    list();
    open(next);
    changed();
  };
  const removeFile = async (file) => {
    if (names.length === 1) return toast("An app keeps at least one file.", true);
    if (!(await ask({ title: `Delete ${file}?`, text: "Its code cannot be brought back.", yes: "Delete", bad: true }))) return undefined;
    delete app.current.files[file];
    states.current.delete(file);
    activeRef.current = null;
    list();
    open(firstFile(app.current.files));
    return changed();
  };
  const startNew = async () => {
    if (names.length && !(await ask({ title: "Start another app?", text: "Save this one first if you want to keep it.", yes: "Start another" }))) return;
    localStorage.removeItem(STORE);
    app.current = { files: {}, name: "", id: null };
    turn.current += 1;
    activeRef.current = null;
    states.current.clear();
    setNames([]);
    setActive(null);
    setName("");
    setAddress(null);
    setShowApps(false);
  };
  const rows = useMemo(() => rowsOf(names), [names]);
  const running = address && status === "ready";
  const tabs = [["page", "Preview"], ...(withServer ? [["log", "Log"], ["data", "Database"], ["settings", "Settings"]] : [])];

  return (
    <main className="work">
      <h1 className="sr">App studio</h1>
      <div className="tools">
        <Link to="/" viewTransition className="home" aria-label="CodeStream home"><img src={logo} alt="" width="34" height="34" /></Link>
        <input className="name" aria-label="Name of this app" placeholder="Untitled app" value={name} maxLength={80} onChange={(e) => (setName(e.target.value), (app.current.name = e.target.value))} onBlur={() => names.length && keep()} onKeyDown={(e) => e.key === "Enter" && e.target.blur()} />
        <button className="btn plain" title="New app" aria-label="New app" disabled={!names.length} onClick={startNew}><Plus /> <span>New</span></button>
        <button className="btn plain" title="Save (Ctrl + S)" aria-label="Save" disabled={!names.length} onClick={() => save()}><Save /> <span>Save</span></button>
        <button ref={appsBtn} className="btn plain" title="Your apps" aria-label="Your apps" onClick={() => setShowApps(true)}><FillFolder {...inside} /> <span>Apps</span></button>
        <span className="space" />
        {withServer && <button className="btn" title="Run (Ctrl + Enter)" onClick={() => run()}><Play size={16} /> Run</button>}
        <button ref={publishBtn} className="btn gold" disabled={!names.length} onClick={publish}><Plane size={17} /> Publish</button>
        <button className="btn plain" aria-label="Ask AI" title="Ask AI" aria-expanded={showAi} onClick={() => setShowAi(!showAi)}><Chat /> <span>Ask AI</span></button>
        <span className="rule" />
        <ThemeButton /><Account />
      </div>
      {!names.length ? <Start onPick={(t) => use({ files: t.files, open: t.open })} /> : (
        <div className="floor web studio" style={{ "--split": `${split}%` }}>
          <section className="tree-code">
            <nav className="tree" aria-label="Files of the app">
              <header><b>Files</b><button className="icon-btn" aria-label="New file" title="New file" onClick={addFile}><Plus size={17} /></button></header>
              <ul>{rows.map((r) => (r.folder ? <li key={r.folder} className="dir" style={{ "--deep": r.deep }}><Folder size={15} />{r.name}</li> : (
                <li key={r.file} className={r.file === active ? "on" : ""} style={{ "--deep": r.deep }}><button aria-current={r.file === active ? "true" : undefined} title={r.file} onClick={() => r.file !== active && open(r.file)}>{r.name}</button>
                  {r.file === active && <span><button className="icon-btn" aria-label={`Rename ${r.name}`} title="Rename" onClick={() => renameFile(r.file)}><Pen size={14} /></button><button className="icon-btn" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => removeFile(r.file)}><Trash size={14} /></button></span>}</li>)))}</ul>
              <select className="input pick-file" aria-label="File" value={active ?? ""} onChange={(e) => open(e.target.value)}>{names.map((n) => <option key={n}>{n}</option>)}</select>
            </nav>
            <div className="web-code" ref={setHolder} />
          </section>
          <Split value={split} onChange={setSplit} label="Resize the preview" />
          <section className="show" ref={pane} aria-label="Result">
            <header>
              <div className="side-tabs" role="tablist">{tabs.map(([id, title]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{title}{id === "log" && address && <i className={status} />}</button>)}</div>
              <button className="icon-btn" aria-label={withServer ? "Restart the server" : "Reload the preview"} title={withServer ? "Restart" : "Reload"} onClick={(e) => { withServer ? run(true) : refresh(); if (!calm) gsap.fromTo(e.currentTarget.firstChild, { rotate: 0 }, { rotate: 360, duration: 0.7, ease: "power3.out" }); }}><Refresh size={17} /></button>
              <button className="icon-btn" aria-label="Preview on the whole screen" title="Whole screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : pane.current.requestFullscreen?.())}><Expand size={17} /></button>
            </header>
            <div className="side">
              <div className="side-page" hidden={tab !== "page"}>
                {withServer ? (running ? <iframe ref={inner} title="Your app" src={address} /> : (
                  <div className="rest">{address || busy.current || status === "preparing" ? <Progress status={status} error={server.error} onLog={() => setTab("log")} /> : <><b>{withClient ? "Page, server and database" : "Server and database"}</b><p>Press Run to start them. Your app gets a database of its own.</p><button className="btn gold" onClick={() => run()}><Play size={16} /> Run</button></>}</div>)) : <PreviewFrame ref={frame} own onNavigate={() => {}} />}
                {working && <p className="work-note" role="status">{working}</p>}
                {problem && <p className="frame-error" role="status"><Alert size={16} /><span>{problem}</span><button className="icon-btn" aria-label="Hide this message" onClick={() => setProblem("")}><Close size={15} /></button></p>}
              </div>
              {tab === "log" && <Log server={server} />}
              {tab === "data" && <Data id={app.current.id} running={running} />}
              {tab === "settings" && <Settings id={app.current.id} onChanged={() => setAddress(null)} onRefused={refused} />}
            </div>
          </section>
          <AiPanel open={showAi} onClose={() => setShowAi(false)} mode="studio" hint="Ask about your app, or describe a change. Its files are sent along with the question."
            getContext={() => Object.entries(files).map(([f, t]) => `--- ${f}${f === activeRef.current ? " (open)" : ""} ---\n${t}`).join("\n\n")}
            onUse={(text, lang, file) => {
              if (NAME.test(file) && files[file] === undefined) {
                files[file] = text;
                list();
                open(file);
                changed();
                return toast(`${file} is added.`);
              }
              const kind = { javascript: "js", js: "js", jsx: "jsx", python: "py", py: "py", css: "css", html: "html", json: "json" }[lang];
              if (files[file] === undefined && kind && !activeRef.current.endsWith(`.${kind}`)) return toast(`Open the .${kind} file this belongs to, then press the button again.`, true);
              if (files[file] !== undefined && file !== activeRef.current) open(file);
              replaceAll(view.current, text);
              toast(`The code is in ${activeRef.current}. Ctrl + Z brings yours back.`);
              return undefined;
            }} />
        </div>
      )}
      <SaveFolder ref={folder} />
      <PublishPlane ref={plane} />
      <SavedDialog anchor={appsBtn} onCount={shelf.count} kind="apps" back="/studio" open={showApps} onClose={() => setShowApps(false)} onOpen={(a) => (use(a), setShowApps(false))}
        onGone={(id) => id === app.current.id && ((app.current.id = null), setAddress(null), keep())} onRenamed={(id, title) => id === app.current.id && ((app.current.name = title), setName(title), keep())} />
      <Dialog open={Boolean(permission)} onClose={() => setPermission(null)} label="Approval">{permission && <Approval now={permission} onChange={setPermission} />}</Dialog>
    </main>
  );
}

function Start({ onPick }) {
  const list = useRef(null);
  useEffect(() => {
    if (calm) return undefined;
    const t = gsap.from(list.current.children, { opacity: 0, y: 40, duration: 0.7, stagger: 0.07, ease: "power3.out", clearProps: "all" });
    return () => void t.revert();
  }, []);
  return (
    <div className="floor start"><div className="start-in">
      <h2>What do you want to build?</h2>
      <p>Every folder holds a finished example. Open one and make it yours.</p>
      <ul ref={list}>{TEMPLATES.map((t) => <li key={t.id}><button onClick={() => onPick(t)}><BigFolder size={0.72} sheets={t.parts.length}><span className="parts">{t.parts.map((p) => <i key={p}>{p}</i>)}</span></BigFolder><b>{t.name}</b><span>{t.about}</span></button></li>)}</ul>
    </div></div>
  );
}

function Progress({ status, error, onLog }) {
  const order = ["preparing", "installing", "starting", "ready"];
  const at = order.indexOf(status);
  if (status === "failed") return <><b>The server did not start</b><p>{error}</p><button className="btn" onClick={onLog}>Open the log</button></>;
  return <><div className="bars" aria-hidden="true">{order.slice(0, 3).map((s, i) => <i key={s} className={i < at ? "full" : i === at ? "now" : ""} />)}</div><b role="status">{STEPS[status]}</b></>;
}

function Log({ server }) {
  const box = useRef(null);
  useEffect(() => {
    const b = box.current;
    if (b && b.scrollHeight - b.scrollTop - b.clientHeight < 140) b.scrollTop = b.scrollHeight;
  }, [server.lines]);
  return <div className="log" ref={box} tabIndex={0} aria-label="Log of the server">{server.lines.length ? server.lines.map((l) => <p key={l.n} className={l.kind}>{l.text}</p>) : <p className="note">Press Run. What your server prints appears here.</p>}</div>;
}

function Data({ id, running }) {
  const [data, setData] = useState(null);
  const [wanted, setWanted] = useState("");
  const load = useCallback(() => (id ? api(`/api/apps/${id}/data?collection=${encodeURIComponent(wanted)}`).then(setData).catch((e) => toast(e.message, true)) : undefined), [id, wanted]);
  useEffect(() => {
    load();
    const t = running ? setInterval(load, 4000) : 0;
    return () => clearInterval(t);
  }, [load, running]);
  if (!id || !data?.lists.length) return <div className="rest"><b>Nothing stored yet</b><p>What your server writes to MONGODB_URI appears here. The try-out and the published app share this database.</p></div>;
  return (
    <div className="data">
      <div className="data-top"><div className="side-tabs">{data.lists.map((l) => <button key={l.name} aria-pressed={l.name === data.shown} onClick={() => setWanted(l.name)}>{l.name} <small>{l.count}</small></button>)}</div>
        <button className="icon-btn" aria-label={`Empty ${data.shown}`} title={`Empty ${data.shown}`} onClick={async () => {
          if (!(await ask({ title: `Empty ${data.shown}?`, text: "The published app uses the same database. Its entries cannot be brought back.", yes: "Empty", bad: true }))) return;
          await api(`/api/apps/${id}/data/${encodeURIComponent(data.shown)}`, { method: "DELETE" }).catch((e) => toast(e.message, true));
          load();
        }}><Trash size={16} /></button></div>
      <div className="docs">{data.documents.map((d, i) => <pre key={String(d._id ?? i)}>{JSON.stringify(d, null, 2)}</pre>)}{!data.documents.length && <p className="empty">This list is empty.</p>}</div>
    </div>
  );
}

/** The app's data can live in a MongoDB that belongs to the visitor */
function OwnDatabase({ id, own, onDone, onRefused }) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const connect = async (e) => {
    e.preventDefault();
    if (!address.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const a = await api(`/api/apps/${id}/database`, { method: "PUT", body: { address } });
      setAddress("");
      onDone(a);
      toast(a.copied === null ? "Connected. It already holds data, so what is in our database was not moved." : a.copied ? `Connected. ${a.copied === 1 ? "1 entry" : `${a.copied} entries`} moved to your database.` : "Connected. The app uses your database from the next start.");
    } catch (x) {
      if (x.data?.permission) onRefused(x);
      else setError(x.message);
    }
    setBusy(false);
  };
  const back = async () => {
    if (!(await ask({ title: "Use the CodeStream database again?", text: "Your own database keeps its data, but the app no longer sees it.", yes: "Switch back" }))) return;
    api(`/api/apps/${id}/database`, { method: "DELETE" }).then((a) => (onDone(a), toast("The app uses our database from the next start."))).catch((x) => toast(x.message, true));
  };
  if (own) return <><h3>Your own database</h3><p>This app keeps its data in <b>{own.database}</b> at <b>{own.host}</b>. Your code does not change: the address is in MONGODB_URI.</p><button className="btn" onClick={back}>Use the CodeStream database</button></>;
  return (
    <><h3>Your own database</h3><p>Keep the data of this app in your own MongoDB, for example a free one at MongoDB Atlas. What the app has stored so far moves there and is deleted here.</p>
      <form className="own-db" onSubmit={connect}>
        <input className="input" type="password" autoComplete="new-password" aria-label="Address of your MongoDB" aria-invalid={Boolean(error)} placeholder="mongodb+srv://name:password@cluster.mongodb.net" value={address} onChange={(e) => (setAddress(e.target.value), setError(""))} /><button className="btn" disabled={busy}>{busy ? "Testing" : "Connect"}</button>
      </form>
      {error && <p className="note bad" role="alert">{error}</p>}
      <p><Link className="link" to="/help?topic=app-own-database" target="_blank">How to get the address</Link></p></>
  );
}

function Settings({ id, onChanged, onRefused }) {
  const [names, setNames] = useState(null);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [live, setLive] = useState(null);
  const [own, setOwn] = useState(null);
  const take = (a) => (setNames(a.envNames), setLive(a.live), setOwn(a.ownDb));
  useEffect(() => void (id && api(`/api/apps/${id}`).then(take).catch((e) => toast(e.message, true))), [id]);
  if (!id) return <div className="rest"><b>Save or run the app first</b><p>Then you can add keys and passwords here that your code reads, without writing them into the files.</p></div>;
  const send = (env) => api(`/api/apps/${id}`, { method: "PUT", body: { env } }).then((a) => (take(a), onChanged(), toast("Saved. It counts from the next start."), true)).catch((e) => toast(e.message, true));
  return (
    <div className="keys">
      <h3>Keys and passwords</h3><p>Your code reads them as process.env.NAME or os.environ["NAME"]. They are stored encrypted, and this page never shows them again.</p>
      <ul>{names?.map((n) => <li key={n}><code>{n}</code><span>hidden</span><button className="icon-btn" aria-label={`Delete ${n}`} title="Delete" onClick={() => send({ name: n, value: null })}><Trash size={16} /></button></li>)}</ul>
      <form onSubmit={async (e) => { e.preventDefault(); if (key && (await send({ name: key.trim(), value }))) (setKey(""), setValue("")); }}>
        <input className="input" aria-label="Name" placeholder="NAME" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" /><input className="input" aria-label="Value" placeholder="Value" type="password" autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} /><button className="btn">Add</button>
      </form>
      {names && <OwnDatabase id={id} own={own} onDone={(a) => (take(a), onChanged())} onRefused={onRefused} />}
      {live && <><h3>Published</h3><p><a className="link" href={live.url} target="_blank" rel="noreferrer">{live.url}</a></p><button className="btn bad" onClick={async () => {
        if (!(await ask({ title: "Take the app offline?", text: "Its link stops working until you publish again. The database stays.", yes: "Take offline", bad: true }))) return;
        api(`/api/apps/${id}/unpublish`, { method: "POST" }).then((a) => (take(a), toast("The app is offline."))).catch((e) => toast(e.message, true));
      }}>Take offline</button></>}
      <h3>Good to know</h3><p>A backend sleeps after 10 quiet minutes and wakes with the next visit. In our database each app can store 25 MB. Files your server writes are lost when it sleeps, so keep everything in the database.</p>
    </div>
  );
}

function Approval({ now, onChange }) {
  const [note, setNote] = useState("");
  if (now === "asked") return <><h2>Your request was sent</h2><p>Backends run on our own server, so a person looks at every request. Until then you can write and save your app, and publish apps that only have a page.</p></>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); api("/api/apps/permission", { method: "POST", body: { note } }).then(({ permission }) => onChange(permission)).catch((x) => toast(x.message, true)); }}>
      <h2>{now === "no" ? "Running backends is switched off for you" : "Running a backend needs approval"}</h2><p>Backends run on our own server, so a person looks at every request. Apps that only have a page can be published right away.</p>
      <div className="field"><label htmlFor="why">What are you building? <span className="hint">optional</span></label><input id="why" className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="row"><button className="btn gold">Ask for approval</button></div>
    </form>
  );
}
