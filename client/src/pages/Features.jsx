import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ScrollTrigger, calm, gsap } from "../lib/scroll";
import { useReveal } from "../lib/useReveal";
import Stage from "../ui/Stage";
import { Build, Run, Send, Write } from "../ui/Demos";
import { Arrow } from "../ui/icons";
import "./Features.css";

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
  ["Whole apps", "In the App studio a React page, a Node or Python server and a MongoDB database run together and get one link."],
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
        <section className="last" data-rise><h2>Try it with your own code</h2><div className="hero-go"><Link to="/editor" viewTransition className="btn gold">Open the code editor <Arrow className="nudge" /></Link><Link to="/frontend-editor" viewTransition className="btn">Open the web playground</Link><Link to="/studio" viewTransition className="btn">Open the App studio</Link></div></section>
      </div>
    </>
  );
}
