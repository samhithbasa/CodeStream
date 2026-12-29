import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { calm, gsap } from "../lib/scroll";
import { toast } from "./feedback";
import { BigFolder } from "./Folder";

const pause = (s) => new Promise((r) => setTimeout(r, s * 1000));

/** The page goes dull and a folder stands in the middle. Its ref has
    save({ what, name, extension, auto, store, target, landed }): the name is typed under the folder,
      `store(name)` saves it (false: stop without a word), and the folder flies into `target()`.
    download({ file, start }): the folder fills up and the file is handed to the browser. */
export default forwardRef(function SaveFolder(_, ref) {
  const [job, setJob] = useState(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [step, setStep] = useState("ask"); // ask, busy, done
  const room = useRef(null);
  const folder = useRef(null);
  const form = useRef(null);
  const busy = useRef(false);

  const begin = (next) => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    setName(next.name ?? "");
    setStep(next.start || next.auto ? "busy" : "ask");
    setJob(next);
  };
  useImperativeHandle(ref, () => ({ save: begin, download: begin }));
  const end = () => {
    busy.current = false;
    room.current?.close();
    setJob(null);
  };

  const file = async (title) => {
    const box = folder.current;
    const sheet = box.querySelectorAll("i");
    setError("");
    setStep("busy");
    if (!calm) gsap.to(form.current, { opacity: 0, y: 14, duration: 0.25 });
    box.classList.remove("open"); // the sheets slip in and the front closes
    try {
      const [saved] = await Promise.all([job.store(title), pause(calm ? 0 : 0.65)]);
      if (saved === false) return end();
      const to = job.target()?.getBoundingClientRect();
      if (!calm && to && room.current?.open) {
        const from = box.getBoundingClientRect();
        room.current.classList.add("leaving");
        await gsap.timeline()
          .to(box, { y: 16, scale: 0.94, duration: 0.18, ease: "power2.out" })
          .to(box, { x: to.left + to.width / 2 - from.left - from.width / 2, duration: 0.8, ease: "power1.inOut" }, 0.18)
          .to(box, { y: to.top + to.height / 2 - from.top - from.height / 2, duration: 0.8, ease: "power2.in" }, 0.18)
          .to(box, { scale: 0.075, rotation: -14, duration: 0.8, ease: "power2.in" }, 0.18)
          .to(box, { opacity: 0, duration: 0.08 }, 0.92);
      }
      job.landed?.();
      end();
      toast(`${saved} is saved.`);
    } catch (problem) {
      box.classList.add("open");
      sheet.forEach((s) => s.removeAttribute("style"));
      setError(problem.message);
      setStep("ask");
      if (!calm) {
        gsap.to(form.current, { opacity: 1, y: 0, duration: 0.25 });
        gsap.fromTo(box, { x: 0 }, { keyframes: { x: [0, -10, 9, -6, 4, 0] }, duration: 0.5, ease: "none" });
      }
    }
    return undefined;
  };

  useLayoutEffect(() => {
    if (!job) return undefined;
    const d = room.current;
    d.classList.remove("leaving");
    d.showModal();
    const box = folder.current;
    const ctx = gsap.context(() => {
      if (!calm) {
        gsap.fromTo(box, { y: 90, scale: 0.5, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.65, ease: "back.out(1.5)" });
        gsap.fromTo(form.current, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.45, delay: 0.25, ease: "power3.out" });
      }
    });
    return () => ctx.revert();
  }, [job]);

  // Already named (after signing in), or a download: it goes on by itself
  useEffect(() => {
    if (!job) return undefined;
    let gone = false;
    const run = async () => {
      if (job.auto) {
        await pause(calm ? 0 : 0.7);
        if (!gone) file(job.name);
      } else if (job.start) {
        const ring = form.current.parentElement.querySelector(".run");
        await pause(calm ? 0 : 0.35);
        if (!calm && !gone) await gsap.fromTo(ring, { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: 1, ease: "power1.inOut" });
        if (gone) return;
        job.start();
        setStep("done");
        await pause(calm ? 0.2 : 0.75);
        if (gone) return;
        room.current.classList.add("leaving");
        if (!calm) await gsap.to(folder.current, { y: 70, opacity: 0, scale: 0.85, duration: 0.35, ease: "power2.in" });
        end();
        toast(`${job.file} is downloaded.`);
      }
    };
    run();
    return () => (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  // Closing while a download runs only skips the picture of it
  const leave = () => {
    if (job.start) {
      if (step === "busy") job.start();
      end();
      toast(`${job.file} is downloaded.`);
    } else if (step === "ask") end();
  };
  if (!job) return null;
  return (
    <dialog className="dim" ref={room} aria-label={job.start ? `Downloading ${job.file}` : `Save this ${job.what}`} onCancel={(e) => (e.preventDefault(), leave())} onMouseDown={(e) => e.target === room.current && leave()}>
      <div className="filing">
        <BigFolder ref={folder} open={!job.start} size={1.15}>
          {job.start ? (
            <svg className="loading-ring" viewBox="0 0 74 74"><circle cx="37" cy="37" r="31" /><circle className="run" cx="37" cy="37" r="31" pathLength="100" strokeDasharray="100" />{step === "done" ? <path d="m25 38 8.500 8.500 16-18" /> : <path d="M37 24v23M28 39l9 9 9-9" />}</svg>
          ) : <span className="file">{(name.trim() || `new ${job.what}`) + (job.extension && name.trim() ? `.${job.extension}` : "")}</span>}
        </BigFolder>
        <form ref={form} onSubmit={(e) => {
          e.preventDefault();
          const title = name.trim();
          if (step !== "ask") return undefined;
          return title ? file(title) : setError("Please type a name.");
        }}>
          {job.start ? <p className="status" role="status">{step === "done" ? "Downloaded" : "Downloading"}<small>{job.file}</small></p> : (
            <>
              <label htmlFor="folder-name">Name this {job.what}</label>
              <input id="folder-name" className="input" autoFocus autoComplete="off" maxLength={80} value={name} readOnly={step !== "ask"} aria-invalid={Boolean(error)} onFocus={(e) => e.target.select()} onChange={(e) => (setName(e.target.value), setError(""))} />
              {error ? <span className="error" role="alert">{error}</span> : <span className="hint">Press Enter to save</span>}
            </>
          )}
        </form>
      </div>
    </dialog>
  );
});
