import { useEffect, useRef, useState } from "react";
import { LANGUAGES } from "../lib/languages";
import { paint } from "../lib/paint";
import { calm, gsap } from "../lib/scroll";
import { BigFolder, FillFolder } from "./Folder";
import { Chat, Copy, Image, Plane, Play, Save, Share, Tick, Trash } from "./icons";
import "./Demos.css";

// Every scene draws itself for a moment p between 0 and 1

const LOOP = `total = 0
for price in [120, 80, 45]:
    total += price
print("Total:", total)`;

export function Write({ p }) {
  const n = Math.round(Math.min(1, p / 0.8) * LOOP.length);
  const text = LOOP.slice(0, n);
  const typing = text.slice(text.lastIndexOf("\n") + 1).trim();
  const help = p < 0.8 && /^(pr|pri|prin)$/.test(typing) ? ["print", "price", "property"] : p < 0.8 && /^(f|fo)$/.test(typing) ? ["for", "format", "float"] : null;
  return (
    <div className="demo"><header><b>prices.py</b><span>Python</span></header>
      <pre><code>{text.split("\n").map((line, i, all) => <span className="row" key={i}>{paint(line)}{i === all.length - 1 && <i className="caret">{help && <span className="help">{help.map((h, j) => <span key={h} className={j ? "" : "on"}>{h}</span>)}</span>}</i>}{"\n"}</span>)}</code></pre></div>
  );
}
export function Run({ p }) {
  const at = (n) => (p > n ? " in" : "");
  const name = "Meera".slice(0, Math.max(0, Math.round(((p - 0.3) / 0.2) * 5)));
  return (
    <div className="demo"><header><b>Terminal</b><span className={`press${p > 0.06 && p < 0.14 ? " down" : ""}`}><Play size={14} /> Run</span></header>
      <div className="talk-lines"><p className={at(0.14)}>What is your name? <em>{name}</em>{p > 0.14 && p < 0.55 && <i className="caret" />}</p><p className={at(0.56)}>Hello, Meera!</p><p className={at(0.64)}>You are visitor number 42.</p><p className={`end${at(0.74)}`}><Tick size={16} /> Finished</p></div>
      <footer>{["C", "C++", "Java", "Python"].map((l, i) => <span key={l} className={p > 0.76 + i * 0.05 ? "lit" : ""}>{l}</span>)}</footer></div>
  );
}
const TAG = '<h1>Tea house</h1>\n<p>Open until nine.</p>\n<button>Book a table</button>';
export function Build({ p }) {
  const n = Math.round(Math.min(1, p / 0.6) * TAG.length);
  const has = (word) => TAG.slice(0, n).includes(word);
  return (
    <div className="demo halves"><div><header><b>index.html</b></header><pre><code>{paint(TAG.slice(0, n), "html")}<i className="caret" /></code></pre></div>
      <div className={`result${p > 0.7 ? " styled" : ""}`}><span className={`r1${has("</h1>") ? " in" : ""}`}>Tea house</span><span className={`r2${has("</p>") ? " in" : ""}`}>Open until nine.</span><span className={`r3${has("</button>") ? " in" : ""}`}>Book a table</span></div></div>
  );
}
export function Send({ p }) {
  const go = Math.max(0, Math.min(1, (p - 0.3) / 0.35));
  return (
    <div className="demo send"><div className="mine"><header><b>Saved programs</b></header>{["prices.py", "Main.java", "sort.cpp"].map((f, i) => <p key={f} className={!i && p > 0.12 ? "on" : ""}>{f}{!i && <Share size={16} />}</p>)}</div>
      <span className="chain" style={{ left: `${24 + go * 34}%`, top: `${54 - Math.sin(go * Math.PI) * 34}%`, opacity: p > 0.2 && p < 0.72 ? 1 : 0, transform: `rotate(${-8 + go * 14}deg)` }}><Copy size={15} /> Link</span>
      <div className={`theirs${p > 0.66 ? " in" : ""}`}><b>prices.py</b><i /><i /><i /><i /><span>Open in the editor</span></div></div>
  );
}

