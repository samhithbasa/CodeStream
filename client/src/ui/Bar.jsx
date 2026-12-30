import { useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import logo from "../assets/logo.webp";
import { calm, gsap } from "../lib/scroll";
import { loginPath, signOut, useSession } from "../lib/session";
import { setDark, useDark } from "../lib/theme";
import { Close, Menu, Moon, Out, Sun, User } from "./icons";
import { toast } from "./feedback";

export const PAGES = [["/", "Home"], ["/features", "Features"], ["/editor", "Code editor"], ["/frontend-editor", "Web playground"], ["/studio", "App studio"], ["/help", "Help"]];

export function Brand() {
  return <Link to="/" viewTransition className="brand"><img src={logo} alt="" width="38" height="38" /><span>CodeStream</span></Link>;
}

export function ThemeButton() {
  const dark = useDark();
  const ref = useRef(null);
  return (
    <button ref={ref} className="icon-btn" aria-label={dark ? "Switch to light colours" : "Switch to dark colours"} onClick={() => {
      setDark(!dark, ref.current);
      if (!calm) gsap.fromTo(ref.current.firstChild, { rotate: -90, scale: 0.4 }, { rotate: 0, scale: 1, duration: 0.6, ease: "back.out(2)" });
    }}>
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
}

export function Account() {
  const { ready, user } = useSession();
  const { pathname, search } = useLocation();
  if (!ready) return <span style={{ width: 82 }} />;
  if (!user) return <Link className="btn small" viewTransition to={pathname === "/" || pathname.startsWith("/login") ? "/login" : loginPath(pathname + search)}>Sign in</Link>;
  return (
    <>
      <Link className="icon-btn" viewTransition to="/profile" aria-label="Your profile">
        {user.picture ? <img className="avatar" src={user.picture} alt="" referrerPolicy="no-referrer" /> : <User size={21} />}
      </Link>
      <button className="icon-btn" aria-label="Sign out" onClick={() => signOut().then(() => toast("You are signed out."))}><Out size={20} /></button>
    </>
  );
}

export default function Bar() {
  const nav = useRef(null);
  const pill = useRef(null);
  const placed = useRef(false);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    setOpen(false);
    const place = (jump) => {
      const on = nav.current?.querySelector('[aria-current="page"]');
      if (!on?.offsetWidth) return gsap.set(pill.current, { autoAlpha: 0 });
      gsap.to(pill.current, { x: on.offsetLeft, width: on.offsetWidth, autoAlpha: 1, duration: jump || calm || !placed.current ? 0 : 0.65, ease: "elastic.out(1, 0.85)", overwrite: true });
      placed.current = true;
      return undefined;
    };
    place(false);
    const again = () => place(true);
    document.fonts?.ready.then(again);
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, [pathname]);

  return (
    <>
      <header className="bar">
        <Brand />
        <nav className="pill" ref={nav} aria-label="Pages">
          <span className="gold" ref={pill} />
          {PAGES.map(([to, name]) => <NavLink key={to} to={to} end viewTransition>{name}</NavLink>)}
        </nav>
        <div className="side">
          <ThemeButton />
          <span className="wide" style={{ display: "contents" }}><Account /></span>
          <button className="icon-btn menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={22} /></button>
        </div>
      </header>
      {open && (
        <nav className="bar-menu" aria-label="Menu" data-lenis-prevent>
          <button className="icon-btn close" aria-label="Close menu" autoFocus onClick={() => setOpen(false)}><Close size={24} /></button>
          {PAGES.map(([to, name]) => <NavLink key={to} to={to} end viewTransition>{name}</NavLink>)}
          <NavLink to="/contact" viewTransition>Contact</NavLink>
        </nav>
      )}
    </>
  );
}

export function Foot() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="about">
          <Brand />
          <p>Built by Samhith, a full-stack and Android developer. <a className="link" href="https://portfolio-one-drab-78.vercel.app/">See the portfolio</a></p>
        </div>
        <div><h2>Make something</h2><ul><li><Link viewTransition to="/editor">Code editor</Link></li><li><Link viewTransition to="/frontend-editor">Web playground</Link></li><li><Link viewTransition to="/features">Features</Link></li></ul></div>
        <div><h2>Get help</h2><ul><li><Link viewTransition to="/help">Help</Link></li><li><Link viewTransition to="/contact">Contact</Link></li><li><a href="https://github.com/samhithbasa/CodeStream">Source on GitHub</a></li></ul></div>
        <div><h2>Your data</h2><ul><li><Link viewTransition to="/privacy">Privacy</Link></li><li><Link viewTransition to="/terms">Terms</Link></li></ul></div>
      </div>
    </footer>
  );
}
