import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Alert, Close } from "./icons";

const SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";

/** The live page. The next version loads behind the one on screen, so it never flashes white.
    It runs apart from CodeStream and cannot reach the visitor's account.
    own: the page gets a real address, which routers need; it has to say FRAME_SHOWN when it is there. */
export default forwardRef(function PreviewFrame({ onNavigate, own }, ref) {
  const frames = [useRef(null), useRef(null)];
  const front = useRef(0);
  const turn = useRef(0);
  const waiting = useRef(null);
  const [error, setError] = useState("");
  const go = useRef(onNavigate);
  go.current = onNavigate;

  useImperativeHandle(ref, () => ({
    show: (html) => new Promise((resolve) => {
      const mine = (turn.current += 1);
      const back = 1 - front.current;
      const next = frames[back].current;
      const old = frames[front.current].current;
      const arrived = () => {
        if (mine !== turn.current) return resolve(false);
        next.onload = null;
        waiting.current = null;
        next.classList.add("front");
        old.classList.remove("front");
        front.current = back;
        setTimeout(() => mine === turn.current && (own ? old.contentWindow.location.replace("about:blank") : old.removeAttribute("srcdoc")), 60); // stops its scripts
        return resolve(true);
      };
      setError("");
      if (own) {
        waiting.current = { from: next.contentWindow, html, arrived };
        next.contentWindow.location.replace("/studio-frame"); // adds nothing to the Back button
      } else {
        next.onload = arrived;
        next.srcdoc = html;
      }
    }),
  }));

  useEffect(() => {
    const heard = (e) => {
      if (!frames.some((f) => f.current?.contentWindow === e.source)) return;
      const w = waiting.current;
      if (w && e.source === w.from) {
        if (e.data?.type === "FRAME_READY") w.from.postMessage({ page: w.html }, "*");
        if (e.data?.type === "FRAME_SHOWN") w.arrived();
      }
      if (e.data?.type === "NAVIGATE_PREVIEW") go.current(String(e.data.fileName ?? ""));
      if (e.data?.type === "PREVIEW_ERROR") setError(String(e.data.message).slice(0, 300));
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="frames">
      <iframe ref={frames[0]} title="Live preview" sandbox={SANDBOX} className="front" />
      <iframe ref={frames[1]} title="Live preview, next version" sandbox={SANDBOX} />
      {error && <p className="frame-error" role="status"><Alert size={16} /><span>{error}</span><button className="icon-btn" aria-label="Hide this message" onClick={() => setError("")}><Close size={15} /></button></p>}
    </div>
  );
});
