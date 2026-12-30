import { useEffect, useState } from "react";

/** The page came out of the browser's own store, because nothing could be reached */
export const openedOffline = () => document.documentElement.dataset.offline === "1";

/** Asks CodeStream itself: a computer can be connected to a router that has no internet */
export async function reachable() {
  try {
    return (await fetch("/health", { cache: "no-store", signal: AbortSignal.timeout(6000) })).ok;
  } catch {
    return false;
  }
}

/** Stores the game in the browser, quietly and only once the page has been at rest for a while */
export function keepGame() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator) || openedOffline()) return;
  const net = navigator.connection;
  if (net?.saveData || /2g/.test(net?.effectiveType ?? "")) return;
  setTimeout(async () => {
    try {
      // The helper used to be there for published apps only
      for (const r of await navigator.serviceWorker.getRegistrations()) if (new URL(r.scope).pathname === "/app/") await r.unregister();
      await navigator.serviceWorker.register("/wake-sw.js", { scope: "/" });
      (await navigator.serviceWorker.ready).active?.postMessage({ keep: true });
    } catch {
      /* private windows */
    }
  }, 5000);
}

/** false as soon as the internet is gone, true again when CodeStream answers */
export function useOnline() {
  const [online, setOnline] = useState(() => !openedOffline());
  useEffect(() => {
    let gone = false;
    let timer = 0;
    const look = async () => {
      clearTimeout(timer);
      const ok = await reachable();
      if (gone) return;
      setOnline(ok);
      if (!ok) timer = setTimeout(look, 4000);
    };
    const lost = () => (navigator.onLine ? look() : (setOnline(false), clearTimeout(timer), (timer = setTimeout(look, 4000))));
    window.addEventListener("offline", lost);
    window.addEventListener("online", look);
    if (openedOffline() || !navigator.onLine) lost();
    return () => {
      gone = true;
      clearTimeout(timer);
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", look);
    };
  }, []);
  return online;
}
