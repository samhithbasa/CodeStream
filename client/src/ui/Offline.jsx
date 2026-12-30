import { Component, Suspense, lazy, useEffect, useState } from "react";
import { useLocation, useRouteError } from "react-router-dom";
import { openedOffline, useOnline } from "../lib/offline";
import "./Offline.css";

const Game = lazy(() => import("./OfflineGame"));
const READING = ["/", "/features", "/help", "/contact", "/privacy", "/terms"];

/** Shown when the game was not stored yet, for example a few seconds into the very first visit */
class Kept extends Component {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}
const Plain = ({ online }) => (
  <div className="off-plain"><h1>{online ? "You are back online" : "You are offline"}</h1><p>{online ? "Load the page again to go on." : "This page needs the internet. It opens again when the connection is back."}</p><button className="btn gold" onClick={() => window.location.reload()}>Try again</button></div>
);

/** The whole page is the game: it was opened without internet, or a part of it could not be fetched */
export function OfflinePage() {
  const online = useOnline();
  useEffect(() => void (document.title = "Offline, CodeStream"), []);
  return <Kept instead={<Plain online={online} />}><Suspense fallback={<div />}><Game online={online} onBack={() => window.location.reload()} /></Suspense></Kept>;
}

/** Pages are fetched when they are opened, which fails without internet */
export function Broken() {
  const error = useRouteError();
  const [offline] = useState(() => !navigator.onLine || openedOffline() || /fetch|import|load/i.test(error?.message ?? ""));
  if (offline) return <OfflinePage />;
  console.error(error);
  return <div className="off-plain"><h1>Something went wrong</h1><p>Load the page again. If it happens once more, tell us on the contact page.</p><button className="btn gold" onClick={() => window.location.reload()}>Load again</button></div>;
}

/**
 * Watches the connection on every page. On pages that are only read the game opens by itself. Where
 * somebody may be in the middle of work, a small card offers it, and the work stays where it is.
 */
export default function WithOffline({ children }) {
  const online = useOnline();
  const { pathname } = useLocation();
  const [game, setGame] = useState(null); // null, "instead" of the page or "over" it
  const [quiet, setQuiet] = useState(false);
  const own = pathname === "/play" || pathname.startsWith("/app/"); // these are the game already
  useEffect(() => {
    if (online) setQuiet(false);
    else if (READING.includes(pathname)) setGame((g) => g ?? "instead");
  }, [online, pathname]);
  useEffect(() => {
    if (game) document.activeElement?.blur?.(); // keys belong to the game, not to the editor behind it
  }, [game]);
  if (own) return children;
  return (
    <>
      {game !== "instead" && <div inert={Boolean(game)}>{children}</div>}
      {game && <div className="off-game"><Kept instead={<Plain online={online} />}><Suspense fallback={<div />}><Game online={online} canLeave={game === "over"} onBack={() => setGame(null)} /></Suspense></Kept></div>}
      {!online && !game && !quiet && <div className="off-card" role="status"><p><b>You are offline</b><span>What you wrote is still here. Running and saving work again once the internet is back.</span></p><button className="btn" onClick={() => setQuiet(true)}>Not now</button><button className="btn gold" onClick={() => setGame("over")}>Play while you wait</button></div>}
    </>
  );
}
