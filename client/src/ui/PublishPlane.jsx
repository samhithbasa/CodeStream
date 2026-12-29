import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { calm, gsap } from "../lib/scroll";
import { toast } from "./feedback";
import { Tick } from "./icons";
import "./Folder.css";

const LINE = { stroke: "#b3aec2", strokeWidth: 1, vectorEffect: "non-scaling-stroke", strokeLinejoin: "round" };
// The sheet of paper, corner by corner: flat, corners folded in, plane
const SHAPES = {
  left: ["50,0 0,0 0,42 0,100 50,100", "50,0 50,0 0,42 0,100 50,100", "50,0 50,0 27,58 6,92 46,82"],
  right: ["50,0 100,0 100,42 100,100 50,100", "50,0 50,0 100,42 100,100 50,100", "50,0 50,0 73,58 94,92 54,82"],
  flapL: ["50,0 0,42 0,0", "50,0 0,42 50,42", "50,0 27,58 46,82"],
  flapR: ["50,0 100,42 100,0", "50,0 100,42 50,42", "50,0 73,58 54,82"],
  keel: ["50,0 50,100 50,100", "50,0 50,100 50,100", "50,0 46,84 54,84"],
};
const PLANE = { width: 124, height: 150 };

/** ref.fly(button icon, promise of the address): the plane leaves the button in a wide curve, waits
    in the middle until the page is published, and opens into a sheet with the link on it. */
