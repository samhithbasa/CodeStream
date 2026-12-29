import { useEffect, useRef } from "react";

const idle = (run) => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 1200 }) : setTimeout(run, 200));

/** A place for the 3D character. The page is readable first; he is downloaded once it is calm. */
export default function Stage({ view, state, onReady, className = "" }) {
  const host = useRef(null);
  useEffect(() => {
    let leave = null;
    let gone = false;
    idle(function start() {
      if (gone) return;
      // Not while the 404 page burns away: building the scene would make the flames stutter
      if (document.documentElement.classList.contains("burning")) {
        setTimeout(start, 60);
        return;
      }
      import("../three/stage")
        .then(({ getStage }) => getStage())
        .then((stage) => {
          if (!gone) leave = stage.show(host.current, view, state, onReady);
        })
        .catch((error) => console.warn("The 3D character could not be shown:", error)); // the page works without him
    });
    return () => {
      gone = true;
      leave?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  return <div ref={host} className={`stage ${className}`} aria-hidden="true" />;
}
