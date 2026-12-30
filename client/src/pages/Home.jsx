import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ScrollTrigger, calm, gsap } from "../lib/scroll";
import { paint } from "../lib/paint";
import { useReveal } from "../lib/useReveal";
import { useTilt } from "../lib/useTilt";
import IdeWindow, { RESULT } from "../ui/IdeWindow";
import Stage from "../ui/Stage";
import { Arrow, Folder, Share, Tick } from "../ui/icons";
import "./Home.css";

// The same shape as his monitor
const SIZE = { big: [1200, 675], small: [620, 349] };

function Hero() {
  const root = useRef(null);
  const screen = useRef(null);
  const run = useRef(null);
  const card = useRef(null);
  const copy = useRef(null);
  const [ran, setRan] = useState(false);
  const [small, setSmall] = useState(() => window.innerWidth < 760);
  const stage = useRef({ p: 0, look: false, pointer: { x: 0 } }).current;
  const placing = useRef(null);

  // Lays the page's own window onto the glass of his monitor
  stage.place = (corners) => {
    if (!placing.current || !screen.current) return;
    const [w, h] = SIZE[small ? "small" : "big"];
    screen.current.style.transform = placing.current(w, h, corners);
    screen.current.style.opacity = 1;
  };

  useEffect(() => {
    import("../three/views").then((m) => (placing.current = m.matrixFor));
    const size = () => setSmall(window.innerWidth < 760);
    const move = (e) => (stage.pointer.x = (e.clientX / window.innerWidth) * 2 - 1);
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", move, { passive: true });
    return () => (window.removeEventListener("resize", size), window.removeEventListener("pointermove", move));
  }, [stage]);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      if (calm) {
        setRan(true);
        return;
      }
      // The first half is typed like code, the second half comes out like its result
      gsap.set(".says .rise", { yPercent: 115 });
      gsap.fromTo(".types i", { opacity: 0 }, { opacity: 1, duration: 0.01, stagger: 0.055, delay: 0.25 });
      gsap.to(".says .rise", { yPercent: 0, duration: 0.95, ease: "power4.out", stagger: 0.1, delay: 1.3 });
      gsap.to(".types .caret", { autoAlpha: 0, duration: 0.01, delay: 2.6 });
      gsap.from(".hero-more", { autoAlpha: 0, y: 18, duration: 0.9, ease: "power3.out", stagger: 0.12, delay: 0.7 });
      const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: root.current, start: "top top", end: "bottom bottom", scrub: 0.5 } });
      tl.to(stage, { p: 1, duration: 52 }, 0)
        .to(".types", { x: () => (small ? 0 : -innerWidth * 0.12), y: small ? -70 : 0, autoAlpha: 0, duration: 16 }, 3)
        .to(".says", { x: () => (small ? 0 : innerWidth * 0.12), y: small ? -70 : 0, autoAlpha: 0, duration: 16 }, 3)
        .to(copy.current, { autoAlpha: 0, y: small ? -70 : 50, duration: 12 }, 2)
        .to(run.current, { scale: 0.88, duration: 2.5 }, 58)
        .to(run.current, { scale: 1, duration: 3 }, 60.5)
        .fromTo(card.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 2 }, 70)
        .fromTo(card.current, { x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0 }, { z: 260, y: -40, rotationY: -20, rotationX: 12, duration: 10, ease: "power2.out" }, 70)
        .to(card.current, { x: () => root.current.offsetWidth * (small ? 0 : 0.045), y: () => window.innerHeight * (small ? 0.2 : 0.3), z: 40, rotationY: 0, rotationX: 0, duration: 12, ease: "power2.in" }, 80)
        .to(card.current, { rotationZ: -2.2, z: 60, duration: 3, ease: "power1.out" }, 92)
        .to({}, { duration: 5 }, 95);
      ScrollTrigger.create({ trigger: root.current, start: "top top", end: "bottom bottom", onUpdate: (s) => setRan(s.progress > 0.61) });
    }, root);
    return () => ctx.revert();
  }, [stage, small]);

  const [w, h] = SIZE[small ? "small" : "big"];
  return (
    <section className="hero" ref={root}>
      <div className="hero-hold">
        {/* It stands behind the desk: half of it on each side of him */}
        <h1 className="hero-head" aria-label="Write real code. Run it right here.">
          <span className="types" aria-hidden="true">{["Write", "real code."].map((line, i) => <span key={line}>{[...line].map((c, j) => <i key={j}>{c === " " ? "\u00a0" : c}</i>)}{i === 1 && <b className="caret" />} </span>)}</span>
          <span className="says" aria-hidden="true">{["Run it", "right here."].map((line) => <span key={line} className="mask"><span className="rise">{line}</span></span>)}</span>
        </h1>
        <div className="hero-screen" ref={screen} style={{ width: w, height: h }} aria-hidden="true"><IdeWindow ran={ran} runRef={run} small={small} /></div>
        <Stage view="desk" state={stage} className="hero-stage" />
        <div className="hero-copy" ref={copy}>
          <p className="hero-more">C, C++, Java and Python.<br />Nothing to install.</p>
          <div className="hero-go hero-more" onPointerEnter={() => (stage.look = true)} onPointerLeave={() => (stage.look = false)}>
            <Link to="/frontend-editor" viewTransition className="btn">Open the web playground</Link>
            <Link to="/editor" viewTransition className="btn gold">Start coding <Arrow className="nudge" /></Link>
          </div>
        </div>
        <div className="hero-card-room" aria-hidden="true"><div className="hero-card" ref={card}><span><Tick size={20} /> fibonacci.py</span><b>{RESULT}</b></div></div>
      </div>
    </section>
  );
}

