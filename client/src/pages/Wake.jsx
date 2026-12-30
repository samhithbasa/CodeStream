import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import logo from "../assets/logo.webp";
import Runner from "../ui/Runner";
import { ThemeButton } from "../ui/Bar";
import "./Wake.css";

const STEPS = ["asleep", "preparing", "installing", "starting", "ready"];
const SAYS = { asleep: "Its server is asleep. This visit wakes it.", preparing: "Getting its files ready", installing: "Installing its packages", starting: "Starting its server", ready: "It is awake." };
const WAIT = 3;

/** Keeps this page in the browser, so that it can also be shown while CodeStream itself is asleep */
function keepForLater() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/wake-sw.js", { scope: "/app/" }).then((r) => {
    const files = performance.getEntriesByType("resource").map((e) => e.name.split("?")[0]).filter((n) => n.startsWith(`${location.origin}/assets/`));
    const worker = r.active ?? r.waiting ?? r.installing;
    worker?.postMessage({ keep: [...new Set(files)] });
  }).catch(() => {});
}

export default function Wake() {
  const { address } = useParams();
  const [app, setApp] = useState({ status: "asleep" });
  const [playing, setPlaying] = useState(false);
  const [stay, setStay] = useState(false);
  const [left, setLeft] = useState(null);
  const was = useRef(false);
  const { status } = app;
  useEffect(() => void (document.title = `${app.name ?? "Waking up"}, CodeStream`), [app.name]);
  useEffect(() => {
    const t = setTimeout(keepForLater, 6000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    let gone = false;
    let timer = 0;
    (async function look() {
      let next = null;
      try {
        const answer = await fetch(`/api/app-state/${encodeURIComponent(address)}`, { cache: "no-store" });
        if (answer.status === 404 && answer.headers.get("X-CodeStream")) next = { status: "missing" };
        else if (answer.ok) next = await answer.json();
      } catch {
        /* CodeStream itself is still waking up */
      }
      if (gone) return;
      if (next) setApp(next);
      if (!["missing", "ready"].includes(next?.status)) timer = setTimeout(look, next?.status === "failed" ? 6000 : 1000);
    })();
    return () => ((gone = true), clearTimeout(timer));
  }, [address]);

  const open = useCallback(() => window.location.reload(), []);
  // Nobody is torn out of a run: it counts down first, and it can wait
  useEffect(() => {
    if (playing) was.current = true;
    if (status !== "ready" || stay) return undefined;
    if (!was.current) {
      open();
      return undefined;
    }
    setLeft((l) => l ?? WAIT);
    return undefined;
  }, [status, playing, stay, open]);
  useEffect(() => {
    if (left === null || stay) return undefined;
    if (left <= 0) return void open();
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left, stay, open]);

  if (status === "missing") {
    return <main className="wake-none"><h1>There is no app here</h1><p>It may have been deleted or taken offline. Ask the person who sent you the link.</p><Link className="btn gold" to="/">Go to CodeStream</Link></main>;
  }
  const at = STEPS.indexOf(status);
  return (
    <main className="wake">
      <Runner label="Play while you wait" onPlaying={setPlaying}>
        <h1>{status === "failed" ? `${app.name} did not start` : `${app.name ?? "The app"} is waking up`}</h1>
        <p>{status === "failed" ? "Its owner can see the reason in the log. This page keeps trying." : SAYS[status]}</p>
        {status !== "failed" && <Steps at={at} />}
      </Runner>
      <header><Link to="/" aria-label="CodeStream home"><img src={logo} alt="" width="36" height="36" /></Link><span role="status">{status === "ready" ? `${app.name} is ready` : status === "failed" ? "It did not start" : (playing || was.current) && SAYS[status]}</span></header>
      {status === "ready" && left !== null && <div className="wake-ready">{stay ? <><b>{app.name} is ready</b><button className="btn gold" onClick={open}>Open it</button></> : <><b>Opening {app.name} in {left}</b><button className="btn" onClick={() => setStay(true)}>Keep playing</button><button className="btn gold" onClick={open}>Open now</button></>}</div>}
    </main>
  );
}

const Steps = ({ at }) => <div className="wake-steps" aria-hidden="true">{STEPS.slice(1).map((s, i) => <i key={s} className={i + 1 < at ? "full" : i + 1 === at ? "now" : ""} />)}</div>;

/** The game on its own */
export function Play() {
  useEffect(() => void (document.title = "Run, CodeStream"), []);
  return (
    <main className="wake">
      <Runner label="Start running"><h1>How far can he run?</h1><p>This is the game people get while a published app wakes up.</p></Runner>
      <header><Link to="/" viewTransition aria-label="CodeStream home"><img src={logo} alt="" width="36" height="36" /></Link><ThemeButton /></header>
    </main>
  );
}
