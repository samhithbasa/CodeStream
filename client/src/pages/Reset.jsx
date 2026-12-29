import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/session";
import Password from "../ui/Password";
import Seated, { useFadeIn } from "../ui/Seated";
import "./Login.css";

/** The link in the email carries a key, and the key says whose it is */
function emailIn(key) {
  try {
    return JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email ?? null;
  } catch {
    return null;
  }
}

export default function Reset({ done = false }) {
  const [params] = useSearchParams();
  const [key] = useState(() => params.get("token") ?? "");
  const email = emailIn(key);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [error, setError] = useState({});
  const [busy, setBusy] = useState(false);
  const him = useRef(null);
  const navigate = useNavigate();
  const words = useRef(null);
  const onStart = useFadeIn(words, done);
  useEffect(() => {
    document.title = `${done ? "Password changed" : "Choose a new password"}, CodeStream IDE`;
  }, [done]);
  const wrong = (next) => (him.current?.shake(), setError(next));

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (first.length < 8) return wrong({ first: "Use at least 8 characters." });
    if (first !== second) return wrong({ second: "The two passwords are not the same." });
    setBusy(true);
    try {
      await api("/reset-password", { method: "POST", token: null, body: { email, token: key, newPassword: first } });
      navigate("/reset-success", { replace: true, viewTransition: true });
    } catch (problem) {
      wrong({ all: problem.message === "Invalid or expired token" ? "This link has been used or is too old. Ask for a new one." : problem.message });
      setBusy(false);
    }
    return undefined;
  };
  return (
    <div className="sign wrap">
      <Seated ref={him} onStart={onStart} className="sign-him" />
      {done ? (
        <div ref={words} className="sign-form">
          <svg className="big-tick" viewBox="0 0 56 56" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="28" cy="28" r="25" /><path d="m18 28.500 7 7 13.500-14.500" /></svg>
          <h1>Your password is changed</h1><p className="lead">Sign in with the new one from now on.</p>
          <Link to="/login" viewTransition className="btn gold">Sign in</Link>
        </div>
      ) : !email ? (
        <div ref={words} className="sign-form"><h1>This link is not complete</h1><p className="lead">Open it straight from the email, or ask for a new one on the sign-in page.</p><Link to="/login" viewTransition className="btn gold">Go to sign in</Link></div>
      ) : (
        <form ref={words} className="sign-form" noValidate onSubmit={submit} onFocus={(e) => e.target.matches("input") && him.current?.aside(e.target.type === "password")} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && him.current?.aside(false)}>
          <h1>Choose a new password</h1><p className="lead">For <b>{email}</b></p>
          {error.all && <p className="note bad" role="alert">{error.all}</p>}
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <Password id="first" label="New password" hint="at least 8 characters" autoComplete="new-password" value={first} onChange={(e) => setFirst(e.target.value)} error={error.first} onShown={(on) => him.current?.aside(!on)} />
          <Password id="second" label="The same password again" autoComplete="new-password" value={second} onChange={(e) => setSecond(e.target.value)} error={error.second} onShown={(on) => him.current?.aside(!on)} />
          <button className="btn gold" disabled={busy}>{busy ? "One moment" : "Change my password"}</button>
        </form>
      )}
    </div>
  );
}
export const ResetDone = () => <Reset done />;
