import { useState } from "react";
import logo from "../assets/logo.webp";
import Runner from "./Runner";
import "../pages/Wake.css";

/** The game while there is no internet. `onBack` opens the page again that was there before. */
export default function OfflineGame({ online, onBack, canLeave = false }) {
  const [playing, setPlaying] = useState(false);
  const [stay, setStay] = useState(false);
  return (
    <main className="wake">
      <Runner label="Play while you wait" onPlaying={setPlaying}>
        <h1>{online ? "You are back online" : "You are offline"}</h1>
        <p>{online ? "Your page is ready again." : "Your internet connection is gone. Here is something to do until it is back."}</p>
      </Runner>
      <header><img src={logo} alt="CodeStream" width="36" height="36" /><span role="status">{online ? "Back online" : "Offline"}</span>{canLeave && !online && <button className="btn" onClick={onBack}>Close the game</button>}</header>
      {online && !(playing && stay) && <div className="wake-ready"><b>You are back online</b>{playing && <button className="btn" onClick={() => setStay(true)}>Keep playing</button>}<button className="btn gold" onClick={onBack}>Back to my page</button></div>}
    </main>
  );
}
