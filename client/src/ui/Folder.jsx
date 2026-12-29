import { forwardRef, useId } from "react";
import "./Folder.css";

/** The gold folder. `sheets` stick out of it when it is open; children lie on its front. */
export const BigFolder = forwardRef(function BigFolder({ open, size = 1, sheets = 3, className = "", children }, ref) {
  return (
    <span ref={ref} className={`case${open ? " open" : ""} ${className}`} style={{ "--s": size }} aria-hidden="true">
      {Array.from({ length: sheets }, (_, i) => <i key={i} />)}
      <span className="front">{children}</span>
    </span>
  );
});

/** The small folder beside "Saved": empty until something is saved, then it fills with gold.
    `fills` counts the times something landed in it, so it fills up again each time. */
export function FillFolder({ full, fills = 0, size = 18 }) {
  const id = useId();
  const shape = "M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
  return (
    <svg key={fills} className={`fill-folder${full ? " full" : ""}${fills ? " landed" : ""}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <clipPath id={id}><path d={shape} /></clipPath>
      <g clipPath={`url(#${id})`}><rect className="gold" x="0" y="4" width="24" height="16" fill="var(--gold-bright)" stroke="none" /></g>
      <path d={shape} />
    </svg>
  );
}