const part = (p, from, to) => Math.max(0, Math.min(1, (p - from) / (to - from)));
const soft = (n) => n * n * (3 - 2 * n);
const typed = (text, n) => text.slice(0, Math.round(n * text.length));
const Done = ({ on, children }) => <span className="d-line" style={{ opacity: on ? 1 : 0 }}><Tick size={18} /> {children}</span>;

function Code({ p }) {
  const n = Math.round(part(p, 0.12, 0.62) * 6);
  return <div className="demo mid"><div className="d-code">{[..."482915"].map((c, i) => <span key={i} className={i < n ? "in" : ""}>{i < n ? c : ""}</span>)}</div><Done on={p > 0.72}>You are in</Done></div>;
}
function Google({ p }) {
  return <div className="demo mid"><span className="btn" style={{ transform: `scale(${p > 0.25 && p < 0.36 ? 0.94 : 1})` }}>Continue with Google</span><Done on={p > 0.55}>Signed in, without a password</Done></div>;
}
function Languages({ p }) {
  const at = part(p, 0.1, 0.24) + part(p, 0.36, 0.5) + part(p, 0.62, 0.76);
  const x = Math.floor(at) + soft(at % 1);
  return <div className="demo mid"><div className="d-tiles"><i style={{ transform: `translateX(${x * 100}%)` }} />{LANGUAGES.map((l, i) => <span key={l.lang} className={Math.round(x) === i ? "now" : ""}><b><img src={l.logo} alt="" /></b>{l.name}</span>)}</div></div>;
}
function Saving({ p }) {
  const go = part(p, 0.5, 0.75);
  return (
    <div className="demo"><header className="tools"><span><Save size={16} /> Save</span><span><FillFolder full={p > 0.74} fills={p > 0.74 ? 1 : 0} /> Saved</span></header>
      <div className="fly" style={{ left: `${50 - soft(go) * 24}%`, top: `${60 - go * go * 50}%`, opacity: p < 0.08 || go === 1 ? 0 : 1, transform: `scale(${1 - soft(go) * 0.86})` }}><BigFolder size={0.62} open={p < 0.44}><span style={{ font: "600 0.8rem var(--code)" }}>{typed("greeting.py", part(p, 0.16, 0.4))}</span></BigFolder></div>
    </div>
  );
}
function Keys({ p }) {
  const [names, says] = p < 0.33 ? [["Ctrl", "Enter"], "Run"] : p < 0.66 ? [["Ctrl", "S"], "Save"] : [["Ctrl", "/"], "Turn a line into a comment"];
  const q = (p * 3) % 1;
  return <div className="demo mid"><div className="d-keys"><kbd className={q > 0.2 && q < 0.7 ? "down" : ""}>{names[0]}</kbd>+<kbd className={q > 0.38 && q < 0.7 ? "down" : ""}>{names[1]}</kbd></div><Done on={q > 0.42 || p === 1}>{says}</Done></div>;
}
function Ask({ p }) {
  return <div className="demo"><div className="d-chat"><p className={p > 0.08 ? "in" : ""}>Find the mistake</p><p className={p > 0.36 ? "in" : ""}><Chat size={16} /> {typed("Line 3 adds before the list is read.", part(p, 0.38, 0.72))}</p><p className={p > 0.8 ? "in" : ""}>Use this code</p></div></div>;
}
function Files({ p }) {
  return (
    <div className="demo"><div className="d-tabs"><span className={p < 0.35 ? "on" : ""}>index.html</span><span>style.css</span><span className={p < 0.35 ? "off" : "on"}>about.html</span></div>
      <pre><code>{paint(p < 0.35 ? '<h1>Tea house</h1>\n<a href="about.html">About</a>' : typed("<h1>About us</h1>\n<p>We opened in spring.</p>", part(p, 0.4, 0.85)), "html")}</code></pre></div>
  );
}
function Assets({ p }) {
  const go = soft(part(p, 0.1, 0.45));
  return <div className="demo"><div className="d-tabs"><span className="on">Images and fonts</span></div><div className={`d-drop${go > 0.8 ? " in" : ""}`}><span className="d-pic" style={{ transform: `translate(${(1 - go) * 170}px, ${(1 - go) * -90}px) rotate(${(1 - go) * 10}deg)`, opacity: Math.min(1, go * 4) }}>{p > 0.55 ? <Tick size={17} /> : <Image size={17} />} photo.png</span></div></div>;
}
function Publish({ p }) {
  const go = soft(part(p, 0.08, 0.5));
  const open = soft(part(p, 0.52, 0.66));
  return (
    <div className="demo"><div className="fly" style={{ left: `${88 - go * 38}%`, top: `${8 + go * 42 + Math.sin(go * Math.PI) * 30}%`, opacity: 1 - open }}><div style={{ width: "fit-content", color: "var(--accent)", transform: `rotate(${-140 + go * 95}deg)` }}><Plane size={54} /></div></div>
      <div className="fly" style={{ top: "50%", opacity: open, transform: `scaleY(${0.2 + open * 0.8})` }}><div className="d-sheet" style={{ width: "max-content" }}><b>Your page is live</b><span>codestream/your-page</span>{p > 0.84 ? <Done on>Copied</Done> : <small>Click the link to copy it</small>}</div></div></div>
  );
}
function Mistake({ p }) {
  const fixed = p > 0.62;
  return <div className="demo"><header><b>sum.c</b></header><pre><code>{paint("int a = 5", "c")}{fixed && <span className="fix">;</span>}{"\n"}{paint('printf("%d", a);', "c")}</code></pre>{fixed ? <p className="why" style={{ color: "var(--accent)" }}>Compiled. The semicolon was missing one line earlier.</p> : <p className="why wrong" style={{ opacity: p > 0.18 ? 1 : 0 }}>line 2: error: expected &lsquo;;&rsquo; before &lsquo;printf&rsquo;</p>}</div>;
}
function Letter({ p }) {
  return <div className="demo mid"><span className="d-field">{typed("••••••••••", part(p, 0.12, 0.55)) || "\u00a0"}</span><Done on={p > 0.7}>Your new password works</Done></div>;
}
function Remove({ p }) {
  const go = part(p, 0.4, 0.75);
  return <div className="demo mid"><div style={{ opacity: 1 - go, transform: `translateY(${go * go * 60}px) scale(${1 - go * 0.5})` }}><BigFolder size={0.6} /></div><span className="d-line" style={{ color: "var(--bad)" }}><Trash size={17} /> {p > 0.75 ? "Everything is deleted" : "Delete account"}</span></div>;
}

const SCENES = { "first-program": Write, account: Code, google: Google, languages: Languages, terminal: Run, save: Saving, share: Send, keys: Keys, ai: Ask, preview: Build, files: Files, assets: Assets, publish: Publish, compile: Mistake, stuck: Run, login: Google, password: Letter, delete: Remove };

/** Plays the scene of a help topic twice and then rests, so it does not disturb the reading. */
export function Scene({ of }) {
  const [p, setP] = useState(calm ? 1 : 0);
  const play = useRef(null);
  useEffect(() => {
    if (calm) return undefined;
    const s = { p: 0 };
    play.current = gsap.to(s, { p: 1, duration: 5, ease: "none", delay: 0.5, repeat: 1, repeatDelay: 1.8, onUpdate: () => setP(Math.round(s.p * 250) / 250) });
    return () => play.current.kill();
  }, []);
  const Demo = SCENES[of];
  return Demo ? <div className="show" aria-hidden="true" onPointerEnter={() => play.current && !play.current.isActive() && play.current.restart()}><Demo p={p} /></div> : null;
}
