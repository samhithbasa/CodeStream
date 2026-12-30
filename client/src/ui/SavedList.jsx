import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { languageName } from "../lib/names";
import { api, getToken, loginPath, useSession } from "../lib/session";
import { ask, toast } from "./feedback";
import { BigFolder } from "./Folder";
import { Close, Pen, Share, Trash } from "./icons";
import "./Work.css";

export const day = (date) => new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const copy = async (link, said) => {
  try {
    await navigator.clipboard.writeText(link);
    toast(said);
  } catch {
    toast(link);
  }
};

const KINDS = {
  programs: {
    title: "Saved programs", one: "program", list: "/saved-codes", get: (id) => `/get-code/${id}`, rename: (id) => `/rename-code/${id}`, remove: (id) => `/delete-code/${id}`,
    tag: (r) => languageName(r.lang), warning: "It cannot be brought back. Links you have shared keep working.",
    async share(r) {
      const { shareId } = await api(`/share-code/${r.id}`, { method: "POST" });
      await copy(`${location.origin}/shared/${shareId}`, "Link copied. Anyone who has it can read this program.");
    },
  },
  apps: {
    title: "Your apps", one: "app", list: "/api/apps", get: (id) => `/api/apps/${id}`, rename: (id) => `/api/apps/${id}`, remove: (id) => `/api/apps/${id}`,
    tag: (r) => ({ react: "React", node: "Node", python: "Python" })[r.kind], warning: "Its link stops working, and its database is deleted with it.",
    share: (r) => (r.live ? copy(r.live.url, "Link copied. Anyone who has it can use the app.") : toast("Publish the app first. Then it has a link.", true)),
  },
  projects: {
    title: "Your projects", one: "project", list: "/api/frontend/projects", get: (id) => `/api/frontend/project/${id}`, rename: (id) => `/api/frontend/rename/${id}`, remove: (id) => `/api/frontend/project/${id}`,
    tag: (r) => `${r.fileCount} files`, warning: "Its link stops working and it cannot be brought back.",
    share: (r) => copy(r.shareUrl, "Link copied. Anyone who has it can open the page."),
  },
};

/** What someone has saved. `onOpen` gets the whole record; `onPick` only the entry in the list. */
export default function SavedList({ kind, onOpen, onPick, onGone, onRenamed, onCount }) {
  const k = KINDS[kind];
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  useEffect(() => {
    api(k.list).then((all) => setList(all)).catch((e) => setError(e.message));
  }, [k]);
  useEffect(() => void (list && onCount?.(list.length)), [list, onCount]);
  const attempt = (work) => work().catch((e) => toast(e.message, true));
  if (error) return <p className="note bad">{error}</p>;
  if (!list) return <p className="empty">Fetching your {kind}</p>;
  if (!list.length) return <p className="empty">Nothing saved yet. Press Save in the editor and your {k.one} will be here.</p>;
  const shown = list.filter((r) => String(r.name).toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      {list.length > 8 && <div className="find"><input className="input" type="search" aria-label={`Search your ${kind}`} placeholder="Search by name" value={find} onChange={(e) => setFind(e.target.value)} /></div>}
      {!shown.length && <p className="empty">No name matches “{find}”.</p>}
      <ul className="files-grid" data-lenis-prevent>
        {shown.map((r, i) => (
          <li key={r.id} style={{ "--i": Math.min(i, 11) }}>
            <button className="what" title={r.name} onClick={() => (onPick ? onPick(r) : attempt(async () => onOpen(await api(k.get(r.id)))))}><BigFolder size={0.42} sheets={1}>{k.tag(r)}</BigFolder><b>{r.name}</b></button>
            <div className="meta"><span>{day(r.updatedAt ?? r.createdAt)}</span>
              <div className="acts">
                <button className="icon-btn" aria-label={`Copy a link to ${r.name}`} title="Copy link" onClick={() => attempt(() => k.share(r))}><Share size={16} /></button>
                <button className="icon-btn" aria-label={`Rename ${r.name}`} title="Rename" onClick={() => attempt(async () => {
                  const name = await ask({ title: `Rename ${k.one}`, field: "New name", value: r.name, yes: "Rename" });
                  if (!name || name === r.name) return;
                  await api(k.rename(r.id), { method: "PUT", body: { name } });
                  setList((all) => all.map((x) => (x.id === r.id ? { ...x, name } : x)));
                  onRenamed?.(r.id, name);
                })}><Pen size={16} /></button>
                <button className="icon-btn" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => attempt(async () => {
                  if (!(await ask({ title: `Delete ${r.name}?`, text: k.warning, yes: "Delete", bad: true }))) return;
                  await api(k.remove(r.id), { method: "DELETE" });
                  setList((all) => all.filter((x) => x.id !== r.id));
                  onGone?.(r.id);
                })}><Trash size={16} /></button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Whether there is anything in the folder beside "Saved", and how often something landed in it */
export function useFolder(kind) {
  const { user } = useSession();
  const [state, setState] = useState({ full: false, fills: 0 });
  useEffect(() => {
    if (user) api(KINDS[kind].list).then((all) => setState((s) => ({ ...s, full: s.full || all.length > 0 }))).catch(() => {});
    else setState({ full: false, fills: 0 });
  }, [user, kind]);
  const [does] = useState(() => ({ landed: () => setState((s) => ({ full: true, fills: s.fills + 1 })), count: (n) => setState((s) => (s.full === n > 0 ? s : { full: n > 0, fills: 0 })) }));
  return [state, does];
}

/** Comes down from the button it belongs to, while the page behind it goes dull */
export function SavedDialog({ kind, back, open, onClose, anchor, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const d = ref.current;
    if (!open) return void (d.open && d.close());
    const place = () => {
      const b = anchor.current.getBoundingClientRect();
      const wide = Math.min(620, innerWidth - 32);
      const x = Math.max(16, Math.min(b.left - 24, innerWidth - wide - 16));
      d.style.setProperty("--x", `${x}px`);
      d.style.setProperty("--y", `${b.bottom + 14}px`);
      d.style.setProperty("--notch", `${b.left + b.width / 2 - x - 7}px`);
    };
    place();
    if (!d.open) d.showModal();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, anchor]);
  return (
    <dialog ref={ref} className="drawer" aria-label={KINDS[kind].title} data-lenis-prevent onCancel={(e) => e.target === ref.current && (e.preventDefault(), onClose())}
      onMouseDown={(e) => {
        const b = ref.current.getBoundingClientRect();
        if (e.target === ref.current && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) onClose();
      }}>
      {open && (
        <>
          <div className="dialog-head"><h2>{KINDS[kind].title}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Close /></button></div>
          {getToken() ? <SavedList kind={kind} {...rest} />
            : <div className="empty"><p>Sign in to save your {kind} and find them here.</p><br /><Link className="btn gold" viewTransition to={loginPath(back)}>Sign in</Link></div>}
        </>
      )}
    </dialog>
  );
}
