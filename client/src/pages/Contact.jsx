import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useSession } from "../lib/session";
import { calm, gsap } from "../lib/scroll";
import Seated, { useFadeIn } from "../ui/Seated";
import { Plane, Tick } from "../ui/icons";
import "./Login.css";
import "./Contact.css";

const ABOUT = [["support", "Something does not work"], ["feature", "An idea"], ["account", "My account"], ["business", "Work together"], ["other", "Something else"]];

export default function Contact() {
  const [form, setForm] = useState({ name: "", email: "", subject: "support", message: "" });
  const [error, setError] = useState({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const { user } = useSession();
  const him = useRef(null);
  const plane = useRef(null);
  const words = useRef(null);
  const onStart = useFadeIn(words, Boolean(sent));
  useEffect(() => void (document.title = "Contact, CodeStream IDE"), []);
  useEffect(() => {
    if (user?.email) setForm((f) => (f.email ? f : { ...f, email: user.email }));
  }, [user]);
  const put = (key) => (e) => (setForm({ ...form, [key]: e.target.value }), error[key] && setError({ ...error, [key]: undefined }));

  const send = async (e) => {
    e.preventDefault();
    if (busy) return;
    const missing = {};
    if (!form.name.trim()) missing.name = "Please type your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) missing.email = "Please type the address we can answer to.";
    if (!form.message.trim()) missing.message = "Please write a few words.";
    setError(missing);
    if (Object.keys(missing).length) {
      him.current?.shake();
      document.getElementById(Object.keys(missing)[0])?.focus();
      return;
    }
    setBusy(true);
    try {
      const { ticketId } = await api("/api/contact", { method: "POST", body: { ...form, name: form.name.trim(), email: form.email.trim() } });
      if (!calm) {
        // The plane on the button takes off
        const b = plane.current.getBoundingClientRect();
        const copy = plane.current.cloneNode(true);
        copy.classList.add("flying");
        document.body.append(copy);
        await gsap.timeline().set(copy, { left: b.left, top: b.top })
          .to(copy, { x: -30, y: 14, scale: 1.7, rotation: -14, duration: 0.3, ease: "power2.out" })
          .to(copy, { x: -b.left * 0.55, duration: 1, ease: "power1.in" }).to(copy, { y: -b.top - 90, duration: 1, ease: "power3.in" }, "<").to(copy, { rotation: -100, scale: 2.4, duration: 0.8, ease: "power1.inOut" }, "<");
        copy.remove();
      }
      setSent(ticketId);
    } catch (problem) {
      him.current?.shake();
      setError({ all: problem.message });
    }
    setBusy(false);
  };

  return (
    <div className="sign talk wrap">
      <Seated ref={him} onStart={onStart} className="sign-him" />
      {sent ? (
        <div ref={words} className="sign-form"><Tick size={54} /><h1>It is on its way</h1><p className="lead">Your number is <b>{sent}</b>. The answer comes to <b>{form.email.trim()}</b>.</p>
          <button className="btn" onClick={() => (setSent(null), setForm({ ...form, message: "" }))}>Write another message</button></div>
      ) : (
        <form ref={words} className="sign-form" noValidate onSubmit={send}>
          <h1>Write to us</h1><p className="lead">Questions, mistakes you found, ideas. For quick answers there is also <Link className="link" viewTransition to="/help">Help</Link>.</p>
          {error.all && <p className="note bad" role="alert">{error.all}</p>}
          <div className="pair">
            <div className="field"><label htmlFor="name">Name</label><input id="name" className="input" autoComplete="name" maxLength={80} value={form.name} onChange={put("name")} aria-invalid={Boolean(error.name)} />{error.name && <span className="error" role="alert">{error.name}</span>}</div>
            <div className="field"><label htmlFor="email">Email</label><input id="email" className="input" type="email" autoComplete="email" value={form.email} onChange={put("email")} aria-invalid={Boolean(error.email)} />{error.email && <span className="error" role="alert">{error.email}</span>}</div>
          </div>
          <fieldset className="chips"><legend>What is it about?</legend>{ABOUT.map(([id, text]) => <label key={id}><input type="radio" name="subject" value={id} checked={form.subject === id} onChange={put("subject")} /><span>{text}</span></label>)}</fieldset>
          <div className="field"><label htmlFor="message">Message</label><textarea id="message" className="input" maxLength={4000} value={form.message} onChange={put("message")} aria-invalid={Boolean(error.message)} data-lenis-prevent />{error.message && <span className="error" role="alert">{error.message}</span>}</div>
          <button className="btn gold" disabled={busy}><span ref={plane} className="plane"><Plane /></span> {busy ? "Sending" : "Send"}</button>
          <p className="sign-more small">We use your address only to answer. See <Link className="link" viewTransition to="/privacy">Privacy</Link>. You can also write to <a className="link" href="mailto:samhithbasa12@gmail.com">samhithbasa12@gmail.com</a>.</p>
        </form>
      )}
    </div>
  );
}
