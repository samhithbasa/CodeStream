import { useRef, useState } from "react";

/** A draggable line between two panes. `value` is the share of the first pane in percent. */
export function useSplit(key, start) {
  const [value, set] = useState(() => Number(localStorage.getItem(key)) || start);
  const save = (v) => {
    const next = Math.round(Math.max(25, Math.min(78, v)) * 10) / 10;
    set(next);
    localStorage.setItem(key, next);
  };
  return [value, save];
}
export default function Split({ value, onChange, label }) {
  const [on, setOn] = useState(false);
  const ref = useRef(null);
  const move = (e) => {
    if (!on) return;
    const box = ref.current.parentElement.getBoundingClientRect();
    onChange(((e.clientX - box.left) / box.width) * 100);
  };
  return (
    <div ref={ref} className={`split-bar${on ? " on" : ""}`} role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={25} aria-valuemax={78} tabIndex={0}
      onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), setOn(true))} onPointerMove={move} onPointerUp={() => setOn(false)} onPointerCancel={() => setOn(false)}
      onKeyDown={(e) => { const d = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (d) (e.preventDefault(), onChange(value + d)); }} />
  );
}
