import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { paint } from "../lib/paint";
import { ScrollTrigger, calm, gsap } from "../lib/scroll";
import { useReveal } from "../lib/useReveal";
import Stage from "../ui/Stage";
import { Arrow, Copy, Play, Share, Tick } from "../ui/icons";
import "./Features.css";

const LOOP = `total = 0
for price in [120, 80, 45]:
    total += price
print("Total:", total)`;

function Write({ p }) {
  const n = Math.round(Math.min(1, p / 0.8) * LOOP.length);
  const text = LOOP.slice(0, n);
  const typing = text.slice(text.lastIndexOf("\n") + 1).trim();
  const help = p < 0.8 && /^(pr|pri|prin)$/.test(typing) ? ["print", "price", "property"] : p < 0.8 && /^(f|fo)$/.test(typing) ? ["for", "format", "float"] : null;
  return (
    <div className="demo"><header><b>prices.py</b><span>Python</span></header>
      <pre><code>{text.split("\n").map((line, i, all) => <span className="row" key={i}>{paint(line)}{i === all.length - 1 && <i className="caret">{help && <span className="help">{help.map((h, j) => <span key={h} className={j ? "" : "on"}>{h}</span>)}</span>}</i>}{"\n"}</span>)}</code></pre></div>
  );
}
function Run({ p }) {
  const at = (n) => (p > n ? " in" : "");
  const name = "Meera".slice(0, Math.max(0, Math.round(((p - 0.3) / 0.2) * 5)));
  return (
    <div className="demo"><header><b>Terminal</b><span className={`press${p > 0.06 && p < 0.14 ? " down" : ""}`}><Play size={14} /> Run</span></header>
      <div className="talk-lines"><p className={at(0.14)}>What is your name? <em>{name}</em>{p > 0.14 && p < 0.55 && <i className="caret" />}</p><p className={at(0.56)}>Hello, Meera!</p><p className={at(0.64)}>You are visitor number 42.</p><p className={`end${at(0.74)}`}><Tick size={16} /> Finished</p></div>
      <footer>{["C", "C++", "Java", "Python"].map((l, i) => <span key={l} className={p > 0.76 + i * 0.05 ? "lit" : ""}>{l}</span>)}</footer></div>
  );
}
const TAG = '<h1>Tea house</h1>\n<p>Open until nine.</p>\n<button>Book a table</button>';
function Build({ p }) {
  const n = Math.round(Math.min(1, p / 0.6) * TAG.length);
  const has = (word) => TAG.slice(0, n).includes(word);
  return (
    <div className="demo halves"><div><header><b>index.html</b></header><pre><code>{paint(TAG.slice(0, n), "html")}<i className="caret" /></code></pre></div>
      <div className={`result${p > 0.7 ? " styled" : ""}`}><span className={`r1${has("</h1>") ? " in" : ""}`}>Tea house</span><span className={`r2${has("</p>") ? " in" : ""}`}>Open until nine.</span><span className={`r3${has("</button>") ? " in" : ""}`}>Book a table</span></div></div>
  );
}
function Send({ p }) {
  const go = Math.max(0, Math.min(1, (p - 0.3) / 0.35));
  return (
    <div className="demo send"><div className="mine"><header><b>Saved programs</b></header>{["prices.py", "Main.java", "sort.cpp"].map((f, i) => <p key={f} className={!i && p > 0.12 ? "on" : ""}>{f}{!i && <Share size={16} />}</p>)}</div>
      <span className="chain" style={{ left: `${24 + go * 34}%`, top: `${54 - Math.sin(go * Math.PI) * 34}%`, opacity: p > 0.2 && p < 0.72 ? 1 : 0, transform: `rotate(${-8 + go * 14}deg)` }}><Copy size={15} /> Link</span>
      <div className={`theirs${p > 0.66 ? " in" : ""}`}><b>prices.py</b><i /><i /><i /><i /><span>Open in the editor</span></div></div>
  );
}

const STORIES = [
  ["Write", "The editor knows your language", "It suggests words as you type, closes brackets, and marks mistakes in the line where they are. C, C++, Java and Python each start with an example.", Write],
  ["Run", "Your program answers back", "Press Run and it is compiled and started on the server. When it asks something, type the answer in the terminal, as you would at your own desk.", Run],
  ["Build", "See the page while you make it", "The web playground shows your HTML, CSS and JavaScript as a finished page after every change. Add more pages, pictures and fonts, then publish it under its own link.", Build],
  ["Share", "Send a link, not a screenshot", "Anyone with the link can read your program, copy it, or open it in the editor and run it. They do not need an account.", Send],
];

const PLAY = 5; // seconds a story takes to play

