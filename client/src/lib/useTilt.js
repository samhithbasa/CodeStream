import { useEffect, useRef } from "react";
import { calm, gsap } from "./scroll";

/** Leans a card a few degrees toward the pointer */
export function useTilt(most = 5) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || calm || !window.matchMedia("(hover: hover)").matches) return undefined;
    gsap.set(el, { transformPerspective: 1100 });
    const rx = gsap.quickTo(el, "rotationX", { duration: 0.7, ease: "power3" });
    const ry = gsap.quickTo(el, "rotationY", { duration: 0.7, ease: "power3" });
    const move = (e) => {
      const b = el.getBoundingClientRect();
      ry(((e.clientX - b.left) / b.width - 0.5) * most * 2);
      rx((0.5 - (e.clientY - b.top) / b.height) * most * 2);
    };
    const rest = () => (rx(0), ry(0));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", rest);
    return () => (el.removeEventListener("pointermove", move), el.removeEventListener("pointerleave", rest));
  }, [most]);
  return ref;
}
