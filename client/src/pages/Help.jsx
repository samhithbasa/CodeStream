import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { calm, gsap, scrollToTarget } from "../lib/scroll";
import { Scene } from "../ui/Demos";
import { BigFolder } from "../ui/Folder";
import Stage from "../ui/Stage";
import { TOPICS } from "./helpTopics";
import { Search } from "../ui/icons";
import "./Help.css";

const words = (html) => html.replace(/<[^>]+>/g, " ");
const ALL = TOPICS.flatMap(([group, items]) => items.map(([id, title, body]) => ({ group, id, title, body, text: `${title} ${words(body)} ${group}`.toLowerCase() })));
const ROOM = "(min-width: 1120px)"; // there is space for him beside the answer

export default function Help() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [room, setRoom] = useState(() => matchMedia(ROOM).matches);
  const papers = useRef(null);
  const answer = useRef(null);
  const him = useRef({ tall: 0.9, floor: 0.95, at: 232, present: 0, face: -0.3, look: -18, side: 1 }).current;
  const navigate = useNavigate();
  useEffect(() => {
    document.title = "Help, CodeStream IDE";
    const query = matchMedia(ROOM);
    const change = () => setRoom(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const found = useMemo(() => {
    const parts = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length) return null;
    const score = (t) => parts.reduce((n, p) => n + (t.title.toLowerCase().includes(p) ? 5 : 1), 0);
    return ALL.filter((t) => parts.every((p) => t.text.includes(p))).sort((a, b) => score(b) - score(a));
  }, [q]);
  const wanted = ALL.find((t) => t.id === params.get("topic")) ?? ALL[0];
  const list = found ?? ALL.filter((t) => t.group === wanted.group);
  const topic = list.find((t) => t.id === wanted.id) ?? list[0];
  const show = (id) => setParams({ topic: id }, { replace: true, preventScrollReset: true });

  // The papers come out of the folder that was opened
  const pile = found ? "found" : wanted.group;
  useLayoutEffect(() => {
    if (calm || !papers.current) return undefined;
    const folder = document.querySelector('.shelf [aria-pressed="true"]');
    const from = folder && !found ? folder.getBoundingClientRect() : null;
    const tween = gsap.from([...papers.current.children], {
      x: (i, el) => (from ? from.left + from.width / 2 - el.getBoundingClientRect().left - el.offsetWidth / 2 : 0), y: from ? -120 : 14, rotate: (i) => (from ? (i % 2 ? 7 : -7) : 0), scale: from ? 0.35 : 1, opacity: 0,
      duration: 0.7, ease: "power3.out", stagger: 0.05, clearProps: "all",
    });
    return () => void tween.progress(1).kill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pile]);

  // He raises his hand to a new answer, and lets the visitor read it in peace
  useEffect(() => {
    if (!topic || calm) return undefined;
    gsap.fromTo(answer.current, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.55, ease: "power3.out", clearProps: "all", overwrite: true });
    if (q) return undefined;
    him.present = 1;
    const down = setTimeout(() => (him.present = 0), 3200);
    return () => clearTimeout(down);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic?.id]);

  const open = (group) => {
    setQ("");
    if (group !== topic?.group || found) show(ALL.find((t) => t.group === group).id);
  };
  const read = (id) => {
    show(id);
    if (innerWidth < 860) requestAnimationFrame(() => scrollToTarget(answer.current, -84));
  };
  return (
    <div className="wrap helps">
      <h1>What do you need help with?</h1>
      <div className="ask"><Search size={24} /><input type="search" aria-label="Search the help" placeholder="Search, for example: share, password, input" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className={room && !calm ? "with-him" : undefined}><div>
      <div className="shelf" role="group" aria-label="Topics">
        {TOPICS.map(([group]) => <button key={group} aria-pressed={!found && group === wanted.group} onClick={() => open(group)}><BigFolder size={0.5} open={!found && group === wanted.group} /><b>{group}</b></button>)}
      </div>
      <div className="help-cols">
        <div className="papers" ref={papers} key={pile}>{list.map((t) => <button key={t.id} aria-current={t.id === topic.id ? "true" : undefined} onClick={() => read(t.id)}>{t.title}</button>)}</div>
        <div className="answers" aria-live="polite">
          {/* The texts are our own, written in helpTopics.js */}
          {topic ? <article key={topic.id} ref={answer} className="sheet"><Scene of={topic.id} /><h2>{topic.title}</h2><div className="answer-text" dangerouslySetInnerHTML={{ __html: topic.body }} onClick={(e) => {
            const to = e.target.closest("a")?.getAttribute("href");
            if (to && !e.ctrlKey && !e.metaKey) (e.preventDefault(), navigate(to, { viewTransition: true }));
          }} /></article> : <p className="note">Nothing about “{q}” yet. Try another word, or <Link className="link" viewTransition to="/contact">write to us</Link>.</p>}
          <p className="more">Did this not help? <Link className="link" viewTransition to="/contact">Write to us</Link> and tell us what you tried.</p>
        </div>
      </div></div>
        {room && !calm && <Stage view="walk" state={him} className="help-him" />}
      </div>
    </div>
  );
}