function Stories() {
  const root = useRef(null);
  const words = useRef([]);
  const [now, setNow] = useState([0, 0]); // which story, and how far it has played
  const [mark, setMark] = useState(0);
  const him = useRef({ tall: 0.72, floor: 0.95, present: 1, face: -0.25, side: 1 }).current;
  useLayoutEffect(() => {
    const phone = () => window.innerWidth < 820;
    // He stands on the side the words are not on
    const stand = (i) => {
      const left = i % 2 === 1;
      const w = root.current.offsetWidth;
      him.at = phone() ? w * (left ? 0.26 : 0.74) : w / 2 + (left ? -1 : 1) * Math.min(w * 0.33, 480);
      him.side = left ? -1 : 1;
      him.face = left ? 0.25 : -0.25;
      him.look = left ? 16 : -16;
      him.tall = phone() ? 0.36 : 0.74;
      him.floor = phone() ? 0.985 : 0.95;
    };
    stand(0);
    if (calm) return undefined;

    // Scrolling only says which story is wanted. The words leave as he sets off, and the next
    // ones come when he has arrived and his hand goes up.
    let wanted = 0;
    let shown = 0;
    let phase = "here"; // here, leaving, walking
    let since = 0; // when he set off
    let seen = 0; // when he was last drawn: without him the words do not wait
    let play = null;
    const start = (i) => {
      const p = { v: 0 };
      play?.kill();
      play = gsap.to(p, { v: 1, duration: PLAY, ease: "none", delay: 0.25, onUpdate: () => setNow([i, Math.round(p.v * 250) / 250]) });
    };
    const arrive = () => {
      phase = "here";
      shown = wanted;
      const el = words.current[shown];
      setNow([shown, 0]);
      gsap.fromTo(el, { autoAlpha: 0, y: 22 }, { autoAlpha: 1, y: 0, duration: 0.7, ease: "power2.out", overwrite: true, onComplete: () => phase === "here" && wanted !== shown && leave() });
      start(shown);
    };
    const set = () => {
      phase = "walking";
      since = performance.now();
      stand(wanted);
      him.present = 0;
    };
    const leave = () => {
      phase = "leaving";
      play?.kill();
      him.present = 0; // first the hand goes down
      const el = words.current[shown];
      gsap.to(el, { autoAlpha: 0, y: -18, duration: 0.45, ease: "power1.in", overwrite: true });
      gsap.delayedCall(0.3, () => phase === "leaving" && set());
    };
    him.onAt = (x, walking, hand) => {
      seen = performance.now();
      if (phase !== "walking" || seen - since < 180) return;
      if (Math.abs(x - him.at) < 14 && walking < 0.25) him.present = 1;
      if (him.present && hand > 0.35) arrive();
    };
    const ctx = gsap.context(() => {
      gsap.set(words.current.slice(1), { autoAlpha: 0 });
      ScrollTrigger.create({
        trigger: root.current, start: "top top", end: "bottom bottom", onRefresh: () => stand(phase === "walking" ? wanted : shown),
        onUpdate: ({ progress }) => {
          const i = Math.min(STORIES.length - 1, Math.floor(progress * STORIES.length));
          if (i === wanted) return;
          wanted = i;
          setMark(i);
          if (phase === "here") leave();
          else if (phase === "walking") set();
        },
      });
    }, root);
    const alone = setInterval(() => phase === "walking" && performance.now() - Math.max(seen, since) > 400 && arrive(), 200);
    start(0);
    return () => {
      clearInterval(alone);
      play?.kill();
      him.onAt = null;
      phase = "gone";
      ctx.revert();
    };
  }, [him]);
  return (
    <section className="stories" ref={root}>
      <div className="stories-hold">
        <Stage view="walk" state={him} />
        {STORIES.map(([word, title, text, Demo], i) => (
          <article key={word} ref={(el) => (words.current[i] = el)} className={i % 2 ? "right" : "left"}>
            <div><h2>{title}</h2><p>{text}</p></div>
            <Demo p={calm ? 1 : i === now[0] ? now[1] : 0} />
          </article>
        ))}
        <ol className="steps" aria-hidden="true">{STORIES.map(([word], i) => <li key={word} className={i === mark ? "on" : ""}>{word}</li>)}</ol>
      </div>
    </section>
  );
}

const ALSO = [
  ["Your work, saved", "Programs and web projects stay under your name. Open one on another computer and go on."],
  ["Ask AI", "It reads the code on your screen and explains it, looks for a mistake or writes the next part. You decide what goes into the editor."],
  ["Pictures and fonts", "Drop them into the playground, up to 10 MB each, and use them by name."],
  ["Take it with you", "Download a program as a .c, .cpp, .java or .py file."],
  ["Two ways in", "Sign in with Google, or with an email address that you confirm with a code."],
  ["Light and dark", "One button, on every page. Your choice is remembered."],
];

export default function Features() {
  const page = useReveal();
  useEffect(() => void (document.title = "Features, CodeStream IDE"), []);
  return (
    <>
      <h1 className="sr">What CodeStream can do</h1>
      <Stories />
      <div ref={page} className="wrap">
        <section className="also"><h2 data-rise>And while you work</h2><dl>{ALSO.map(([t, d]) => <div key={t} data-rise><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
        <section className="last" data-rise><h2>Try it with your own code</h2><div className="hero-go"><Link to="/editor" viewTransition className="btn gold">Open the code editor <Arrow className="nudge" /></Link><Link to="/frontend-editor" viewTransition className="btn">Open the web playground</Link></div></section>
      </div>
    </>
  );
}
