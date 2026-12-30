import {
  ACESFilmicToneMapping, AmbientLight, CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, Box3, Scene, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { gsap } from "gsap";
import himUrl from "../assets/models/him.glb?url";
import chairUrl from "../assets/models/chair.glb?url";
import { createAnimator } from "./animator";
import { studioLight } from "./studio";
import { VIEWS } from "./views";

// One 3D stage for the whole site. It is built once, and each page borrows its canvas, so moving
// between pages never loads or builds the character again.

const TALL = 1.82; // his height in stage units; the floor is y = 0

function softSpot(strength) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  g.addColorStop(0, `rgba(16,17,21,${strength})`);
  g.addColorStop(0.5, `rgba(16,17,21,${strength * 0.42})`);
  g.addColorStop(1, "rgba(16,17,21,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

async function build() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [himFile, chairFile] = await Promise.all([loader.loadAsync(himUrl), loader.loadAsync(chairUrl)]);

  const gl = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  gl.debug.checkShaderErrors = false; // asking for errors makes the page wait for the graphics card
  gl.toneMapping = ACESFilmicToneMapping;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = PCFShadowMap;
  gl.domElement.setAttribute("aria-hidden", "true");
  gl.domElement.className = "stage-canvas";
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 60);
  const env = studioLight(gl);

  const ambient = new AmbientLight("#ffffff", 0.5);
  const sky = new HemisphereLight("#F4F2F8", "#9691B1", 0.8);
  const key = new DirectionalLight("#FFF8EC", 2.1);
  key.position.set(2.8, 4.2, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(1024);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 3;
  Object.assign(key.shadow.camera, { left: -2.6, right: 3.4, top: 3, bottom: -2.2, near: 0.1, far: 12 });
  const rim = new DirectionalLight("#D4A95A", 1.1);
  rim.position.set(-3.5, 2.8, -2.5);
  scene.add(ambient, sky, key, key.target, rim);

  // Him: a T-pose; every pose is worked out in animator.js
  const him = new Group();
  const body = himFile.scene;
  body.traverse((o) => {
    if (!o.isMesh) return;
    const { map, normalMap } = o.material;
    for (const t of [map, normalMap]) if (t) t.anisotropy = 4;
    o.material = new MeshStandardMaterial({ color: "#d2d2d2", roughness: 0.62, map, normalMap, envMap: env, envMapIntensity: 0.42 });
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  const animate = createAnimator(body);
  const box = new Box3().setFromObject(body);
  const size = box.getSize(new Vector3());
  body.scale.setScalar(TALL / Math.max(size.x, size.y, size.z));
  body.updateMatrixWorld(true);
  box.setFromObject(body);
  const mid = box.getCenter(new Vector3());
  body.position.set(-mid.x, -box.min.y, -mid.z);
  him.add(body);
  scene.add(him);

  // His chair, 1.56 tall, facing +z with the middle of its base on the origin
  const chair = new Group();
  const seat = chairFile.scene;
  seat.rotation.y = -Math.PI / 2;
  seat.updateMatrixWorld(true);
  box.setFromObject(seat);
  const k = 1.56 / (box.max.y - box.min.y);
  box.getCenter(mid);
  seat.scale.setScalar(k);
  seat.position.set(-mid.x * k, -box.min.y * k, -mid.z * k);
  seat.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    Object.assign(o.material, { envMap: env, envMapIntensity: 0.45 });
  });
  chair.add(seat);
  scene.add(chair);

  const spot = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: softSpot(0.42), transparent: true, depthWrite: false, toneMapped: false }));
  spot.rotation.x = -Math.PI / 2;
  spot.position.y = 0.004;
  scene.add(spot);

  // Textures go to the graphics card one by one, with time for the page in between
  const pictures = new Set();
  scene.traverse((o) => ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap"].forEach((k) => o.material?.[k] && pictures.add(o.material[k])));
  for (const t of pictures) {
    gl.initTexture(t);
    await new Promise((r) => setTimeout(r));
  }

  const kit = { gl, scene, camera, env, him, body, animate, chair, spot, key, rim, sky, ambient, extras: {}, width: 1, height: 1 };

  // ---- Showing it on a page ----
  let shown = null;
  let dpr = 1;
  let slow = 0;
  const resize = () => {
    const { host } = shown;
    kit.width = Math.max(1, host.clientWidth);
    kit.height = Math.max(1, host.clientHeight);
    camera.aspect = kit.width / kit.height;
    gl.setPixelRatio(dpr);
    gl.setSize(kit.width, kit.height, false);
    shown.view.size?.(kit, shown.memory);
    shown.dirty = true;
  };
  let last = 0;
  const frame = (time, deltaMs) => {
    if (!shown?.ready || !shown.near || document.hidden) return;
    const dt = Math.min(0.05, last ? time - last : 0.016);
    last = time;
    // A slow graphics card gets fewer pixels, never fewer frames
    if (shown.drawn > 20) {
      slow = deltaMs > (shown.view.pace?.(kit) ?? 24) ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 24 && (dpr > 0.8 || shown.view.lighten)) {
        slow = 0;
        // A page with effects of its own may give one of those up instead of pixels
        if (!shown.view.lighten?.(kit, dpr) && dpr > 0.8) {
          dpr = Math.max(0.8, dpr * 0.82);
          resize();
        }
      }
    }
    const draw = shown.view.update(kit, shown.state, dt, time, shown.memory);
    if (draw === false && !shown.dirty) return;
    shown.dirty = false;
    shown.drawn += 1;
    if (shown.view.render) shown.view.render(kit, shown.memory, time);
    else gl.render(scene, camera);
    if (shown.drawn === 1) {
      gl.domElement.classList.add("on");
      shown.onReady?.();
    }
  };
  gsap.ticker.add(frame);

  /** Puts the canvas into `host`. `state` is a plain object the page may change at any time. */
  return {
    kit,
    show(host, name, state, onReady) {
      shown?.leave();
      const view = typeof name === "string" ? VIEWS[name] : name; // a page may bring its own
      gl.domElement.classList.remove("on");
      dpr = Math.min(window.devicePixelRatio || 1, view.sharp?.(window.innerWidth) ?? (window.innerWidth < 768 ? 1.75 : 2));
      const me = { host, view, state, near: true, drawn: 0, memory: {}, onReady };
      const sizes = new ResizeObserver(resize);
      const seen = new IntersectionObserver(([e]) => {
        me.near = e.isIntersecting;
        me.dirty = true;
      }, { rootMargin: "120px" });
      me.leave = () => {
        if (shown !== me) return;
        sizes.disconnect();
        seen.disconnect();
        view.leave?.(kit, me.memory);
        gl.domElement.remove();
        shown = null;
      };
      shown = me;
      last = 0;
      host.append(gl.domElement);
      view.enter(kit, state, me.memory);
      resize();
      sizes.observe(host);
      seen.observe(host);
      // The graphics card prepares its programs beside the page, not in front of it
      view.update(kit, state, 0.016, 0, me.memory);
      (view.compile?.(kit, me.memory) ?? gl.compileAsync(scene, camera)).catch(() => {}).then(() => (me.ready = true));
      return me.leave;
    },
  };
}

let stage = null;
/** Starts the download the first time it is asked for */
export const getStage = () => (stage ??= build());
