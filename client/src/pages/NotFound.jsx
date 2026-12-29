import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { burnTo } from "../lib/burn";
import Stage from "../ui/Stage";
import "./NotFound.css";

export default function NotFound() {
  const him = useRef({ tall: 0.56, floor: 0.97, from: -140 }).current;
  const navigate = useNavigate();
  useEffect(() => {
    document.title = "Page not found, CodeStream IDE";
    // He walks up and down, looking for the page
    let right = true;
    const walk = () => {
      him.at = window.innerWidth * (right ? 0.7 : 0.3);
      him.look = right ? 24 : -24;
      right = !right;
    };
    walk();
    const id = setInterval(walk, 5200);
    return () => clearInterval(id);
  }, [him]);
  const home = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    import("./Home").then(() => burnTo(async () => {
      navigate("/", { flushSync: true });
      for (let i = 0; i < 40 && !document.querySelector(".hero"); i += 1) await new Promise((r) => setTimeout(r, 20));
    }));
  };
  return (
    <div className="lost">
      <span className="lost-404" aria-hidden="true">404</span>
      <Stage view="walk" state={him} />
      <div className="lost-copy"><h1>There is no page here</h1><p className="lead">The address may be mistyped, or the page has moved.</p><Link to="/" className="btn gold" onClick={home}>Go to the start page</Link></div>
    </div>
  );
}
