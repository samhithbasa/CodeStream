import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { buildPage, findPage } from "../../../shared/build-page.mjs";
import logo from "../assets/logo.webp";
import { basics, replaceAll } from "../lib/codeEditor";
import { calm, gsap } from "../lib/scroll";
import { api, checkSession, getToken, loginPath } from "../lib/session";
import { isDemo, typeText, useDemo } from "../lib/demo";
import { Account, ThemeButton } from "../ui/Bar";
import { ask, toast } from "../ui/feedback";
import { FillFolder } from "../ui/Folder";
import PublishPlane from "../ui/PublishPlane";
import SaveFolder from "../ui/SaveFolder";
import { SavedDialog, useFolder } from "../ui/SavedList";
import AiPanel from "../ui/AiPanel";
import PreviewFrame from "../ui/PreviewFrame";
import Split, { useSplit } from "../ui/Split";
import { Chat, Copy, Expand, Eye, EyeOff, Image, Pen, Plane, Plus, Refresh, Save, Trash } from "../ui/icons";
import "../ui/Work.css";
import "./Playground.css";

const KINDS = { html: () => html(), css: () => css(), js: () => javascript() };
const STARTER = {
  html: { "index.html": `<main>
  <h1>Hello</h1>
  <p>Change anything on the left. This page follows.</p>
  <button onclick="count(this)">Clicked 0 times</button>
</main>
` },
  css: { "style.css": `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: #f4f2f8;
  color: #101115;
}

main { text-align: center; }
h1 { font-size: 56px; margin: 0; }

button {
  padding: 12px 24px;
  border: 0;
  border-radius: 99px;
  background: #c99d54;
  font-size: 16px;
  cursor: pointer;
}
` },
  js: { "script.js": `let clicks = 0;

function count(button) {
  clicks += 1;
  button.textContent = \`Clicked \${clicks} times\`;
}
` },
};
const DEMO_PAGE = `<h1>Hello from CodeStream!</h1>
<p>Built live in the web playground.</p>
<button onclick="this.textContent = 'It works!'">Click me</button>`;
const DEMO_FILES = { html: { "index.html": "" }, css: { "style.css": `body { font-family: system-ui, sans-serif; background: #f4f2f8; color: #101115; padding: 32px; }\nbutton { padding: 10px 20px; border: 0; border-radius: 99px; background: #c99d54; font-size: 16px; }\n` }, js: { "script.js": "" } };
const STORE = "simpleEditorData";

