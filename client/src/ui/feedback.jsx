import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Tick } from "./icons";

let toasts = [];
const listeners = new Set();
const put = (next) => {
  toasts = next;
  listeners.forEach((l) => l());
};
let count = 0;
export function toast(text, bad = false) {
  const id = (count += 1);
  put([...toasts.slice(-2), { id, text, bad }]);
  setTimeout(() => put(toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t))), bad ? 5600 : 3400);
  setTimeout(() => put(toasts.filter((t) => t.id !== id)), bad ? 5900 : 3700);
}

let asked = null;
const askListeners = new Set();
const putAsk = (next) => {
  asked = next;
  askListeners.forEach((l) => l());
};
/** Resolves to true, or to the typed text when `field` is given; to null when closed. */
export const ask = (question) => new Promise((resolve) => putAsk({ ...question, resolve }));

export function Dialog({ open, onClose, wide, label, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`dialog${wide ? " wide" : ""}`} aria-label={label} data-lenis-prevent
      onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}>
      {open && children}
    </dialog>
  );
}

function Question({ q, answer }) {
  const [value, setValue] = useState(q.value ?? "");
  const [error, setError] = useState("");
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!q.field) return answer(true);
      const text = value.trim();
      const wrong = !text ? "Please type a name." : q.check?.(text);
      return wrong ? setError(wrong) : answer(text);
    }}>
      <h2>{q.title}</h2>
      {q.text && <p>{q.text}</p>}
      {q.field && (
        <div className="field">
          <label htmlFor="ask-field">{q.field}</label>
          <input id="ask-field" className="input" autoFocus autoComplete="off" value={value} maxLength={80} aria-invalid={Boolean(error)}
            onFocus={(e) => e.target.select()} onChange={(e) => { setValue(e.target.value); setError(""); }} />
          {error && <span className="error" role="alert">{error}</span>}
        </div>
      )}
      <div className="row">
        <button type="button" className="btn plain" onClick={() => answer(null)}>Cancel</button>
        <button className={`btn ${q.bad ? "bad" : "gold"}`}>{q.yes ?? "OK"}</button>
      </div>
    </form>
  );
}

export function Feedback() {
  const list = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => toasts);
  const q = useSyncExternalStore((l) => (askListeners.add(l), () => askListeners.delete(l)), () => asked);
  // Shown again with every message, which puts them above any open dialog
  const box = useRef(null);
  useEffect(() => {
    const el = box.current;
    if (!el.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (list.length) el.showPopover();
  }, [list.length]);
  const answer = (value) => {
    q?.resolve(value);
    putAsk(null);
  };
  return (
    <>
      <Dialog open={Boolean(q)} onClose={() => answer(null)} label={q?.title}>{q && <Question q={q} answer={answer} />}</Dialog>
      <div ref={box} popover="manual" className="toasts" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast${t.bad ? " bad" : ""}${t.leaving ? " leaving" : ""}`}>{t.bad ? <Alert /> : <Tick />}<span>{t.text}</span></div>
        ))}
      </div>
    </>
  );
}
