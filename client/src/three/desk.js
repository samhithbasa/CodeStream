import {
  CanvasTexture, CircleGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, NoBlending,
  PlaneGeometry, PointLight, RepeatWrapping, SRGBColorSpace, ShaderMaterial, TorusGeometry, Vector2,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// The portfolio's Projects desk. Its monitor has a real hole in it: the page itself lies behind
// the canvas and shows through, so what is on his screen is live text, not a picture.

export const DESK = { length: 3.2, depth: 0.82, top: 0.78 };
export const SCREEN = { x: 1.99, y: 1.684, z: -0.115, w: 2.448, h: 1.377 };
export const SEAT = { x: 0.36, z: 0.76, yaw: Math.PI * 0.74 };

function random(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function walnut() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 410;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, 410);
  ["#7a5135", "#8a5f40", "#74492f", "#86593a", "#7b5236"].forEach((col, i) => g.addColorStop(i / 4, col));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 410);
  const rnd = random(77);
  for (let i = 0; i < 430; i += 1) {
    const y0 = rnd() * 410;
    const amp = 2 + rnd() * 8;
    const f = 0.0024 + rnd() * 0.0044;
    const r = rnd();
    ctx.strokeStyle = r < 0.62 ? `rgba(52,28,15,${0.06 + r * 0.24})` : `rgba(190,138,95,${(r - 0.6) * 0.3})`;
    ctx.lineWidth = 0.4 + rnd() * 1.3;
    ctx.beginPath();
    for (let x = -20; x <= 1044; x += 16) ctx.lineTo(x, y0 + Math.sin(x * f * 3 + y0 * 0.022) * amp + Math.sin(x * f * 7.3 + y0 * 0.044) * amp * 0.25);
    ctx.stroke();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function keysPicture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 220;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#b9bbc1";
  ctx.fillRect(0, 0, 512, 220);
  ctx.fillStyle = "#17181c";
  const cap = (x, y, w, h) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
  };
  [14, 14, 13, 12].forEach((n, r) => {
    for (let i = 0; i < n; i += 1) cap(10 + (i * 496) / n, 8 + r * 41, 496 / n - 4, 36);
  });
  [[8, 90], [102, 60], [166, 190], [360, 60], [424, 80]].forEach(([x, w]) => cap(x + 2, 172, w - 4, 38));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createDesk(env) {
  const group = new Group();
  const mat = (o) => new (o.clearcoat ? MeshPhysicalMaterial : MeshStandardMaterial)({ envMap: env, envMapIntensity: 0.55, roughness: 0.5, ...o });
  const add = (geometry, material, [x, y, z], parent = group, shadow = true) => {
    const m = new Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const block = (w, h, d, r = 0.006) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
  const flat = (m) => {
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  const aluminium = mat({ color: "#a9abb1", metalness: 1, roughness: 0.34, envMapIntensity: 0.8 });
  const graphite = mat({ color: "#24262b", metalness: 0.75, roughness: 0.42, envMapIntensity: 0.8 });
  const brass = mat({ color: "#c99d54", metalness: 1, roughness: 0.26, envMapIntensity: 1 });
  const wood = mat({ map: walnut(), roughness: 0.42, envMapIntensity: 0.7 });
  const ceramic = mat({ color: "#f1ede6", roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12, side: DoubleSide });

  const { length: L, depth: D, top: T } = DESK;
  add(block(L, 0.038, D, 0.008), wood, [L / 2, T - 0.019, 0]);
  for (const x of [0.6, L - 0.1]) {
    for (const z of [-D / 2 + 0.07, D / 2 - 0.07]) {
      add(block(0.05, T - 0.038, 0.05), graphite, [x, (T - 0.038) / 2, z]);
      add(new CylinderGeometry(0.02, 0.024, 0.016, 20), brass, [x, 0.008, z]);
    }
    add(block(0.05, 0.05, D - 0.14), graphite, [x, 0.06, 0]);
  }
  add(block(L - 0.75, 0.05, 0.03), graphite, [L / 2 + 0.25, T - 0.068, -D / 2 + 0.07]);
  add(block(0.6, 0.27, D - 0.2, 0.008), wood, [L - 0.46, T - 0.175, 0]);
  for (const y of [T - 0.11, T - 0.24]) {
    add(block(0.58, 0.122, 0.014, 0.004), wood, [L - 0.46, y, D / 2 - 0.094]);
    add(block(0.17, 0.009, 0.014, 0.004), brass, [L - 0.46, y + 0.022, D / 2 - 0.079]);
  }

  // Monitor: a frame round an opening
  const { x, y, z, w, h } = SCREEN;
  const rimW = 0.022;
  add(block(w + rimW * 2, rimW, 0.036, 0.008), aluminium, [x, y + h / 2 + rimW / 2, z - 0.014]);
  add(block(w + rimW * 2, rimW, 0.036, 0.008), aluminium, [x, y - h / 2 - rimW / 2, z - 0.014]);
  for (const s of [-1, 1]) add(block(rimW, h + rimW, 0.036, 0.008), aluminium, [x + s * (w / 2 + rimW / 2), y, z - 0.014]);
  const hole = add(new PlaneGeometry(w, h), new ShaderMaterial({ vertexShader: "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "void main(){gl_FragColor=vec4(0.);}", blending: NoBlending }), [x, y, z], group, false);
  hole.receiveShadow = false;
  const neck = add(block(0.3, 0.5, 0.028), aluminium, [x, T + 0.2, z - 0.09]);
  neck.rotation.x = -0.1;
  add(block(0.65, 0.016, 0.36, 0.006), aluminium, [x, T + 0.008, z - 0.03]);
  const glow = new PointLight("#fff1da", 0.6, 3.6, 1.6);
  glow.position.set(x, y - 0.2, z + 0.6);
  group.add(glow);

  // Keyboard, in front of him
  const keyboard = new Group();
  keyboard.position.set(SEAT.x + Math.sin(SEAT.yaw) * 0.55, T, SEAT.z + Math.cos(SEAT.yaw) * 0.55);
  keyboard.rotation.y = SEAT.yaw + Math.PI;
  group.add(keyboard);
  add(block(0.36, 0.014, 0.135), aluminium, [0, 0.007, 0], keyboard);
  flat(add(new PlaneGeometry(0.34, 0.118), mat({ map: keysPicture(), roughness: 0.55 }), [0, 0.0146, 0], keyboard, false));

  // Mug, notebook, plant
  const lathe = (points) => new LatheGeometry(points.map(([a, b]) => new Vector2(a, b)), 40);
  const mug = new Group();
  mug.position.set(1.15, T, 0.27);
  mug.rotation.y = -0.6;
  group.add(mug);
  add(lathe([[0, 0], [0.032, 0], [0.037, 0.004], [0.039, 0.05], [0.039, 0.092], [0.0375, 0.094], [0.036, 0.092], [0.0355, 0.02], [0, 0.016]]), ceramic, [0, 0, 0], mug);
  add(new TorusGeometry(0.024, 0.0055, 12, 28, Math.PI * 1.15), ceramic, [0.038, 0.049, 0], mug).rotation.z = -Math.PI * 0.575;
  flat(add(new CircleGeometry(0.0356, 32), mat({ color: "#2a150b", roughness: 0.08 }), [0, 0.078, 0], mug, false));
  const book = new Group();
  book.position.set(1.72, T, 0.25);
  book.rotation.y = 0.16;
  group.add(book);
  const cover = mat({ color: "#1d1f26", roughness: 0.65 });
  add(block(0.21, 0.004, 0.15, 0.002), cover, [0, 0.002, 0], book);
  add(block(0.204, 0.012, 0.145, 0.002), mat({ color: "#f3eee2", roughness: 0.95 }), [0, 0.01, 0], book);
  add(block(0.21, 0.004, 0.15, 0.002), cover, [0, 0.018, 0], book);
  add(new CylinderGeometry(0.0042, 0.0042, 0.13, 16), brass, [-0.015, 0.0245, 0.01], book).rotation.set(0, 0.5, Math.PI / 2);
  const plant = new Group();
  plant.position.set(L - 0.13, T, 0.24);
  group.add(plant);
  add(lathe([[0, 0], [0.042, 0], [0.047, 0.004], [0.058, 0.085], [0.0575, 0.089], [0.052, 0.087], [0.048, 0.07], [0, 0.07]]), ceramic, [0, 0, 0], plant);
  const rnd = random(9);
  const greens = ["#3f6b3c", "#4e7d46", "#355c36"].map((color) => mat({ color, roughness: 0.48, side: DoubleSide, envMapIntensity: 0.4 }));
  for (let i = 0; i < 17; i += 1) {
    const len = 0.11 + rnd() * 0.1;
    const wide = 0.017 + rnd() * 0.01;
    const bend = 0.35 + rnd() * 0.8;
    const leaf = new PlaneGeometry(1, 1, 4, 12);
    const a = leaf.attributes.position;
    for (let k = 0; k < a.count; k += 1) {
      const u = a.getX(k) * 2;
      const v = a.getY(k) + 0.5;
      const width = wide * Math.sin(Math.PI * Math.min(1, 0.07 + v * 0.95)) ** 0.75;
      a.setXYZ(k, u * width, (len * Math.sin(v * bend + 0.001)) / bend, (len * (1 - Math.cos(v * bend))) / bend + Math.abs(u) * width * 0.35);
    }
    leaf.computeVertexNormals();
    const m = add(leaf, greens[i % 3], [0, 0.07, 0], plant);
    m.rotation.set(0, i * 2.4, 0);
    m.rotateX(0.12 + rnd() * 0.55);
  }
  return { group, glow, plant };
}
