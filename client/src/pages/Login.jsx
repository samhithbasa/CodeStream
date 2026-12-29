import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { calm } from "../lib/scroll";
import { api, safePath, signIn, useSession } from "../lib/session";
import Password from "../ui/Password";
import Seated, { useFadeIn } from "../ui/Seated";
import { toast } from "../ui/feedback";
import { Arrow } from "../ui/icons";
import "./Login.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const Google = () => (
  <svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9A24 24 0 0 0 2.6 13.2l8 6.2C12.500 13.700 17.700 9.500 24 9.500z" /><path fill="#4285F4" d="M47 24.500c0-1.600-.1-3.100-.4-4.500H24v9h13a11 11 0 0 1-4.800 7.200l7.700 6C44.400 38 47 31.900 47 24.500z" /><path fill="#FBBC05" d="M10.500 28.600a14.500 14.500 0 0 1 0-9.200l-7.900-6.200a24 24 0 0 0 0 21.600z" /><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-5 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-7.900 6.200A24 24 0 0 0 24 48z" /></svg>
);

export default function Login() {
  const [params, setParams] = useSearchParams();
  const joining = params.get("mode") === "register";
  const back = safePath(params.get("redirect"), "/editor");
  const [step, setStep] = useState("form"); // form, code, forgot, sent
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState({});
  const [busy, setBusy] = useState(false);
  const { user } = useSession();
  const him = useRef(null);
  const form = useRef(null);
  const peek = useRef(false);
  const leaving = useRef(false);
  const navigate = useNavigate();

  useEffect(() => void (document.title = `${joining ? "Create an account" : "Sign in"}, CodeStream IDE`), [joining]);
  useEffect(() => {
    if (user && !leaving.current) navigate(back, { replace: true });
  }, [user, back, navigate]);

  const onStart = useFadeIn(form, `${joining}-${step}`);
  const change = () => {
    him.current?.spin();
    setStep("form");
    setError({});
    const next = new URLSearchParams(params);
    if (joining) next.delete("mode");
    else next.set("mode", "register");
    setParams(next, { replace: true });
  };

  // While a password is typed he turns his chair away
  const watch = (e) => him.current?.aside(e.target.id === "password" && !peek.current);
  const rest = (e) => !e.currentTarget.contains(e.relatedTarget) && him.current?.aside(false);
  const wrong = (next) => {
    him.current?.shake();
    setError(next);
    setBusy(false);
  };

  const enter = async (mail, secret) => {
    const { token } = await api("/login", { method: "POST", token: null, body: { email: mail, password: secret } });
    him.current?.aside(false);
    leaving.current = true;
    await signIn(token);
    await new Promise((r) => setTimeout(r, calm ? 0 : 750)); // he turns back first
    toast(joining ? "Welcome to CodeStream." : "You are signed in.");
    navigate(back, { replace: true, viewTransition: true });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const mail = email.trim();
    if (step !== "code" && !EMAIL.test(mail)) return wrong({ email: mail ? "This does not look like an email address." : "Please type your email address." });
    if (step === "form" && !password) return wrong({ password: "Please type your password." });
    if (step === "form" && joining && password.length < 8) return wrong({ password: "Use at least 8 characters." });
    if (step === "code" && !/^\d{6}$/.test(code)) return wrong({ code: "The code has 6 digits." });
    setError({});
    setBusy(true);
    try {
      if (step === "forgot") {
        const answer = await api("/forgot-password", { method: "POST", token: null, body: { email: mail } });
        if (answer.simulated) return wrong({ all: "The email could not be sent right now. Please try again in a few minutes." });
        setStep("sent");
      } else if (!joining) {
        await enter(mail, password);
        return undefined;
      } else if (step === "form") {
        await sendCode(mail);
      } else {
        await api("/verify-otp", { method: "POST", token: null, body: { email: mail, otp: code, loginPassword: password } });
        await enter(mail, password);
        return undefined;
      }
    } catch (problem) {
      const text = { "Invalid OTP": "This code is not right. Check the newest email.", "OTP expired": "This code is too old. Send a new one.", "Email already registered": "There is already an account with this email. Sign in instead.", "Email not found": "There is no account with this email.", "Invalid email or password": "The email or the password is not right." }[problem.message] ?? problem.message;
      return wrong({ [step === "code" ? "code" : "all"]: text });
    }
    setBusy(false);
    return undefined;
  };
  const sendCode = async (mail) => {
    const answer = await api("/send-otp", { method: "POST", token: null, body: { email: mail } });
    if (answer.simulated) throw new Error("The email with your code could not be sent right now. Please try again in a few minutes, or use Google.");
    setStep("code");
  };

  const heads = { form: joining ? ["Create your account", "Save your programs and publish web pages."] : ["Welcome back", "Sign in to save your work and open it anywhere."], code: ["Check your email", <>We sent a 6-digit code to <b>{email.trim()}</b>. It works for 5 minutes.</>], forgot: ["Forgot your password?", "Type your email and we will send you a link to choose a new one."], sent: ["Check your email", <>We sent a link to <b>{email.trim()}</b>. It works for one hour.</>] };
  const [title, text] = heads[step];
  return (
    <div className="sign wrap">
      <Seated ref={him} onStart={onStart} className="sign-him" />
      <form ref={form} className="sign-form" noValidate onSubmit={submit} onFocus={(e) => e.target.matches("input") && watch(e)} onBlur={rest} key={`${joining}-${step}`}>
        <h1>{title}</h1>
        <p className="lead">{text}</p>
        {error.all && <p className="note bad" role="alert">{error.all}</p>}
        {(step === "form" || step === "forgot") && (
          <div className="field"><label htmlFor="email">Email</label><input id="email" className="input" type="email" autoComplete="email" autoFocus={step === "forgot"} value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(error.email)} />{error.email && <span className="error" role="alert">{error.email}</span>}</div>
        )}
        {step === "form" && <Password id="password" label="Password" hint={joining ? "at least 8 characters" : ""} autoComplete={joining ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} error={error.password} onShown={(on) => ((peek.current = on), him.current?.aside(!on && document.activeElement?.id === "password"))} />}
        {step === "code" && <div className="field"><label htmlFor="code">Code</label><input id="code" className="input code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-invalid={Boolean(error.code)} />{error.code && <span className="error" role="alert">{error.code}</span>}</div>}
        {step !== "sent" && <button className="btn gold" disabled={busy}>{busy ? "One moment" : { form: joining ? "Send me a code" : "Sign in", code: "Create my account", forgot: "Send the link" }[step]} <Arrow className="nudge" /></button>}
        {step === "form" && !joining && <button type="button" className="as-link" onClick={() => (setStep("forgot"), setError({}))}>Forgot your password?</button>}
        {step === "form" && <><div className="or"><span>or</span></div><a className="btn" href={`/auth/google?redirect=${encodeURIComponent(back)}`}><Google /> Continue with Google</a></>}
        {step === "code" && <p className="sign-more">Nothing there? Look in the spam folder, or <button type="button" className="as-link" onClick={() => sendCode(email.trim()).then(() => toast("A new code is on its way."), (p) => wrong({ code: p.message }))}>send a new code</button>.</p>}
        {step === "form" ? <p className="sign-more">{joining ? "Already have an account?" : "New here?"} <button type="button" className="as-link" onClick={change}>{joining ? "Sign in" : "Create an account"}</button></p>
          : <button type="button" className="as-link" onClick={() => (setStep("form"), setError({}))}>Back</button>}
      </form>
    </div>
  );
}
