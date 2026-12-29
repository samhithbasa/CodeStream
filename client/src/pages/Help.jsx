import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { calm, gsap } from "../lib/scroll";
import { TOPICS } from "./helpTopics";
import { Search } from "../ui/icons";
import "./Help.css";

const words = (html) => html.replace(/<[^>]+>/g, " ");
const ALL = TOPICS.flatMap(([group, items]) => items.map(([id, title, body]) => ({ group, id, title, body, text: `${title} ${words(body)} ${group}`.toLowerCase() })));

export default function Help() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const list = useRef(null);
  const navigate = useNavigate();
  const chosen = params.get("topic") ?? ALL[0].id;
  useEffect(() => void (document.title = "Help, CodeStream IDE"), []);
  const found = useMemo(() => {
    const parts = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length) return null;
    const score = (t) => parts.reduce((n, p) => n + (t.title.toLowerCase().includes(p) ? 5 : 1), 0);
    return ALL.filter((t) => parts.every((p) => t.text.includes(p))).sort((a, b) => score(b) - score(a));
  }, [q]);
  const shown = found ?? ALL.filter((t) => t.id === chosen);
  const key = shown.map((t) => t.id).join();
  useEffect(() => {
    if (!calm && list.current?.children.length) gsap.fromTo(list.current.children, { autoAlpha: 0, x: 34 }, { autoAlpha: 1, x: 0, duration: 0.55, ease: "power3.out", stagger: 0.05, overwrite: true, clearProps: "transform" });
  }, [key]);
  const pick = (id) => {
    setQ("");
    setParams({ topic: id }, { replace: true, preventScrollReset: true });
  };
  return (
    <div className="wrap helps">
      <h1>What do you need help with?</h1>
      <div className="ask"><Search size={24} /><input type="search" aria-label="Search the help" placeholder="Search, for example: share, password, input" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="help-cols">
        <nav aria-label="Topics">{TOPICS.map(([group, items]) => <div key={group}><h2>{group}</h2><ul>{items.map(([id, title]) => <li key={id}><button aria-current={!found && id === chosen ? "true" : undefined} onClick={() => pick(id)}>{title}</button></li>)}</ul></div>)}</nav>
        <div className="answers" ref={list} aria-live="polite">
          {/* The texts are our own, written in helpTopics.js */}
          {shown.map((t) => <article key={t.id} className="sheet"><h3>{t.title}</h3><div dangerouslySetInnerHTML={{ __html: t.body }} onClick={(e) => {
            const to = e.target.closest("a")?.getAttribute("href");
            if (to && !e.ctrlKey && !e.metaKey) (e.preventDefault(), navigate(to, { viewTransition: true }));
          }} /></article>)}
          {!shown.length && <p className="note">Nothing about “{q}” yet. Try another word, or <Link className="link" viewTransition to="/contact">write to us</Link>.</p>}
          <p className="more" key="more">Did this not help? <Link className="link" viewTransition to="/contact">Write to us</Link> and tell us what you tried.</p>
        </div>
      </div>
    </div>
  );
}
