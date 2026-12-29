import { useEffect, useRef, useState } from "react";
import logo from "../assets/logo.webp";
import { paint } from "../lib/paint";
import { calm } from "../lib/scroll";
import { Play } from "./icons";
import "./IdeWindow.css";

export const SAMPLE = `# Ten Fibonacci numbers
def fib(n):
    a, b = 0, 1
    for _ in range(n):
        yield a
        a, b = b, a + b

print(*fib(10))`;
export const RESULT = "0 1 1 2 3 5 8 13 21 34";

/** CodeStream as it stands on the monitor. The code types itself; `ran` shows the result. */
export default function IdeWindow({ ran, runRef, small }) {
  const [shown, setShown] = useState(calm ? SAMPLE.length : 0);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || calm) return undefined;
    let i = 0;
    let timer = setTimeout(function next() {
      i += 1;
      setShown(i);
      if (i >= SAMPLE.length) return (done.current = true);
      timer = setTimeout(next, SAMPLE[i - 1] === "\n" ? 230 : 34 + Math.random() * 44);
      return undefined;
    }, 1500);
    return () => clearTimeout(timer);
  }, []);
  const code = SAMPLE.slice(0, ran ? SAMPLE.length : shown);
  return (
    <div className={`ide${small ? " is-small" : ""}`}>
      <div className="ide-top">
        <img src={logo} alt="" width="30" height="30" />
        <b>fibonacci.py</b>
        <span ref={runRef} className="ide-run"><Play size={15} /> Run</span>
      </div>
      <div className="ide-rail">{["C", "C++", "Java", "Py"].map((l) => <span key={l} className={l === "Py" ? "on" : ""}>{l}</span>)}</div>
      <pre className="ide-code"><code>{code.split("\n").map((line, i) => <span className="ln" key={i}>{paint(line)}{i === code.split("\n").length - 1 && <i className="caret" />}{"\n"}</span>)}</code></pre>
      <div className="ide-term">
        <b>Terminal</b>
        <p>{ran ? "Running fibonacci.py" : "Press Run to see the result here."}</p>
        {ran && <p className="ide-out">{RESULT}</p>}
        {ran && <p className="ide-end">Finished</p>}
      </div>
    </div>
  );
}
