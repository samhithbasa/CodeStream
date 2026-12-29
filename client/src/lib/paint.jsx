// Colours for the short code samples on the reading pages (the editors use CodeMirror)
const RULES = {
  py: /(?<c>#.*)|(?<s>f?"[^"\n]*"|'[^'\n]*')|(?<k>\b(?:def|for|in|return|yield|import|from|if|else|while|class|range|print)\b)|(?<n>\b\d+\b)|(?<f>\b\w+(?=\())/g,
  c: /(?<c>\/\/.*)|(?<s>"[^"\n]*"|<\w+(?:\.h)?>)|(?<k>#include|\b(?:int|void|return|using|namespace|public|static|class|for|if|String|const|auto)\b)|(?<n>\b\d+\b)|(?<f>\b\w+(?=\())/g,
  html: /(?<c><!--.*?-->)|(?<s>"[^"\n]*")|(?<k><\/?\w+|\/?>)|(?<f>\b\w+(?==))/g,
};
export function paint(code, lang = "py") {
  const out = [];
  let at = 0;
  for (const m of code.matchAll(RULES[lang])) {
    if (m.index > at) out.push(code.slice(at, m.index));
    const kind = Object.keys(m.groups).find((g) => m.groups[g] !== undefined);
    out.push(<span key={m.index} className={`t-${kind}`}>{m[0]}</span>);
    at = m.index + m[0].length;
  }
  out.push(code.slice(at));
  return out;
}