const HELLO = [
  ["Python", "py", 'name = "world"\nfor i in range(3):\n    print(f"Hello, {name}!")'],
  ["C++", "c", '#include <iostream>\nint main() {\n    std::cout << "Hello, world!";\n}'],
  ["Java", "c", 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("Hello, world!");\n  }\n}'],
  ["C", "c", '#include <stdio.h>\nint main(void) {\n    printf("Hello, world!");\n    return 0;\n}'],
];

function EditorPanel() {
  const tilt = useTilt(3);
  const [at, setAt] = useState(0);
  const tabs = useRef(null);
  const pill = useRef(null);
  useLayoutEffect(() => {
    const on = tabs.current.querySelector('[aria-pressed="true"]');
    gsap.to(pill.current, { x: on.offsetLeft, width: on.offsetWidth, duration: calm ? 0 : 0.6, ease: "elastic.out(1, 0.85)" });
  }, [at]);
  const [, lang, code] = HELLO[at];
  return (
    <article className="place sheet" ref={tilt} data-rise>
      <div className="place-show">
        <div className="langs" ref={tabs}>
          <i ref={pill} />
          {HELLO.map(([name], i) => <button key={name} aria-pressed={i === at} onClick={() => setAt(i)}>{name}</button>)}
        </div>
        <pre key={at}><code>{paint(code, lang)}</code></pre>
      </div>
      <div className="place-text">
        <h3>Code editor</h3>
        <p>Pick a language, write, press Run. If your program asks a question, you answer it in the terminal.</p>
        <Link to="/editor" viewTransition className="btn">Open the code editor <Arrow className="nudge" /></Link>
      </div>
    </article>
  );
}

function PlaygroundPanel() {
  const tilt = useTilt(3);
  const [n, setN] = useState(0);
  return (
    <article className="place sheet" ref={tilt} data-rise>
      <div className="place-show split">
        <pre><code>{paint('<h1>Counter</h1>\n<button id="add">\n  Add one\n</button>', "html")}</code></pre>
        <div className="mini"><span>Counter</span><button className="btn gold small" onClick={(e) => { setN(n + 1); if (!calm) gsap.fromTo(e.currentTarget.nextSibling, { scale: 1.5 }, { scale: 1, duration: 0.5, ease: "back.out(3)" }); }}>Add one</button><b>{n}</b></div>
      </div>
      <div className="place-text">
        <h3>Web playground</h3>
        <p>HTML, CSS and JavaScript on one side, the finished page on the other. It changes as you type.</p>
        <Link to="/frontend-editor" viewTransition className="btn">Open the web playground <Arrow className="nudge" /></Link>
      </div>
    </article>
  );
}

function Keep() {
  const root = useRef(null);
  useLayoutEffect(() => {
    if (calm) return undefined;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ scrollTrigger: { trigger: ".keep-show", start: "top 72%", once: true } });
      tl.from(".flap", { rotationX: 0, duration: 0.9, ease: "power3.inOut" })
        .from(".leaf", { y: 90, rotation: 0, stagger: 0.09, duration: 0.8, ease: "back.out(1.5)" }, 0.35)
        .from(".keep-link", { autoAlpha: 0, x: -36, duration: 0.7, ease: "power3.out" }, 0.95);
    }, root);
    return () => ctx.revert();
  }, []);
  return (
    <section className="keep wrap" ref={root}>
      <div data-rise>
        <h2>Come back to it, or send it to someone</h2>
        <p className="lead">Sign in to save your programs and web projects under your name. When you want to show one, copy its link. Whoever opens it can read the code without an account.</p>
      </div>
      <div className="keep-show" aria-hidden="true">
        <div className="folder"><span className="leaf">fibonacci.py</span><span className="leaf">Main.java</span><span className="leaf">sort.cpp</span><span className="flap"><Folder size={26} /></span></div>
        <div className="keep-link sheet"><Share size={18} /> Link copied</div>
      </div>
    </section>
  );
}

export default function Home() {
  const page = useReveal();
  useEffect(() => void (document.title = "CodeStream IDE"), []);
  return (
    <>
      <Hero />
      <div ref={page}>
        <section className="places wrap">
          <h2 data-rise>Two places to work</h2>
          <div className="places-grid"><EditorPanel /><PlaygroundPanel /></div>
        </section>
        <Keep />
        <section className="last wrap" data-rise>
          <h2>Open the editor and press Run</h2>
          <p className="lead">There is an example waiting in every language. You only need an account to save.</p>
          <Link to="/editor" viewTransition className="btn gold">Start coding <Arrow className="nudge" /></Link>
        </section>
      </div>
    </>
  );
}