export default forwardRef(function PublishPlane(_, ref) {
  const [job, setJob] = useState(null);
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const room = useRef(null);
  const flight = useRef(null);
  const letter = useRef(null);
  const trail = useRef(null);
  const fold = useRef(null);
  const phase = useRef("");

  useImperativeHandle(ref, () => ({ fly: (from, address) => new Promise((done) => (setUrl(""), setCopied(false), setJob({ from, address, done }))) }));
  const end = () => {
    phase.current = "";
    room.current?.close();
    setJob(null);
    job.done();
  };

  useLayoutEffect(() => {
    if (!job) return undefined;
    const d = room.current;
    d.classList.remove("leaving");
    d.showModal();
    const el = flight.current;
    const svg = el.querySelector("svg");
    const w = Math.min(500, innerWidth - 32), h = 350;
    const mid = { x: innerWidth / 2, y: innerHeight / 2 };
    letter.current.style.width = `${w}px`;
    letter.current.style.height = `${h}px`;
    let gone = false;
    let hover = null;
    const ctx = gsap.context(() => {});
    phase.current = "flying";
    ctx.add(() => {
      // One movement for both ways: forwards it folds the sheet, backwards it opens it
      const tl = gsap.timeline({ paused: true, defaults: { duration: 0.45, ease: "power2.inOut" } });
      tl.fromTo(svg, { attr: { width: w, height: h } }, { attr: PLANE, duration: 0.6, ease: "power3.inOut" }, 0.32);
      for (const [part, [flat, half, plane]] of Object.entries(SHAPES)) {
        const p = svg.querySelector(`.${part}`);
        tl.fromTo(p, { attr: { points: flat } }, { attr: { points: half } }, 0).to(p, { attr: { points: plane } }, 0.46);
      }
      // Lying flat, the corners are nearly as light as the sheet, so the words read well
      tl.fromTo(svg.querySelectorAll(".flapL, .flapR"), { attr: { fill: "#f6f4fa" } }, { attr: { fill: (i) => (i ? "#d6d3e4" : "#eae6f4") } }, 0);
      tl.fromTo(svg.querySelectorAll("polygon"), { attr: { stroke: "#ebe8f1" } }, { attr: { stroke: LINE.stroke } }, 0);
      fold.current = tl.progress(1);
    });
    const fly = async () => {
      const b = job.from.getBoundingClientRect();
      const p = [{ x: b.left + b.width / 2, y: b.top + b.height / 2 }, { x: Math.min(innerWidth + 60, b.left + innerWidth * 0.3), y: innerHeight * 0.72 }, { x: innerWidth * 0.14, y: innerHeight * 1.12 }, mid];
      if (calm) gsap.set(el, { ...mid });
      else {
        const at = (t, k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k];
        const slope = (t, k) => 3 * (1 - t) ** 2 * (p[1][k] - p[0][k]) + 6 * (1 - t) * t * (p[2][k] - p[1][k]) + 3 * t * t * (p[3][k] - p[2][k]);
        trail.current.setAttribute("d", `M${p[0].x} ${p[0].y}C${p.slice(1).map((q) => `${q.x} ${q.y}`).join(" ")}`);
        const go = { t: 0 };
        const place = () => gsap.set(el, { x: at(go.t, "x"), y: at(go.t, "y"), rotation: (Math.atan2(slope(go.t, "y"), slope(go.t, "x")) * 180) / Math.PI + 90, scale: 0.15 + 0.85 * Math.min(1, go.t * 1.5) });
        place();
        await ctx.add(() => gsap.timeline()
          .to(go, { t: 1, duration: 1.7, ease: "power1.inOut", onUpdate: place })
          .fromTo(trail.current, { strokeDasharray: "18 100", strokeDashoffset: 18 }, { strokeDashoffset: -100, duration: 1.75, ease: "power1.inOut" }, 0));
        if (gone) return;
        ctx.add(() => (hover = gsap.to(el, { y: mid.y - 16, duration: 0.8, ease: "sine.inOut", yoyo: true, repeat: -1 })));
      }
      let address;
      try {
        address = await job.address;
      } catch (problem) {
        if (gone) return;
        hover?.kill();
        room.current.classList.add("leaving");
        if (!calm) await gsap.to(el, { y: innerHeight + 160, rotation: 170, duration: 0.7, ease: "power2.in" });
        end();
        toast(problem.message, true);
        return;
      }
      if (gone) return;
      setUrl(address);
      hover?.kill();
      if (!calm) await ctx.add(() => gsap.to(el, { ...mid, rotation: gsap.getProperty(el, "rotation") > 180 ? 360 : 0, duration: 0.4, ease: "power2.inOut" }));
      if (gone) return;
      if (calm) fold.current.progress(0);
      else await fold.current.timeScale(1).reverse();
      if (gone) return;
      phase.current = "open";
      gsap.set(letter.current, { visibility: "visible" });
      if (!calm) ctx.add(() => gsap.fromTo(letter.current.children, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.06, ease: "power3.out" }));
      letter.current.querySelector("button").focus({ preventScroll: true });
    };
    fly();
    return () => {
      gone = true;
      ctx.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  const leave = async () => {
    if (phase.current !== "open") return;
    phase.current = "leaving";
    if (calm) return end();
    await gsap.to(letter.current, { opacity: 0, duration: 0.18 });
    await fold.current.timeScale(1.25).play();
    room.current?.classList.add("leaving");
    await gsap.timeline().to(flight.current, { rotation: "+=48", duration: 0.25, ease: "power2.inOut" }).to(flight.current, { x: innerWidth + 200, y: -160, scale: 0.6, duration: 0.65, ease: "power2.in" }, 0.15);
    return end();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      getSelection().selectAllChildren(letter.current.querySelector(".url")); // the browser refused: it can be copied by hand
    }
  };
  if (!job) return null;
  return (
    <dialog className="dim" ref={room} aria-label="Publishing your page" onCancel={(e) => (e.preventDefault(), leave())} onMouseDown={(e) => !letter.current.contains(e.target) && leave()}>
      <svg className="trail" aria-hidden="true"><path ref={trail} pathLength="100" strokeDasharray="0 100" /></svg>
      <div className="flight" ref={flight}>
        <svg width="124" height="150" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon className="left" fill="#fbf9fe" {...LINE} /><polygon className="right" fill="#f4f2f8" {...LINE} /><polygon className="flapL" fill="#eae6f4" {...LINE} /><polygon className="flapR" fill="#d6d3e4" {...LINE} /><polygon className="keel" fill="#c99d54" /></svg>
        <div className="letter" ref={letter}>
          <h2>Your page is live</h2><p>Publish again to update it. The link stays the same.</p>
          <button className="url" onClick={copy}>{url}</button>
          <p className={`told${copied ? " yes" : ""}`} role="status">{copied ? <><Tick size={17} /> Copied</> : "Click the link to copy it"}</p>
          <a href={url} target="_blank" rel="noreferrer">Open page</a>
        </div>
      </div>
    </dialog>
  );
});
