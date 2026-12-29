/*
 * Turns the files of a web project into one page. The playground uses it for the live preview
 * and Api.js for the published page, so both always show the same thing.
 */
const safe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Pictures and fonts are written by name in the code; this puts their real address there */
function withAssets(text, assets, origin) {
  let out = text || "";
  for (const { filename, url } of [...(assets || [])].sort((a, b) => (b.filename || "").length - (a.filename || "").length)) {
    if (!filename || !url) continue;
    const to = /^https?:/.test(url) ? url : `${origin}${url}`;
    const name = `(?:\\./)?${safe(filename)}`;
    out = out
      .replace(new RegExp(`(\\b(?:src|href|poster)\\s*=\\s*)(["'])${name}\\2`, "gi"), (_, start, q) => `${start}${q}${to}${q}`)
      .replace(new RegExp(`url\\(\\s*["']?${name}["']?\\s*\\)`, "gi"), () => `url("${to}")`);
  }
  return out;
}

// Pages that run apart have no storage of their own, and asking for it is an error. This gives
// them one that lasts until the page is closed, so projects that use it still work.
const STORAGE = `<script>for (const name of ['localStorage', 'sessionStorage']) { try { window[name]; } catch (e) {
  const kept = new Map();
  Object.defineProperty(window, name, { value: { getItem: (k) => kept.has(String(k)) ? kept.get(String(k)) : null, setItem: (k, v) => { kept.set(String(k), String(v)); }, removeItem: (k) => { kept.delete(String(k)); }, clear: () => kept.clear(), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } } });
} }</script>`;

// In the preview, links between the project's pages are followed by the playground,
// and mistakes in the scripts are shown there
const PREVIEW = `<script>
addEventListener('error', (e) => { if (e.message) parent.postMessage({ type: 'PREVIEW_ERROR', message: e.message }, '*'); });
addEventListener('unhandledrejection', (e) => parent.postMessage({ type: 'PREVIEW_ERROR', message: String(e.reason && e.reason.message || e.reason) }, '*'));
addEventListener('click', (e) => {
  const link = e.target.closest && e.target.closest('a[href]');
  const href = link && link.getAttribute('href');
  if (!href || href[0] === '#' || /^([a-z][a-z0-9+.-]*:|\\/\\/)/i.test(href) || e.defaultPrevented) return;
  const page = href.replace(/^\\.?\\//, '').split(/[?#]/)[0];
  if (!page || page.endsWith('.html') || !page.includes('.')) { e.preventDefault(); parent.postMessage({ type: 'NAVIGATE_PREVIEW', fileName: page }, '*'); }
});</script>`;

/** The page to show for an address: its own name, the name without .html, or the first page */
export function findPage(files, wanted = "") {
  const pages = files?.html || {};
  if (wanted) return Object.hasOwn(pages, wanted) ? wanted : Object.hasOwn(pages, `${wanted}.html`) ? `${wanted}.html` : null;
  return Object.hasOwn(pages, "index.html") ? "index.html" : Object.keys(pages)[0] ?? null;
}

export function buildPage({ name, files, assets }, page, { origin = "", preview = false } = {}) {
  let html = withAssets(files?.html?.[page], assets, origin);
  const css = Object.entries(files?.css || {});
  const js = Object.entries(files?.js || {});
  // The project's own files are put into the page below; loading them again would run them twice
  for (const [file] of css) html = html.replace(new RegExp(`<link\\b[^>]*href\\s*=\\s*["'](?:\\./)?${safe(file)}["'][^>]*>`, "gi"), "");
  for (const [file] of js) html = html.replace(new RegExp(`<script\\b[^>]*src\\s*=\\s*["'](?:\\./)?${safe(file)}["'][^>]*>\\s*</script>`, "gi"), "");

  const styles = css.map(([file, text]) => `<style>/* ${file} */\n${withAssets(text, assets, origin).replace(/<\/style/gi, "<\\/style")}\n</style>`).join("\n");
  // Every file is a script of its own: its functions can be used from onclick="…", and a
  // mistake in one file does not stop the others
  const scripts = js.filter(([, text]) => text?.trim()).map(([file, text]) =>
    `<script${/^\s*(import|export)\s/m.test(text) ? ' type="module"' : ""}>// ${file}\n${text.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--")}\n</script>`).join("\n");
  const head = `${STORAGE}${preview ? PREVIEW : ""}`;

  if (/<html[\s>]|<body[\s>]|<head[\s>]/i.test(html)) {
    const start = /<head[^>]*>/i.test(html) ? /<head[^>]*>/i : /<html[^>]*>/i.test(html) ? /<html[^>]*>/i : /^/;
    html = html.replace(start, (tag) => `${tag}\n${head}`);
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, (tag) => `${styles}\n${tag}`) : html.replace(head, () => `${head}\n${styles}`);
    const end = html.toLowerCase().lastIndexOf("</body>");
    return end < 0 ? `${html}\n${scripts}` : `${html.slice(0, end)}${scripts}\n${html.slice(end)}`;
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${String(name || "My project").replace(/[<>&]/g, " ")}</title>
${head}
${styles}
</head>
<body>
${html}
${scripts}
</body>
</html>`;
}
