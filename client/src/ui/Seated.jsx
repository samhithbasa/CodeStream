import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import film from "../assets/turn.mp4";
import still from "../assets/turn.webp";
import { calm, gsap } from "../lib/scroll";
import "./Seated.css";

// The film (scripts/build-turn-video.mjs) by picture number, 24 a second
const FACING = 84; // 0 to 84: the chair turns from its back to the visitor
const SIT = 85; // 85 to 248: he sits and smiles, there and back again
const AWAY = 249; // 249 to 333: the turn, backwards
const END = 333;
const ASIDE = 36; // this many pictures into turning away he looks past the page
const time = (picture) => (picture + 0.5) / 24;

const VERTEX = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
// Colours on the left half, transparency on the right; the edge of either half is left out
const FRAGMENT = "precision mediump float;varying vec2 v;uniform sampler2D t;void main(){float x=clamp(v.x*.5,.001,.499);float a=smoothstep(.04,.96,texture2D(t,vec2(x+.5,v.y)).g);gl_FragColor=vec4(min(texture2D(t,vec2(x,v.y)).rgb,vec3(a)),a);}";

function painter(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  return {
    draw(video) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    end: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}

/** Fades the parts of a form in together with the film; on a slow line it does not wait for it.
    They can be used from the start. Gives back the onStart for <Seated>. */
export function useFadeIn(form, key) {
  const begin = useRef(null);
  const begun = useRef(false);
  useLayoutEffect(() => {
    if (calm || !form.current) return undefined;
    const parts = [...form.current.children];
    const tween = gsap.fromTo(parts, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 1.2, ease: "power2.out", stagger: 0.08, clearProps: "opacity,transform", paused: !begun.current });
    begin.current = () => ((begun.current = true), tween.play());
    const wait = setTimeout(begin.current, 1100);
    return () => {
      clearTimeout(wait);
      tween.revert();
    };
  }, [form, key]);
  return () => begin.current?.();
}

/** Him in his chair, filmed. The chair turns to the visitor; `ref` has
    aside(true/false) turns away and back, spin() goes round once, shake() for a mistake. */
export default forwardRef(function Seated({ className = "", onStart }, ref) {
  const started = useRef(null);
  started.current = onStart;
  const box = useRef(null);
  const picture = useRef(null);
  const canvas = useRef(null);
  const ghost = useRef(null);
  const video = useRef(null);
  const act = useRef({});

  useEffect(() => {
    if (calm) return undefined; // the still picture is enough
    const v = video.current;
    const paint = painter(canvas.current);
    if (!paint) return undefined;
    let gone = false;
    let mode = "in"; // in, sit, away, aside, round
    let request = 0;
    let seeking = false;
    let stuck = 0;
    // The still stands in only when the film does not come at all, and never together with it
    const instead = setTimeout(() => (picture.current.style.opacity = "1"), 5000);
    const now = () => Math.floor(v.currentTime * 24 + 0.01);
    const play = () => v.play().catch(() => {}); // a phone that saves power may refuse: the still stays

    // Jumps to another part of the film; the last picture fades over the cut
    const jump = (to, next, rate = 1) => {
      const g = ghost.current;
      g.getContext("2d").clearRect(0, 0, g.width, g.height);
      g.getContext("2d").drawImage(canvas.current, 0, 0, g.width, g.height);
      gsap.killTweensOf(g);
      g.style.opacity = 1;
      seeking = true;
      mode = next;
      const settle = () => {
        if (gone) return;
        clearTimeout(stuck);
        seeking = false;
        gsap.to(g, { opacity: 0, duration: 0.2, ease: "none", delay: 0.03 });
      };
      v.onseeked = settle;
      clearTimeout(stuck);
      stuck = setTimeout(settle, 900);
      v.playbackRate = rate;
      v.currentTime = time(to);
      play();
    };

    const show = () => {
      if (gone) return;
      if (v.readyState >= 2 && !seeking) {
        paint.draw(v);
        if (canvas.current.style.opacity !== "1") {
          clearTimeout(instead);
          canvas.current.style.opacity = "1";
          picture.current.style.opacity = "0";
          box.current.classList.add("on");
          started.current?.();
        }
        const at = now();
        if (mode === "in" && at >= SIT) (mode = "sit"), (v.playbackRate = 1);
        else if (mode === "sit" && at >= AWAY - 1) v.currentTime = time(SIT);
        else if (mode === "away" && at >= AWAY + ASIDE) (mode = "aside"), v.pause();
        else if (mode === "round" && at >= END - 1) jump(1, "in", 1.9);
      }
      wait();
    };
    const wait = () => (request = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(show) : requestAnimationFrame(show));

    act.current = {
      aside(on) {
        if (on && (mode === "in" || mode === "sit")) jump(mode === "in" && now() < FACING ? AWAY + Math.min(ASIDE, FACING - now()) : AWAY, "away", 1.5);
        else if (!on && (mode === "away" || mode === "aside")) jump(Math.max(0, FACING - (now() - AWAY)), "in", 1.5);
      },
      spin() {
        if (mode !== "round") jump(mode === "aside" || mode === "away" ? now() : AWAY, "round", 1.9);
      },
    };
    const seen = new IntersectionObserver(([e]) => (e.isIntersecting ? mode !== "aside" && play() : v.pause()));
    seen.observe(box.current);
    v.src = film;
    wait();
    return () => {
      gone = true;
      act.current = {};
      clearTimeout(stuck);
      clearTimeout(instead);
      seen.disconnect();
      if (v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(request);
      else cancelAnimationFrame(request);
      v.onseeked = null;
      v.removeAttribute("src");
      v.load();
      paint.end();
    };
  }, []);

  useImperativeHandle(ref, () => ({
    aside: (on) => act.current.aside?.(on),
    spin: () => act.current.spin?.(),
    shake: () => !calm && gsap.fromTo(box.current, { x: 0 }, { keyframes: { x: [0, -9, 8, -6, 4, 0] }, duration: 0.55, ease: "none", overwrite: true }),
  }), []);

  return (
    <div className={`seated ${className}`} aria-hidden="true">
      <div className="seated-box" ref={box}>
        <img ref={picture} src={still} alt="" width="800" height="930" fetchPriority="high" className={calm ? "" : "waits"} />
        {/* Every visit gets a new canvas: a WebGL one cannot be used again after it is let go */}
        <canvas ref={canvas} width="800" height="930" key="film" />
        <canvas ref={ghost} width="800" height="930" />
        <video ref={video} muted playsInline preload="auto" />
      </div>
    </div>
  );
});
