import wasmURL from "esbuild-wasm/esbuild.wasm?url";

// Turns the React files of an app into one script, here in the browser: the preview needs no server
// and a published page is a finished file. Packages come from esm.sh.
let ready = null;
const start = () => (ready ??= import("esbuild-wasm").then(async (m) => {
  const esbuild = m.default ?? m;
  await esbuild.initialize({ wasmURL, worker: true });
  return esbuild;
}).catch((error) => {
  ready = null;
  throw error;
}));

const TYPES = { js: "jsx", jsx: "jsx", mjs: "jsx", ts: "tsx", tsx: "tsx", css: "css", json: "json", svg: "dataurl", txt: "text", md: "text" };
const typeOf = (name) => TYPES[name.split(".").pop()] ?? "text";
const kept = new Map(); // packages already downloaded
const CDN = "https://esm.sh";

async function download(url) {
  if (!kept.has(url)) {
    const work = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(r.status === 404 ? `There is no package at ${url.replace(`${CDN}/`, "").split("?")[0]}` : `The package server said ${r.status}`);
      return { contents: await r.text(), url: r.url, css: /text\/css/.test(r.headers.get("content-type") ?? "") };
    });
    work.catch(() => kept.delete(url));
    kept.set(url, work);
  }
  return kept.get(url);
}

function join(from, path) {
  const parts = path.startsWith("/") ? ["client"] : from.split("/").slice(0, -1);
  for (const p of path.split("/")) if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p);
  return parts.join("/");
}

function packages(files) {
  let wanted = {};
  try {
    const pkg = JSON.parse(files["client/package.json"] || "{}");
    wanted = { ...pkg.devDependencies, ...pkg.dependencies };
  } catch {
    throw new Error("client/package.json is not valid JSON.");
  }
  const react = wanted.react ?? "19";
  return (path) => {
    const [, name, rest = ""] = path.match(/^((?:@[^/]+\/)?[^/]+)(\/.*)?$/);
    const version = wanted[name] ?? (name === "react-dom" ? react : name === "react" ? react : "latest");
    // Every package has to share the one React of the app
    const same = name === "react" || name === "react-dom" ? "" : `&deps=react@${react},react-dom@${wanted["react-dom"] ?? react}`;
    return `${CDN}/${name}@${encodeURIComponent(version)}${rest}?target=es2022${name === "react-dom" ? `&deps=react@${react}` : same}`;
  };
}

/** { html, js, css } of the app's page, or an Error whose message says where the mistake is */
export async function bundle(files) {
  const html = files["client/index.html"] ?? '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>';
  const script = /<script\b[^>]*\bsrc\s*=\s*["']([^"':]+)["'][^>]*>\s*<\/script>/i;
  const named = html.match(script)?.[1];
  const entry = [named && join("client/index.html", named), "client/src/main.jsx", "client/src/index.jsx", "client/src/main.js", "client/src/index.js", "client/src/main.tsx"].find((f) => f && files[f] !== undefined);
  if (!entry) throw new Error("The page has nothing to start. Add the file client/src/main.jsx.");
  const address = packages(files);
  const esbuild = await start();
  let out;
  try {
    out = await esbuild.build({
      entryPoints: [entry], bundle: true, write: false, outdir: "/out", format: "iife", target: "es2022", jsx: "automatic", minify: true, legalComments: "none", logLevel: "silent",
      define: { "process.env.NODE_ENV": '"production"', "import.meta.env": '{"MODE":"production","PROD":true,"DEV":false,"BASE_URL":"./"}' },
      plugins: [{
        name: "app",
        setup(build) {
          build.onResolve({ filter: /.*/ }, ({ path, importer, namespace, kind }) => {
            if (kind === "entry-point") return { path, namespace: "app" };
            if (/^data:/.test(path)) return { path, external: true };
            if (/^https?:/.test(path)) return { path, namespace: "web" };
            if (namespace === "web") return { path: new URL(path, importer).href, namespace: "web" };
            if (/^[./]/.test(path)) {
              const at = join(importer, path);
              const found = [at, ...["jsx", "js", "tsx", "ts", "css", "json"].map((e) => `${at}.${e}`), `${at}/index.jsx`, `${at}/index.js`].find((f) => files[f] !== undefined);
              return found ? { path: found, namespace: "app" } : { errors: [{ text: `There is no file ${path}` }] };
            }
            return { path: address(path), namespace: "web" };
          });
          build.onLoad({ filter: /.*/, namespace: "app" }, ({ path }) => ({ contents: files[path], loader: typeOf(path) }));
          build.onLoad({ filter: /.*/, namespace: "web" }, async ({ path }) => {
            const { contents, css } = await download(path);
            return { contents, loader: css || /\.css(\?|$)/.test(path) ? "css" : "js" };
          });
        },
      }],
    });
  } catch (error) {
    const first = error.errors?.[0];
    throw new Error(first ? `${first.location ? `${first.location.file.replace(/^\w+:/, "")}, line ${first.location.line}: ` : ""}${first.text}` : error.message);
  }
  const text = (end) => out.outputFiles.find((f) => f.path.endsWith(end))?.text ?? "";
  const js = text(".js");
  const css = text(".css");
  const tags = `${css ? '<link rel="stylesheet" href="/app.css">' : ""}`;
  const clean = html.replace(script, "");
  const withStyle = /<\/head>/i.test(clean) ? clean.replace(/<\/head>/i, `${tags}</head>`) : tags + clean;
  const page = /<\/body>/i.test(withStyle) ? withStyle.replace(/<\/body>/i, '<script src="/app.js"></script></body>') : `${withStyle}<script src="/app.js"></script>`;
  return { html: page, js, css };
}

const REPORT = `<script>addEventListener('error',(e)=>{if(e.message)parent.postMessage({type:'PREVIEW_ERROR',message:e.message},'*')});addEventListener('unhandledrejection',(e)=>parent.postMessage({type:'PREVIEW_ERROR',message:String(e.reason&&e.reason.message||e.reason)},'*'));for(const name of ['localStorage','sessionStorage']){try{window[name]}catch(e){const m=new Map();Object.defineProperty(window,name,{value:{getItem:(k)=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:(k)=>{m.delete(String(k))},clear:()=>m.clear(),key:(i)=>[...m.keys()][i]??null,get length(){return m.size}}})}}</script>`;
/** The same page as one piece, for the preview */
export const inOnePiece = ({ html, js, css }) => html
  .replace('<link rel="stylesheet" href="/app.css">', () => `${REPORT}<style>${css.replace(/<\/style/gi, "<\\/style")}</style>`)
  .replace('<script src="/app.js"></script>', () => `<script>addEventListener('DOMContentLoaded',()=>parent.postMessage({type:'FRAME_SHOWN'},'*'))</script>${css ? "" : REPORT}<script>${js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--")}</script>`);
