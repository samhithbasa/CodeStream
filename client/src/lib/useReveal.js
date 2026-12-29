import { useGSAP } from "@gsap/react";
import { useRef } from "react";
import { ScrollTrigger, calm, gsap } from "./scroll";

/** Things marked data-rise come up once as they are reached; siblings follow one another. */
export function useReveal(deps = []) {
  const ref = useRef(null);
  useGSAP(
    () => {
      if (calm || !ref.current) return;
      const items = [...ref.current.querySelectorAll("[data-rise]")];
      if (!items.length) return;
      gsap.set(items, { autoAlpha: 0, y: 26 });
      ScrollTrigger.batch(items, {
        start: "top 90%",
        once: true,
        onEnter: (batch) => gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.8, ease: "power3.out", stagger: 0.07, overwrite: true, clearProps: "transform" }),
      });
    },
    { dependencies: deps, revertOnUpdate: true }
  );
  return ref;
}
