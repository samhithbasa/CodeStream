import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, forgetSession, loginPath, signOut, useSession } from "../lib/session";
import { useReveal } from "../lib/useReveal";
import Password from "../ui/Password";
import SavedList, { day } from "../ui/SavedList";
import { BigFolder } from "../ui/Folder";
import { Dialog, toast } from "../ui/feedback";
import { Out, User } from "../ui/icons";
import "./Profile.css";

function Shelf({ name, count, open, onClick, controls }) {
  return (
    <button className={`big-folder${open ? " open" : ""}`} aria-expanded={open} aria-controls={controls} onClick={onClick}>
      <BigFolder open={open} />
      <b>{name}</b><span className="many">{count === null ? " " : count === 1 ? "1 saved" : `${count} saved`}</span>
    </button>
  );
}

export default function Profile() {
  const { ready, user } = useSession();
  const [stats, setStats] = useState(null);
  const [apps, setApps] = useState(null);
  const [open, setOpen] = useState("programs");
  const [counts, setCounts] = useState({});
  const [leaving, setLeaving] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const page = useReveal([Boolean(user)]);
  useEffect(() => void (document.title = "Your profile, CodeStream IDE"), []);
  useEffect(() => {
    if (user) api("/api/user-stats").then((d) => setStats(d.stats)).catch((e) => toast(e.message, true));
    if (user) api("/api/apps").then((l) => setApps(l.length)).catch(() => {});
  }, [user]);
  const counted = useCallback((n) => setCounts((c) => ({ ...c, [open]: n })), [open]);
  if (!ready) return <div className="wrap profile" />;
  if (!user) return <Navigate to={loginPath("/profile")} replace />;

  const remove = async (e) => {
    e.preventDefault();
    if (!user.isGoogleAuth && !password) return setError("Please type your password.");
    setBusy(true);
    try {
      await api("/api/delete-account", { method: "DELETE", body: { password } });
      toast("Your account and everything in it is deleted.");
      navigate("/", { replace: true });
      forgetSession();
    } catch (problem) {
      setError(problem.message === "Incorrect password" ? "This password is not right." : problem.message);
      setBusy(false);
    }
    return undefined;
  };
  const toggle = (which) => setOpen(open === which ? "" : which);
  return (
    <div className="wrap profile" ref={page}>
      <header data-rise>
        {user.picture ? <img src={user.picture} alt="" referrerPolicy="no-referrer" width="84" height="84" /> : <span className="face"><User size={36} /></span>}
        <div><h1>Your work</h1><p>{user.email}{stats?.memberSince ? `, here since ${day(stats.memberSince)}` : ""}</p></div>
        <button className="btn" onClick={() => signOut().then(() => (navigate("/"), toast("You are signed out.")))}><Out /> Sign out</button>
      </header>
      <div className="folders" data-rise>
        <Shelf name="Programs" count={counts.programs ?? stats?.codeCount ?? null} open={open === "programs"} onClick={() => toggle("programs")} controls="inside" />
        <Shelf name="Web projects" count={counts.projects ?? stats?.projectCount ?? null} open={open === "projects"} onClick={() => toggle("projects")} controls="inside" />
        <Shelf name="Apps" count={counts.apps ?? apps} open={open === "apps"} onClick={() => toggle("apps")} controls="inside" />
      </div>
      <div id="inside" className="inside">{open && <SavedList key={open} kind={open} onCount={counted} onPick={(r) => navigate(`${{ programs: "/editor", projects: "/frontend-editor", apps: "/studio" }[open]}?open=${r.id}`, { viewTransition: true })} />}</div>
      <section className="goodbye" data-rise>
        <div><h2>Delete your account</h2><p>Your programs, projects, apps with their databases, uploaded files and shared links are deleted with it. This cannot be undone.</p></div>
        <button className="btn bad" onClick={() => (setLeaving(true), setPassword(""), setError(""))}>Delete account</button>
      </section>
      <Dialog open={leaving} onClose={() => setLeaving(false)} label="Delete your account">
        <form onSubmit={remove}><h2>Delete your account?</h2><p>Everything you saved here goes with it, and shared links stop working.</p>
          {user.isGoogleAuth ? error && <p className="note bad" role="alert">{error}</p> : <Password id="goodbye" label="Your password" autoComplete="current-password" value={password} onChange={(e) => (setPassword(e.target.value), setError(""))} error={error} />}
          <div className="row"><button type="button" className="btn plain" onClick={() => setLeaving(false)}>Keep it</button><button className="btn bad" disabled={busy}>Delete everything</button></div></form>
      </Dialog>
    </div>
  );
}