const kindOf = (name) => name.match(/\.(html|css|js)$/)?.[1] ?? null;
const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
/** Every project has at least one file of each kind, also one saved by the first version of the site */
const complete = (files) => ({
  html: Object.keys(files?.html ?? {}).length ? { ...files.html } : { "index.html": "" },
  css: Object.keys(files?.css ?? {}).length ? { ...files.css } : { "style.css": "" },
  js: Object.keys(files?.js ?? {}).length ? { ...files.js } : { "script.js": "" },
});
function firstProject() {
  const kept = isDemo() ? null : read(STORE);
  if (isDemo()) return { files: complete(DEMO_FILES), name: "", id: null, assets: [], active: "index.html" };
  if (!kept) return { files: complete(STARTER), name: "", id: null, assets: read("editorAssets") ?? [], active: "index.html" };
  const files = complete(kept.files ?? { html: { "index.html": kept.html ?? "" }, css: { "style.css": kept.css ?? "" }, js: { "script.js": kept.js ?? "" } });
  const wanted = kept.activeFile?.[kept.activeType];
  return { files, name: kept.name ?? "", id: kept.projectId ?? null, assets: read("editorAssets") ?? [], entry: kept.entryHtmlFile, active: wanted && files[kindOf(wanted)]?.[wanted] !== undefined ? wanted : findPage(files) };
}
const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1000))} KB`);
const fullAddress = (url) => new URL(url, location.origin).href;
const copy = (text, said) => navigator.clipboard.writeText(text).then(() => toast(said), () => toast(text));

export default function Playground() {
  const [first] = useState(firstProject);
  const project = useRef(first); // the text of the files changes with every key, so it lives outside React
  const [tabs, setTabs] = useState(() => Object.values(first.files).flatMap(Object.keys));
  const [active, setActive] = useState(first.active);
  const activeRef = useRef(active);
  const [name, setName] = useState(first.name);
  const [assets, setAssets] = useState(first.assets);
  const [page, setPage] = useState(() => (first.entry && first.files.html[first.entry] !== undefined ? first.entry : findPage(first.files)));
  const pageRef = useRef(page);
  const [seen, setSeen] = useState(() => isDemo() || localStorage.getItem("previewVisible") !== "false");
  const [split, setSplit] = useSplit("codestream-web-split", 50);
  const [showAi, setShowAi] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [inside, shelf] = useFolder("projects");
  const busy = useRef(false);
  const folder = useRef(null);
  const plane = useRef(null);
  const projectsBtn = useRef(null);
  const publishBtn = useRef(null);
  const holder = useRef(null);
  const view = useRef(null);
  const states = useRef(new Map());
  const frame = useRef(null);
  const pane = useRef(null);
  const strip = useRef(null);
  const pill = useRef(null);
  const timers = useRef({});
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const keep = useCallback(() => {
    if (isDemo()) return;
    const { files, name: title, id, assets: pictures } = project.current;
    const activeType = kindOf(activeRef.current) ?? "html";
    try {
      localStorage.setItem(STORE, JSON.stringify({ files, activeType, activeFile: { [activeType]: activeRef.current }, entryHtmlFile: pageRef.current, name: title, projectId: id, timestamp: new Date().toISOString() }));
      localStorage.setItem("editorAssets", JSON.stringify(pictures));
    } catch {
      toast("This browser has no room left to keep a draft. Save the project to keep it.", true);
    }
  }, []);

  const refresh = useCallback(() => {
    clearTimeout(timers.current.page);
    const { files, assets: pictures, name: title } = project.current;
    return frame.current?.show(buildPage({ files, assets: pictures, name: title }, pageRef.current, { origin: location.origin, preview: true })) ?? Promise.resolve(false);
  }, []);

  const changed = useCallback(() => {
    clearTimeout(timers.current.page);
    clearTimeout(timers.current.keep);
    timers.current.page = setTimeout(refresh, 350);
    timers.current.keep = setTimeout(keep, 500);
  }, [keep, refresh]);

  const actions = useRef({});
  const stateFor = useCallback((file) => {
    if (states.current.has(file)) return states.current.get(file);
    const kind = kindOf(file);
    const made = EditorState.create({
      doc: project.current.files[kind][file],
      extensions: [
        Prec.highest(keymap.of([{ key: "Mod-s", run: () => (actions.current.save(), true) }, { key: "Mod-Enter", run: () => (actions.current.refresh(), true) }])),
        basics, KINDS[kind](), EditorView.contentAttributes.of({ "aria-label": `Code of ${file}` }),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          project.current.files[kind][activeRef.current] = u.state.doc.toString();
          actions.current.changed();
        }),
        // Ctrl or Cmd + click on a file name or a function goes to it
        EditorView.domEventHandlers({
          mousedown(e, v) {
            if (!(e.ctrlKey || e.metaKey) || e.button) return false;
            const at = v.posAtCoords({ x: e.clientX, y: e.clientY });
            if (at === null) return false;
            const line = v.state.doc.lineAt(at);
            const word = [...line.text.matchAll(/[\w$./-]+/g)].find((m) => m.index <= at - line.from && m.index + m[0].length >= at - line.from)?.[0];
            return word ? actions.current.follow(word) : false;
          },
        }),
      ],
    });
    states.current.set(file, made);
    return made;
  }, []);

  const open = useCallback((file) => {
    const v = view.current;
    if (kindOf(activeRef.current) && states.current.has(activeRef.current)) states.current.set(activeRef.current, v.state);
    activeRef.current = file;
    setActive(file);
    if (kindOf(file)) v.setState(stateFor(file));
    if (kindOf(file) === "html" && pageRef.current !== file) {
      pageRef.current = file;
      setPage(file);
      refresh();
    }
  }, [refresh, stateFor]);

  const use = useCallback((next, { quiet } = {}) => {
    project.current = { files: complete(next.files), name: next.name ?? "", id: next.id ?? null, assets: next.assets ?? [] };
    const start = findPage(project.current.files);
    states.current.clear();
    setTabs(Object.values(project.current.files).flatMap(Object.keys));
    setName(project.current.name);
    setAssets(project.current.assets);
    pageRef.current = start;
    setPage(start);
    activeRef.current = start;
    setActive(start);
    view.current.setState(stateFor(start));
    refresh();
    keep();
    if (!quiet) toast(`${project.current.name || "The project"} is open.`);
  }, [keep, refresh, stateFor]);

  const store = useCallback(async (title, after) => {
    project.current.name = title;
    setName(title);
    keep();
    if (!getToken()) {
      sessionStorage.setItem("pendingWeb", after);
      navigate(loginPath("/frontend-editor"), { viewTransition: true });
      return null;
    }
    const { files, assets: pictures, id } = project.current;
    const saved = await api("/api/frontend/save", { method: "POST", body: { name: title, files, assets: pictures, id } });
    project.current.id = saved.projectId;
    keep();
    return saved;
  }, [keep, navigate]);

  const save = useCallback((auto = false) => folder.current.save({
    what: "project", name: project.current.name.trim(), auto, target: () => projectsBtn.current.querySelector("svg"), landed: shelf.landed,
    store: async (title) => ((await store(title, "save")) ? title : false),
  }), [shelf, store]);

  const publish = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const title = project.current.name.trim() || (await ask({ title: "Publish this project", field: "Name", yes: "Publish" }));
    if (title && !getToken()) await store(title, "publish");
    else if (title) {
      const address = store(title, "publish").then((saved) => (shelf.landed(), saved.shareUrl));
      address.catch(() => {}); // the plane tells what went wrong
      await plane.current.fly(publishBtn.current.querySelector("svg"), address);
    }
    busy.current = false;
  }, [shelf, store]);

  const checkName = (text, now) => {
    if (!/^[\w][\w.-]*\.(html|css|js)$/.test(text)) return "Use a name such as about.html, theme.css or menu.js, without spaces.";
    if (now && kindOf(text) !== kindOf(now)) return `Keep the ending .${kindOf(now)}.`;
    return text !== now && tabs.includes(text) ? "There is already a file with this name." : "";
  };
  const addFile = async () => {
    const file = await ask({ title: "New file", text: "The ending decides what it is: .html, .css or .js", field: "File name", yes: "Add", check: (t) => checkName(t) });
    if (!file) return;
    project.current.files[kindOf(file)][file] = "";
    setTabs(Object.values(project.current.files).flatMap(Object.keys));
    open(file);
    changed();
    view.current.focus();
  };
  const renameFile = async (file) => {
    const next = await ask({ title: `Rename ${file}`, text: "Links to the old name in your code stay as they are.", field: "File name", value: file, yes: "Rename", check: (t) => checkName(t, file) });
    if (!next || next === file) return;
    const kind = kindOf(file);
    project.current.files[kind] = Object.fromEntries(Object.entries(project.current.files[kind]).map(([k, v]) => [k === file ? next : k, v]));
    states.current.set(next, view.current.state);
    states.current.delete(file);
    activeRef.current = next;
    setActive(next);
    if (pageRef.current === file) (pageRef.current = next, setPage(next));
    setTabs(Object.values(project.current.files).flatMap(Object.keys));
    changed();
  };
  const removeFile = async (file) => {
    const kind = kindOf(file);
    const rest = Object.keys(project.current.files[kind]).filter((f) => f !== file);
    if (!rest.length) return toast(`A project keeps at least one .${kind} file. You can empty it instead.`, true);
    if (!(await ask({ title: `Delete ${file}?`, text: "Its code cannot be brought back.", yes: "Delete", bad: true }))) return undefined;
    delete project.current.files[kind][file];
    if (pageRef.current === file) (pageRef.current = rest[0], setPage(rest[0]));
    open(rest[0]);
    states.current.delete(file);
    setTabs(Object.values(project.current.files).flatMap(Object.keys));
    return changed();
  };

  actions.current = {
    changed, refresh, save, publish,
    follow(word) {
      const file = word.replace(/^\.?\//, "");
      if (tabs.includes(file) && file !== activeRef.current) return open(file), true;
      if (assets.some((a) => a.filename === file)) return open("assets"), true;
      if (!/^[A-Za-z_$][\w$]*$/.test(word)) return false;
      const name$ = word.replace(/\$/g, "\\$");
      const made = new RegExp(`(?:function\\s*\\*?\\s+|(?:const|let|var)\\s+)${name$}(?![\\w$])`);
      for (const [js, text] of Object.entries(project.current.files.js)) {
        const at = text.search(made);
        if (at < 0) continue;
        if (js !== activeRef.current) open(js);
        view.current.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
        view.current.focus();
        return true;
      }
      return false;
    },
  };

  useEffect(() => {
    document.title = "Web playground, CodeStream IDE";
    const v = new EditorView({ parent: holder.current, state: stateFor(activeRef.current) });
    view.current = v;
    refresh();
    const keys = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s" && !e.defaultPrevented) (e.preventDefault(), actions.current.save());
    };
    const t = timers.current;
    window.addEventListener("keydown", keys);
    window.addEventListener("pagehide", keep);
    return () => {
      clearTimeout(t.page);
      clearTimeout(t.keep);
      keep();
      window.removeEventListener("keydown", keys);
      window.removeEventListener("pagehide", keep);
      v.destroy();
    };
  }, [keep, refresh, stateFor]);

  useEffect(() => {
    const id = params.get("open");
    const waiting = sessionStorage.getItem("pendingWeb");
    if (id) {
      api(`/api/frontend/project/${encodeURIComponent(id)}`).then((p) => use(p)).catch((e) => toast(e.message, true));
      setParams({}, { replace: true });
    } else if (waiting && getToken()) {
      sessionStorage.removeItem("pendingWeb");
      checkSession().then((user) => user && (waiting === "publish" ? actions.current.publish() : actions.current.save(true)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const on = strip.current?.querySelector('[aria-selected="true"]');
    if (!on) return;
    gsap.to(pill.current, { x: on.offsetLeft, width: on.offsetWidth, duration: calm ? 0 : 0.6, ease: "elastic.out(1, 0.9)", overwrite: true });
    const s = strip.current;
    if (on.offsetLeft < s.scrollLeft || on.offsetLeft + on.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollTo({ left: on.offsetLeft - 40, behavior: calm ? "auto" : "smooth" });
  }, [active, tabs, assets.length]);

  const togglePreview = () => {
    localStorage.setItem("previewVisible", String(!seen));
    setSeen(!seen);
  };
  const follow = (file) => {
    const next = findPage(project.current.files, file);
    if (next) open(next);
    else toast(`There is no page called ${file} in this project.`, true);
  };

  const demo = useRef({});
  demo.current = {
    async type() {
      open("index.html");
      await typeText(DEMO_PAGE, (text) => replaceAll(view.current, text));
    },
    run: () => (setSeen(true), refresh()),
  };
  useDemo(demo);

  const onAssets = active === "assets";
  const setPictures = (next) => {
    project.current.assets = next;
    setAssets(next);
    refresh();
    keep();
  };
  return (
    <main className="work">
      <h1 className="sr">Web playground</h1>
      <div className="tools">
        <Link to="/" viewTransition className="home" aria-label="CodeStream home"><img src={logo} alt="" width="34" height="34" /></Link>
        <input className="name" aria-label="Name of this project" placeholder="Untitled project" value={name} maxLength={80} onChange={(e) => (setName(e.target.value), (project.current.name = e.target.value))} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && e.target.blur()} />
        <button className="btn plain" title="Save (Ctrl + S)" aria-label="Save" onClick={() => save()}><Save /> <span>Save</span></button>
        <button ref={projectsBtn} className="btn plain" title="Your projects" aria-label="Your projects" onClick={() => setShowProjects(true)}><FillFolder {...inside} /> <span>Projects</span></button>
        <span className="space" />
        <button ref={publishBtn} className="btn gold" onClick={publish}><Plane size={17} /> Publish</button>
        <button className="btn plain" aria-label={seen ? "Hide the preview" : "Show the preview"} title={seen ? "Hide the preview" : "Show the preview"} onClick={togglePreview}>{seen ? <EyeOff /> : <Eye />} <span>Preview</span></button>
        <button className="btn plain" aria-label="Ask AI" title="Ask AI" aria-expanded={showAi} onClick={() => setShowAi(!showAi)}><Chat /> <span>Ask AI</span></button>
        <span className="rule" />
        <ThemeButton /><Account />
      </div>
      <div className={`floor web${seen ? "" : " alone"}`} style={{ "--split": `${split}%` }}>
        <section className="files">
          <div className="strip">
            <div className="strip-tabs" ref={strip} role="tablist" aria-label="Files of the project">
              <i ref={pill} />
              {tabs.map((f) => <button key={f} role="tab" aria-selected={f === active} onClick={() => f !== active && open(f)}>{f}</button>)}
              <button role="tab" aria-selected={onAssets} onClick={() => !onAssets && open("assets")}><Image size={16} /> Images and fonts{assets.length ? ` (${assets.length})` : ""}</button>
            </div>
            <button className="icon-btn" aria-label="New file" title="New file" onClick={addFile}><Plus /></button>
            {!onAssets && <><button className="icon-btn" aria-label={`Rename ${active}`} title="Rename file" onClick={() => renameFile(active)}><Pen size={17} /></button><button className="icon-btn" aria-label={`Delete ${active}`} title="Delete file" onClick={() => removeFile(active)}><Trash size={17} /></button></>}
          </div>
          <div className="web-code" ref={holder} hidden={onAssets} />
          {onAssets && <Assets list={assets} onChange={setPictures} />}
        </section>
        {seen && <Split value={split} onChange={setSplit} label="Resize the preview" />}
        <section className="show" ref={pane} hidden={!seen} aria-label="Preview">
          <header><span>{page}</span>
            <button className="icon-btn" aria-label="Reload the preview" title="Reload (Ctrl + Enter)" onClick={(e) => { refresh(); if (!calm) gsap.fromTo(e.currentTarget.firstChild, { rotate: 0 }, { rotate: 360, duration: 0.7, ease: "power3.out" }); }}><Refresh size={17} /></button>
            <button className="icon-btn" aria-label="Preview on the whole screen" title="Whole screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : pane.current.requestFullscreen?.())}><Expand size={17} /></button>
          </header>
          <PreviewFrame ref={frame} onNavigate={follow} />
        </section>
        <AiPanel open={showAi} onClose={() => setShowAi(false)} mode="frontend" hint="Describe a page or a change, or attach a picture of a design. Your HTML, CSS and JavaScript are sent along with the question."
          getContext={() => Object.values(project.current.files).flatMap((g) => Object.entries(g).map(([f, t]) => `--- ${f} ---\n${t}`)).join("\n\n")}
          onUse={(text, lang, file) => {
            const kind = { html: "html", css: "css", js: "js", javascript: "js" }[lang] ?? kindOf(activeRef.current) ?? "html";
            const named = file.split("/").pop();
            if (kindOf(named) && Object.hasOwn(project.current.files[kindOf(named)], named)) named !== activeRef.current && open(named);
            else if (kindOf(activeRef.current) !== kind) open(kind === "html" ? pageRef.current : Object.keys(project.current.files[kind])[0]);
            replaceAll(view.current, text);
            toast(`The code is in ${activeRef.current}. Ctrl + Z brings yours back.`);
          }} />
      </div>
      <SaveFolder ref={folder} />
      <PublishPlane ref={plane} />
      <SavedDialog anchor={projectsBtn} onCount={shelf.count} kind="projects" back="/frontend-editor" open={showProjects} onClose={() => setShowProjects(false)} onOpen={(p) => (use(p), setShowProjects(false))}
        onGone={(id) => id === project.current.id && ((project.current.id = null), keep())} onRenamed={(id, title) => id === project.current.id && ((project.current.name = title), setName(title), keep())} />
    </main>
  );
}

function Assets({ list, onChange }) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const send = async (files) => {
    if (!files.length || busy) return;
    if (!getToken()) return toast("Sign in to upload images and fonts.", true);
    const form = new FormData();
    [...files].slice(0, 10).forEach((f) => form.append("assets", f));
    setBusy(true);
    try {
      const answer = await fetch("/api/frontend/upload-assets", { method: "POST", headers: { Authorization: `Bearer ${getToken()}` }, body: form });
      const data = await answer.json().catch(() => ({}));
      if (!answer.ok) throw new Error(data.error || "The upload did not work. Please try again.");
      const names = data.assets.map((a) => a.filename);
      onChange([...list.filter((a) => !names.includes(a.filename)), ...data.assets]);
      const left = [...(data.refused ?? []), ...[...files].slice(10).map((f) => f.name)];
      if (left.length) toast(`Not uploaded: ${left.join(", ")}. Images and fonts of up to 10 MB each, ten at a time.`, true);
      else toast(names.length > 1 ? `${names.length} files uploaded.` : `${names[0]} is uploaded.`);
    } catch (error) {
      toast(error.message, true);
    }
    setBusy(false);
    return undefined;
  };
  const remove = async (a) => {
    if (!(await ask({ title: `Delete ${a.filename}?`, text: "Published pages that use it will no longer show it.", yes: "Delete", bad: true }))) return;
    try {
      await api(`/api/frontend/asset/${a.id}`, { method: "DELETE" });
    } catch (error) {
      if (error.status !== 404) return toast(error.message, true);
    }
    onChange(list.filter((x) => x.id !== a.id));
  };
  return (
    <div className="assets">
      <button className={`drop${over ? " over" : ""}${busy ? " busy" : ""}`} onClick={() => input.current.click()} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={(e) => (e.preventDefault(), setOver(false), send(e.dataTransfer.files))}>
        <Image size={28} /><b>{busy ? "Uploading" : "Drop images or fonts here, or choose them"}</b><span>Up to 10 MB each. In your code, use the file's name: src="photo.png"</span>
      </button>
      <input ref={input} type="file" multiple hidden accept="image/*,.woff,.woff2,.ttf,.otf" onChange={(e) => (send(e.target.files), (e.target.value = ""))} />
      <ul className="saved">
        {list.map((a, i) => (
          <li key={a.id} style={{ "--i": Math.min(i, 10) }}>
            {/^image\//.test(a.mimetype) ? <img src={a.url} alt="" loading="lazy" /> : <span className="thumb">Aa</span>}
            <span className="what"><b>{a.filename}</b><span>{size(a.size)}</span></span>
            <button className="icon-btn" aria-label={`Copy the address of ${a.filename}`} title="Copy address" onClick={() => copy(fullAddress(a.url), "Address copied.")}><Copy /></button>
            <button className="icon-btn" aria-label={`Delete ${a.filename}`} title="Delete" onClick={() => remove(a)}><Trash /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}
