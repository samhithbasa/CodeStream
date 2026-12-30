import { useEffect, useRef, useState } from "react";
import { Close, Copy, Image, Plane, Pen } from "./icons";
import { toast } from "./feedback";
import "./AiPanel.css";

const inline = (text) => text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((bit, i) =>
  bit.startsWith("`") && bit.length > 2 ? <code key={i}>{bit.slice(1, -1)}</code> : bit.startsWith("**") && bit.length > 4 ? <strong key={i}>{bit.slice(2, -2)}</strong> : bit);

const FILE = /[\w@./-]*[\w-]\.(?:html|css|jsx?|py|json|txt)\b/g;
/** Without a name after ```, the file is often named in the line above or in the first comment */
const nameOf = (before, code) => (before.trim().split("\n").at(-1).match(FILE) ?? code.split("\n", 1)[0].match(/^\s*(?:\/\/|#|\/\*|<!--)\s*([\w@./-]+\.\w+)/)?.slice(1))?.at(-1) ?? "";

function Answer({ text, onUse, done }) {
  // ``` splits the answer into words and code; an unfinished block is shown while it arrives
  return text.split("```").map((part, i, all) => {
    if (i % 2) {
      // The first line may also name the file: ```jsx client/src/App.jsx
      const [, lang, given, body] = part.match(/^([\w+#-]*)(?:[ \t:]+([\w@./-]+)[ \t]*(?=\n))?\n?([\s\S]*)$/);
      const inside = given ? null : body.match(/^\s*([\w@./-]*[\w-]\.(?:html|css|jsx?|py|json|txt))[ \t]*\n/); // some models write the name as the first line
      const code = inside ? body.slice(inside[0].length) : body;
      const file = given || inside?.[1] || nameOf(all[i - 1], code);
      return (
        <div className="ai-code" key={i}>
          <div><span>{file || lang || "code"}</span>
            {done && <><button onClick={() => navigator.clipboard.writeText(code).then(() => toast("Code copied."))}><Copy size={14} /> Copy</button><button onClick={() => onUse(code.replace(/\n$/, ""), lang.toLowerCase(), file)}><Pen size={14} /> Use this code</button></>}
          </div>
          <pre data-lenis-prevent><code>{code}</code></pre>
        </div>
      );
    }
    return part.split(/\n{2,}/).filter((p) => p.trim()).map((p, j) => {
      const lines = p.trim().split("\n");
      const bullet = /^\s*(?:[-*]|\d+\.)\s+/;
      if (lines.every((l) => bullet.test(l))) return <ul key={`${i}-${j}`}>{lines.map((l, k) => <li key={k}>{inline(l.replace(bullet, ""))}</li>)}</ul>;
      return <p key={`${i}-${j}`}>{lines.map((l, k) => <span key={k}>{inline(l.replace(/^#{1,6}\s+/, ""))}{k < lines.length - 1 && <br />}</span>)}</p>;
    });
  });
}

/** `mode` is "code", "frontend" or "studio", `lang` the language of the code editor; getContext() gives the code on screen; onUse(code, lang, file) puts an answer into it */
export default function AiPanel({ open, onClose, mode, lang, getContext, onUse, hint }) {
  const [talk, setTalk] = useState([]);
  const [text, setText] = useState("");
  const [picture, setPicture] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = useRef(null);
  const file = useRef(null);
  const field = useRef(null);
  const stop = useRef(null);
  useEffect(() => void (open && field.current?.focus()), [open]);
  useEffect(() => void list.current?.scrollTo({ top: list.current.scrollHeight }), [talk]);
  useEffect(() => () => stop.current?.abort(), []);

  const attach = (f) => {
    if (!f?.type.startsWith("image/")) return f && toast("Please choose an image.", true);
    if (f.size > 4e6) return toast("That image is larger than 4 MB. Please choose a smaller one.", true);
    const reader = new FileReader();
    reader.onload = () => setPicture({ url: reader.result, mimeType: f.type, data: String(reader.result).split(",")[1] });
    return reader.readAsDataURL(f);
  };

  const send = async () => {
    const prompt = text.trim();
    if ((!prompt && !picture) || busy) return;
    const at = talk.length + 1;
    setTalk([...talk, { me: true, text: prompt, picture: picture?.url }, { text: "" }]);
    setText("");
    setBusy(true);
    const image = picture ? { data: picture.data, mimeType: picture.mimeType } : null;
    setPicture(null);
    let got = "";
    const show = (extra) => setTalk((all) => all.map((m, i) => (i === at ? { text: got, ...extra } : m)));
    try {
      stop.current = new AbortController();
      const answer = await fetch("/api/ai/generate", { method: "POST", signal: stop.current.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, context: getContext(), mode, lang, image }) });
      if (!answer.ok) throw new Error((await answer.json().catch(() => null))?.error || "The assistant is not available right now.");
      const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        rest += value;
        const lines = rest.split("\n");
        rest = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = JSON.parse(line.slice(6));
          if (data.error) throw new Error(data.error);
          got += data.token ?? "";
        }
        show();
      }
      show({ done: true });
    } catch (error) {
      if (error.name !== "AbortError") show({ done: true, error: error.message });
    }
    setBusy(false);
  };

  return (
    <aside className={`ai${open ? " open" : ""}`} aria-label="AI assistant" inert={!open}>
      <header><h2>Ask AI</h2><button className="icon-btn" aria-label="Close the assistant" onClick={onClose}><Close /></button></header>
      <div className="ai-talk" ref={list} data-lenis-prevent aria-live="polite">
        {!talk.length && <p className="ai-hint">{hint}</p>}
        {talk.map((m, i) => (
          <div key={i} className={m.me ? "me" : "it"}>
            {m.picture && <img src={m.picture} alt="Your attached picture" />}
            {m.me ? m.text && <p>{m.text}</p> : m.text ? <Answer text={m.text} onUse={onUse} done={m.done} /> : !m.error && <span className="ai-wait"><i /><i /><i /></span>}
            {m.error && <p className="note bad">{m.error}</p>}
          </div>
        ))}
      </div>
      <form onSubmit={(e) => (e.preventDefault(), send())}>
        {picture && <div className="ai-pic"><img src={picture.url} alt="" /><button type="button" className="icon-btn" aria-label="Remove the picture" onClick={() => setPicture(null)}><Close size={15} /></button></div>}
        <textarea ref={field} className="input" aria-label="Your question" rows={2} value={text} placeholder="Explain this, find the mistake, write a function" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send())} />
        <div><input ref={file} type="file" accept="image/*" hidden onChange={(e) => (attach(e.target.files[0]), (e.target.value = ""))} />
          <button type="button" className="icon-btn" aria-label="Attach a picture" onClick={() => file.current.click()}><Image /></button>
          <button className="btn gold small" disabled={busy || (!text.trim() && !picture)}>Send <Plane size={16} /></button></div>
      </form>
    </aside>
  );
}
