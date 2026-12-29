import { useEffect } from "react";

/*
 * Guided demo, used by the portfolio site.
 *   /editor?demo=1           types a one-line Python program and runs it
 *   /frontend-editor?demo=1  types a small page and shows its live preview
 *
 * Opened directly, the demo plays by itself. Inside the portfolio's frame it waits for
 * { type: 'codestream-demo', action: 'type' | 'run' }, so it can keep time with the voice-over,
 * and reports back 'ready', 'typed' and 'done'. The code it runs is fixed in the pages: the
 * parent page can never supply its own.
 */
export const isDemo = () => new URLSearchParams(window.location.search).get("demo") === "1";
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function typeText(text, write) {
  for (let i = 1; i <= text.length; i += 1) {
    write(text.slice(0, i));
    await wait(text[i - 1] === "\n" ? 180 : 40);
  }
}

/** `steps` = { type(), run() }, where run() resolves to true when it worked */
export function useDemo(steps) {
  useEffect(() => {
    if (!isDemo()) return undefined;
    const framed = window.parent !== window;
    const tell = (event, extra) => framed && window.parent.postMessage({ type: "codestream-demo", event, ...extra }, "*");
    let busy = false;
    let gone = false;
    const play = async (action) => {
      if (busy || gone || (action !== "type" && action !== "run")) return;
      busy = true;
      try {
        if (action === "type") {
          await steps.current.type();
          tell("typed");
        } else tell("done", { ok: Boolean(await steps.current.run()) });
      } finally {
        busy = false;
      }
    };
    const heard = (e) => e.source === window.parent && e.data?.type === "codestream-demo" && play(e.data.action);
    if (framed) {
      window.addEventListener("message", heard);
      tell("ready");
    } else {
      wait(800).then(() => play("type")).then(() => wait(500)).then(() => play("run"));
    }
    return () => {
      gone = true;
      window.removeEventListener("message", heard);
    };
  }, [steps]);
}
