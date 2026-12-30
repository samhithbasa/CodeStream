import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { calm } from "./scroll";
const root = document.documentElement;
const listeners = new Set();
export const isDark = () => root.classList.contains("dark");
/** Changes the colours. The new ones spread in a circle from the middle of `from`, the button. */
export function setDark(dark, from) {
  const apply = () => {
    root.classList.toggle("dark", dark);
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      /* private windows */
    }
    listeners.forEach((l) => l());
  };
  if (calm || !from || !document.startViewTransition || root.matches(".theming, .burning")) return apply();
  const b = from.getBoundingClientRect();
  const x = b.left + b.width / 2;
  const y = b.top + b.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.classList.add("theming");
  const move = document.startViewTransition(() => flushSync(apply));
  move.ready.then(() => root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far + 2}px at ${x}px ${y}px)`] }, { duration: 750, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "both", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
  move.finished.finally(() => root.classList.remove("theming"));
  return undefined;
}
export const useDark = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), isDark);
