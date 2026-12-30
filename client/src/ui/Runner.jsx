import { useEffect, useRef, useState } from "react";
import { Play } from "./icons";
import "./Runner.css";

const KEYS = { ArrowLeft: "left", a: "left", ArrowRight: "right", d: "right", ArrowUp: "up", w: "up", " ": "up", ArrowDown: "down", s: "down" };
const BEST = "codestream-run-best";
const WHY = { gap: "He fell into the hole.", edge: "The street turned, he did not.", hit: "That one was in the way." };
const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST)) || 0;
  } catch {
    return 0;
  }
};

/** The endless run. `children` stand beside him until it begins. onPlaying(true or false) tells the page. */
export default function Runner({ children, onPlaying, label = "Play" }) {
  const host = useRef(null);
  const state = useRef({});
  const points = useRef(null);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [mode, setMode] = useState("before"); // before, running, over
  const [end, setEnd] = useState(null);
  const [best, setBest] = useState(readBest);
  const now = useRef("before");
  now.current = mode;

  useEffect(() => {
    let gone = false;
    let leave = null;
    Promise.all([import("../three/stage").then((m) => m.getStage()), import("../three/runView")]).then(async ([stage, { runView, prepareRun }]) => {
      await prepareRun(stage.kit);
      if (import.meta.env.DEV) window.__run = state.current;
      if (!gone) leave = stage.show(host.current, runView, state.current, () => setReady(true));
    }).catch((error) => {
      console.warn("The game could not be shown:", error);
      setBroken(true);
    });
    return () => ((gone = true), leave?.());
  }, []);
  useEffect(() => onPlaying?.(mode === "running"), [mode, onPlaying]);

  const begin = useRef(() => {});
  begin.current = () => {
    if (!ready || now.current === "running") return;
    state.current.begin();
    setMode("running");
  };
  state.current.onScore = ({ score }) => points.current && (points.current.textContent = score);
  state.current.onOver = ({ score, why }) => {
    const record = score > best;
    if (record) {
      setBest(score);
      try {
        localStorage.setItem(BEST, score);
      } catch {
        /* private windows */
      }
    }
    setEnd({ score, why, record });
    setMode("over");
  };

  useEffect(() => {
    const down = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select")) return;
      const key = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (now.current === "running") {
        if (!key) return;
        e.preventDefault();
        if (!e.repeat) state.current.press(key);
      } else if ((e.key === " " || e.key === "ArrowUp") && !e.repeat && !e.target.closest?.("button, a")) {
        e.preventDefault();
        begin.current();
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  // A swipe counts as soon as it is long enough, not when the finger is lifted
  const finger = useRef(null);
  const start = (e) => now.current === "running" && (finger.current = { x: e.clientX, y: e.clientY });
  const move = (e) => {
    const f = finger.current;
    if (!f) return;
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
    finger.current = null;
    state.current.press(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down");
  };

  return (
    <div className={`runner now-${mode}`} onPointerDown={start} onPointerMove={move} onPointerUp={() => (finger.current = null)} onPointerCancel={() => (finger.current = null)}>
      <div ref={host} className="stage" aria-hidden="true" />
      <div className="score" hidden={mode === "before"}><b ref={points}>0</b>{best > 0 && <span>Best {best}</span>}</div>
      {mode === "before" && <div className="beside">{children}
        {!broken && <><button className="btn gold" disabled={!ready} onClick={() => begin.current()}><Play size={17} /> {ready ? label : "Loading the game"}</button>
          <p className="how"><span className="with-keys">Arrow keys: change lane and turn, up to jump, down to slide.</span><span className="with-finger">Swipe sideways to change lane and turn, up to jump, down to slide.</span></p></>}</div>}
      {mode === "over" && <div className="over" role="status"><p>{WHY[end.why]}</p><strong>{end.score}</strong><span>{end.record ? "Your best run so far" : `Best ${best}`}</span><button className="btn gold" autoFocus onClick={() => begin.current()}>Run again</button></div>}
    </div>
  );
}
