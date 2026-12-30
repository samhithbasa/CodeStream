import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/session";
import Password from "../ui/Password";
import { day } from "../ui/SavedList";
import { Dialog, ask, toast } from "../ui/feedback";
import "./Login.css";
import "./Admin.css";

const STATUS = { open: "Open", "in-progress": "In progress", resolved: "Resolved" };
const KEY = "adminToken";

export default function Admin() {
  const [token, setToken] = useState(() => localStorage.getItem(KEY));
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState(null);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  useEffect(() => void (document.title = "Messages, CodeStream IDE"), []);
  const out = useCallback(() => (localStorage.removeItem(KEY), setToken(null), setList(null)), []);
  const call = useCallback((path, options) => api(path, { ...options, token }).catch((e) => {
    if (e.status === 401 || e.status === 403) out();
    throw e;
  }), [token, out]);
  const load = useCallback(() => call("/api/admin/tickets").then(setList).catch((e) => setError(e.status === 401 || e.status === 403 ? "Please sign in again." : e.message)), [call]);
  useEffect(() => void (token && load()), [token, load]);

  if (!token) {
    return (
      <div className="wrap admin-in"><form className="sign-form" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const { token: key } = await api("/admin-login", { method: "POST", token: null, body: { username: name, password: secret } });
          localStorage.setItem(KEY, key);
          setError("");
          setSecret("");
          setToken(key);
        } catch (problem) {
          setError(problem.message === "Invalid credentials" ? "The name or the password is not right." : problem.message);
        }
      }}><h1>Messages</h1><p className="lead">For the people who run CodeStream.</p>{error && <p className="note bad" role="alert">{error}</p>}
        <div className="field"><label htmlFor="admin">Name</label><input id="admin" className="input" autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <Password id="secret" label="Password" autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value)} /><button className="btn gold">Sign in</button></form></div>
    );
  }
  const rows = (list ?? []).filter((t) => filter === "all" || t.status === filter);
  const update = async (t, status, notes) => {
    try {
      await call(`/api/admin/tickets/${t._id}`, { method: "PUT", body: { status, resolutionNotes: notes } });
      toast(status === "open" ? "Saved." : "Saved. The sender gets an email about it.");
      setShown(null);
      load();
    } catch (e) {
      toast(e.message, true);
    }
  };
  return (
    <div className="wrap admin">
      <Builders call={call} />
      <header><h1>Messages</h1><div><button className="btn small" onClick={load}>Reload</button><button className="btn small plain" onClick={out}>Sign out</button></div></header>
      <div className="langs" role="group" aria-label="Show">{[["all", "All"], ...Object.entries(STATUS)].map(([k, t]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{t} {list && <span>{k === "all" ? list.length : list.filter((x) => x.status === k).length}</span>}</button>)}</div>
      {error && <p className="note bad">{error}</p>}
      {list && !rows.length ? <p className="empty">No messages here.</p> : (
        <div className="table"><table><thead><tr><th>Status</th><th>From</th><th>About</th><th>Message</th><th>Received</th></tr></thead><tbody>
          {rows.map((t) => <tr key={t._id}><td><span className={`tag ${t.status}`}>{STATUS[t.status] ?? t.status}</span></td><td><b>{t.name}</b><br />{t.email}</td><td>{t.subject}</td><td><button className="as-link" onClick={() => setShown(t)}>{String(t.message ?? "").slice(0, 80) || "Open"}</button></td><td>{t.createdAt ? day(t.createdAt) : ""}</td></tr>)}
        </tbody></table></div>)}
      <Dialog open={Boolean(shown)} onClose={() => setShown(null)} label="Message" wide>{shown && <Ticket t={shown} onSave={update} onDelete={async () => {
        if (!(await ask({ title: `Delete the message from ${shown.name}?`, text: "The sender gets an email about it.", yes: "Delete", bad: true }))) return;
        call(`/api/admin/tickets/${shown._id}`, { method: "DELETE" }).then(() => (setShown(null), load(), toast("Deleted."))).catch((e) => toast(e.message, true));
      }} onClose={() => setShown(null)} />}</Dialog>
    </div>
  );
}
/** Who may run a backend on this server */
function Builders({ call }) {
  const [people, setPeople] = useState([]);
  const load = useCallback(() => call("/api/admin/publishers").then(setPeople).catch((e) => toast(e.message, true)), [call]);
  useEffect(() => void load(), [load]);
  const set = async (p, allowed) => {
    if (!allowed && p.permission === "yes" && !(await ask({ title: `Take the approval from ${p.email}?`, text: "Their published backends go to sleep and stay asleep until you approve them again.", yes: "Take it back", bad: true }))) return;
    call(`/api/admin/publishers/${p.id}`, { method: "PUT", body: { allowed } }).then(() => (load(), toast(allowed ? `${p.email} can run backends now.` : "Saved."))).catch((e) => toast(e.message, true));
  };
  return (
    <section className="builders"><h2>Who can run backends</h2><p>Their code runs on this server, so approve only people you know.</p>
      {people.length ? <ul>{people.map((p) => <li key={p.id}><div><b>{p.email}</b>{p.note && <p>{p.note}</p>}</div><span className={`tag ${p.permission === "asked" ? "open" : ""}`}>{{ asked: "Waiting", yes: "Approved", no: "Refused" }[p.permission]}</span>
        {p.permission !== "yes" && <button className="btn small gold" onClick={() => set(p, true)}>Approve</button>}{p.permission !== "no" && <button className="btn small" onClick={() => set(p, false)}>{p.permission === "yes" ? "Take back" : "Refuse"}</button>}</li>)}</ul> : <p className="empty">Nobody has asked yet.</p>}
    </section>
  );
}
function Ticket({ t, onSave, onDelete, onClose }) {
  const [status, setStatus] = useState(t.status);
  const [notes, setNotes] = useState(t.resolutionNotes ?? "");
  return (
    <div className="ticket"><h2>{t.name}</h2><p><a className="link" href={`mailto:${t.email}`}>{t.email}</a>, {t.subject}, {t.ticketId}</p><blockquote>{t.message}</blockquote>
      <div className="field"><label htmlFor="status">Status</label><select id="status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="field"><label htmlFor="notes">Answer <span className="hint">goes into the email</span></label><textarea id="notes" className="input" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <div className="row"><button className="btn bad" onClick={onDelete}>Delete</button><button className="btn plain" onClick={onClose}>Close</button><button className="btn gold" onClick={() => onSave(t, status, notes)}>Save</button></div></div>
  );
}
