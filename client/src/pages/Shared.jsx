import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { paint } from "../lib/paint";
import { extensionOf, languageName } from "../lib/names";
import { calm, gsap } from "../lib/scroll";
import { api } from "../lib/session";
import { day } from "../ui/SavedList";
import { toast } from "../ui/feedback";
import { Arrow, Copy } from "../ui/icons";
import "./Shared.css";

export default function Shared() {
  const { id } = useParams();
  const [found, setFound] = useState(null);
  const [error, setError] = useState("");
  const card = useRef(null);
  useEffect(() => {
    api(`/shared-data/${encodeURIComponent(id)}`).then((r) => {
      setFound(r);
      document.title = `${r.name}, CodeStream IDE`;
    }).catch((e) => setError(e.status === 404 ? "This link does not lead to a program. It may be incomplete, or its owner may have left." : e.message));
  }, [id]);
  // The sheet lands on the desk once
  useLayoutEffect(() => {
    if (found && !calm) gsap.from(card.current, { y: -70, rotationX: 24, rotation: -1.6, autoAlpha: 0, transformPerspective: 1200, transformOrigin: "50% 0", duration: 1, ease: "back.out(1.1)", clearProps: "all" });
  }, [found]);
  if (error) return <div className="wrap shared"><h1>Nothing here</h1><p className="lead">{error}</p><Link className="btn gold" viewTransition to="/editor">Open the editor</Link></div>;
  if (!found) return <div className="wrap shared" aria-busy="true" />;
  const lines = found.code.replace(/\n$/, "").split("\n");
  return (
    <div className="wrap shared">
      <header><div><h1>{found.name}</h1><p>{languageName(found.lang)}{found.created ? `, shared on ${day(found.created)}` : ""}</p></div>
        <div className="row"><button className="btn" onClick={() => navigator.clipboard.writeText(found.code).then(() => toast("Code copied."))}><Copy /> Copy</button><Link className="btn gold" viewTransition to={`/editor?shared=${encodeURIComponent(id)}`}>Open in the editor <Arrow className="nudge" /></Link></div></header>
      <figure className="sheet" ref={card}><figcaption>{found.name.replace(/\.\w+$/, "")}.{extensionOf(found.lang)}</figcaption>
        <pre tabIndex={0} aria-label="The code"><code>{lines.map((line, i) => <span className="row-of-code" key={i}>{paint(line, found.lang === "Python" ? "py" : "c")}{"\n"}</span>)}</code></pre></figure>
    </div>
  );
}
