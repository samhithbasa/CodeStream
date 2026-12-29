import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

export const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let lenis = null;

/** Smooth scrolling for the reading pages. One clock (GSAP's) moves the page, the 3D and the
    scroll animations, so they can never drift apart. */
export function startSmoothScroll() {
  if (calm || lenis) return () => {};
  lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 1, anchors: true });
  const tick = (time) => lenis?.raf(time * 1000);
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(500, 33);
  return () => {
    gsap.ticker.remove(tick);
    lenis?.destroy();
    lenis = null;
  };
}

/** After the browser or the router has moved the page by itself */
export function settleScroll() {
  lenis?.scrollTo(window.scrollY, { immediate: true, force: true });
  ScrollTrigger.refresh();
}

export function scrollToTarget(target, offset = -96) {
  if (lenis) lenis.scrollTo(target, { offset });
  else target.scrollIntoView({ block: "start" });
}

export const holdScroll = (on) => (on ? lenis?.stop() : lenis?.start());

export { gsap, ScrollTrigger };
