import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, Fog, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { HALF, LANE, createRun } from "./run";
import { isDark } from "../lib/theme";
import { calm } from "../lib/scroll";

// What the endless run looks like: a way of pale slabs in the air, with keys of a keyboard,
// bars and gates on it. The rules are in run.js.

const { clamp, lerp } = MathUtils;
const near = (now, goal, dt, speed) => now + (goal - now) * (1 - Math.exp(-dt * speed));
const SLAB = 1.4;
const m4 = new Matrix4();
const v = new Vector3();

function picture(size, draw) {
  const c = document.createElement("canvas");
  [c.width, c.height] = size;
  draw(c.getContext("2d"), ...size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Shapes and colours, made once and kept */
function createParts(env) {
  const solid = (color, more) => new MeshStandardMaterial({ color, roughness: 0.55, envMap: env, envMapIntensity: 0.5, ...more });
  const parts = {
    slab: new RoundedBoxGeometry(HALF * 2, 0.34, SLAB - 0.05, 2, 0.05),
    edge: new BoxGeometry(0.11, 0.13, SLAB - 0.05),
    pillar: new BoxGeometry(1.5, 9, 1.5),
    key: new RoundedBoxGeometry(1.12, 1.12, 0.72, 3, 0.13),
    face: new PlaneGeometry(0.8, 0.8),
    bar: new RoundedBoxGeometry(HALF * 2 - 0.1, 0.3, 0.3, 3, 0.1),
    post: new BoxGeometry(0.14, 0.42, 0.14),
    gate: new RoundedBoxGeometry(HALF * 2 + 0.5, 1.15, 0.42, 3, 0.12),
    leg: new BoxGeometry(0.24, 2.4, 0.3),
    stripe: new BoxGeometry(HALF * 2 + 0.52, 0.07, 0.44),
    coin: new CylinderGeometry(0.23, 0.23, 0.06, 28).rotateX(Math.PI / 2),
    square: new BoxGeometry(HALF * 2, 0.34, HALF * 2),
    sign: new PlaneGeometry(3, 1.5),
    pale: solid("#ffffff"), under: solid("#ffffff"), cap: solid("#ffffff", { roughness: 0.5 }), gold: solid("#c99d54", { metalness: 0.55, roughness: 0.32, envMapIntensity: 0.9 }),
    words: new Map(), signs: {},
  };
  parts.word = (text) => {
    if (!parts.words.has(text)) {
      parts.words.set(text, new MeshBasicMaterial({ transparent: true, map: picture([256, 256], (g, w) => {
        g.fillStyle = "#101115";
        g.font = `600 ${text.length > 3 ? 74 : 96}px "JetBrains Mono Variable", Consolas, monospace`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(text, w / 2, w / 2);
      }) }));
    }
    return parts.words.get(text);
  };
  for (const turn of [-1, 1]) {
    parts.signs[turn] = new MeshBasicMaterial({ transparent: true, map: picture([512, 256], (g) => {
      g.translate(256, 128);
      g.scale(turn, 1);
      g.lineWidth = 34;
      g.lineCap = g.lineJoin = "round";
      g.strokeStyle = "#c99d54";
      for (const x of [-110, 0, 110]) {
        g.beginPath();
        g.moveTo(x - 34, -72);
        g.lineTo(x + 34, 0);
        g.lineTo(x - 34, 72);
        g.stroke();
      }
    }) });
  }
  parts.paint = (dark, fog) => {
    parts.pale.color.set(dark ? "#3b3942" : "#ebe6f7");
    parts.under.color.set(dark ? "#2a2930" : "#aaa5c2");
    parts.cap.color.set(dark ? "#d6d3e4" : "#fbf9fe");
    fog.color.set(getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#f4f2f8");
  };
  return parts;
}

/** One straight piece with everything on it. Its front is +z, his right is -x. */
function buildPiece(parts, piece) {
  const group = new Group();
  const things = [];
  const add = (geometry, material, x, y, z, shadow = true) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    group.add(mesh);
    return mesh;
  };
  const many = (geometry, material, places) => {
    const mesh = new InstancedMesh(geometry, material, places.length);
    places.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m4.makeTranslation(x, y, z)));
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    things.push(mesh);
  };
  const holes = piece.rows.filter((r) => r.kind === "gap");
  const slabs = [];
  // Between two holes the slabs are spread so that they end exactly at the hole
  let from = piece.number ? HALF : -26;
  for (const to of [...holes.map((r) => [r.d - r.long / 2, r.d + r.long / 2]), [piece.length - HALF, 0]]) {
    const count = Math.max(1, Math.round((to[0] - from) / SLAB));
    for (let i = 0; i < count; i += 1) slabs.push(from + ((i + 0.5) * (to[0] - from)) / count);
    from = to[1];
  }
  many(parts.slab, parts.pale, slabs.map((z) => [0, -0.17, z]));
  many(parts.edge, parts.gold, slabs.flatMap((z) => [[HALF - 0.05, 0.05, z], [0.05 - HALF, 0.05, z]]));
  const posts = [];
  for (let z = 8; z < piece.length; z += 14) if (!holes.some((r) => Math.abs(r.d - z) < 2.5)) posts.push([0, -4.84, z]);
  if (posts.length) many(parts.pillar, parts.under, posts);
  add(parts.square, parts.pale, 0, -0.17, piece.length, false).receiveShadow = true;
  const sign = add(parts.sign, parts.signs[piece.turn], 0, 2.1, piece.length + HALF + 0.6, false);
  sign.rotation.y = Math.PI;

  for (const row of piece.rows) {
    if (row.kind === "hurdle") {
      add(parts.bar, parts.gold, 0, 0.55, row.d);
      for (const x of [-1.7, 0, 1.7]) add(parts.post, parts.under, x, 0.21, row.d);
    }
    if (row.kind === "beam") {
      add(parts.gate, parts.cap, 0, 1.72, row.d);
      add(parts.stripe, parts.gold, 0, 1.16, row.d, false);
      for (const x of [-1, 1]) add(parts.leg, parts.under, x * (HALF + 0.2), 1.1, row.d);
    }
    if (row.kind === "keys") row.lanes.forEach((l, i) => {
      add(parts.key, parts.cap, -l * LANE, 0.6, row.d);
      add(parts.face, parts.word(row.words[i]), -l * LANE, 0.62, row.d - 0.365, false).rotation.y = Math.PI;
    });
  }
  const coins = piece.coins.map((c) => ({ coin: c, mesh: add(parts.coin, parts.gold, -c.lane * LANE, c.y, c.d, false) }));

  // Loose keys floating beside the way, so that speed can be felt
  const loose = [];
  for (let z = 3; z < piece.length; z += 6) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const key = add(parts.key, Math.random() < 0.22 ? parts.gold : parts.cap, side * (4.6 + Math.random() * 6), -2.5 + Math.random() * 5, z + Math.random() * 3, false);
    key.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    key.scale.setScalar(0.5 + Math.random() * 0.9);
    loose.push(key);
  }
  return { group, coins, loose, free: () => things.forEach((t) => t.dispose()) };
}

/**
 * state.press(key) and state.begin() are put there by the view; the page may give
 * state.onScore({ score, coins }), state.onOver({ score, why }) and state.paused.
 */
export const runView = {
  enter(kit, state, m) {
    kit.extras.run ??= { parts: createParts(kit.env), fog: new Fog("#f4f2f8", 14, 46) };
    const { parts, fog } = kit.extras.run;
    parts.paint((m.dark = isDark()), fog);
    kit.scene.fog = fog;
    kit.him.visible = true;
    kit.chair.visible = false;
    kit.spot.visible = true;
    if (kit.extras.desk) kit.extras.desk.group.visible = false;
    if (kit.extras.floor) kit.extras.floor.visible = false;
    kit.key.castShadow = true;
    kit.camera.clearViewOffset();
    kit.camera.up.set(0, 1, 0);
    m.fov = kit.camera.fov;
    m.world = new Group();
    kit.scene.add(m.world);
    m.shown = new Map();
    m.go = 0;
    const fresh = () => {
      m.shown.forEach((s) => (m.world.remove(s.group), s.free()));
      m.shown.clear();
      m.run = createRun();
      m.places = [{ x: 0, z: 0, yaw: 0 }];
      Object.assign(m, { yaw: 0, jump: 0, slide: 0, drop: 0, down: 0, fall: 0, speed: 0, phase: 0, back: 0, bank: 0, since: 0, told: false, score: -1, height: 0 });
      state.run = m.run;
    };
    fresh();
    state.begin = () => {
      if (m.going && !m.run.over) return;
      if (m.run.over) fresh();
      m.going = true;
    };
    state.press = (key) => m.going && !state.paused && m.run.press(key);
  },

  update(kit, state, dt, time, m) {
    const { run, places } = m;
    const { parts, fog } = kit.extras.run;
    if (m.dark !== isDark()) parts.paint((m.dark = isDark()), fog);
    if (m.going && !state.paused) run.step(dt);
    if (state.paused && m.going) return;

    // Where every piece lies: it starts in the middle of the corner before it
    while (places.length < run.pieces.length) {
      const i = places.length - 1;
      const { x, z, yaw } = places[i];
      const { length, turn } = run.pieces[i];
      places.push({ x: x + Math.sin(yaw) * length, z: z + Math.cos(yaw) * length, yaw: yaw - turn * (Math.PI / 2) });
    }
    for (let i = Math.max(0, run.at - 1); i <= run.at + 2; i += 1) {
      if (m.shown.has(i) || !run.pieces[i]) continue;
      if (i > run.at + 1 && m.shown.size > 1 && m.busy > 0) continue; // never two new pieces in one frame
      const made = buildPiece(parts, run.pieces[i]);
      made.group.position.set(places[i].x, 0, places[i].z);
      made.group.rotation.y = places[i].yaw;
      m.world.add(made.group);
      m.shown.set(i, made);
      m.busy = 2;
    }
    m.busy = Math.max(0, (m.busy ?? 0) - 1);
    for (const [i, s] of m.shown) {
      if (i < run.at - 1) {
        m.world.remove(s.group);
        s.free();
        m.shown.delete(i);
        continue;
      }
      for (const c of s.coins) {
        c.mesh.visible = !c.coin.taken;
        c.mesh.rotation.y = time * 3.2 + c.coin.d;
      }
      if (!calm) for (const key of s.loose) key.rotation.y += dt * 0.35;
    }

    // Him
    const place = places[run.at];
    const [fx, fz] = [Math.sin(place.yaw), Math.cos(place.yaw)];
    const fallen = run.over === "gap" || run.over === "edge";
    m.speed = near(m.speed, m.going && !run.over ? run.speed : 0, dt, run.over ? 9 : 5);
    if (run.over && run.over !== "hit") {
      m.fall += dt;
      m.back += m.speed * dt;
      m.height = -11 * m.fall ** 2;
    } else if (run.over) {
      m.back = near(m.back, -0.95, dt, 9);
      m.height = near(m.height, 0, dt, 9);
    } else m.height = run.y;
    const d = run.d + m.back;
    kit.him.position.set(place.x + fx * d - fz * run.x, m.height, place.z + fz * d + fx * run.x);
    m.go = near(m.go, m.going ? 1 : 0, dt, 4);
    const turnBy = Math.atan2(Math.sin(place.yaw - m.yaw), Math.cos(place.yaw - m.yaw));
    m.yaw += turnBy * (1 - Math.exp(-dt * 9));
    kit.him.rotation.y = m.yaw + turnBy * 0.55;
    m.phase += dt * clamp(m.speed / 5.2, 0, 2.5);
    m.jump = near(m.jump, run.y > 0 && !run.over ? 1 : 0, dt, run.y > 0 ? 16 : 13);
    m.slide = near(m.slide, run.slide > 0 && run.y === 0 && !run.over ? 1 : 0, dt, run.slide > 0 ? 20 : 11);
    m.drop = near(m.drop, fallen ? 1 : 0, dt, 9);
    m.down = near(m.down, run.over === "hit" ? 1 : 0, dt, 10);
    m.bank = near(m.bank, clamp((run.lane * LANE - run.x) * 13, -13, 13) - clamp(turnBy * 14, -14, 14), dt, 12);
    if (m.going) kit.animate.run({ phase: m.phase, time, jump: m.jump, slide: m.slide, drop: m.drop, down: m.down, bank: m.bank });
    else kit.animate({ time: calm ? 0.4 : time });
    kit.spot.visible = !fallen && !run.pieces[run.at].rows.some((r) => r.kind === "gap" && Math.abs(r.d - run.d) < r.long / 2);
    kit.spot.position.set(kit.him.position.x, 0.008, kit.him.position.z);
    kit.spot.scale.setScalar(Math.max(0.5, 1.15 - run.y * 0.35));

    // The camera: beside him while he waits, behind him while he runs
    const { camera } = kit;
    const tall = kit.width < kit.height;
    const around = m.yaw + Math.PI * 0.78 * (1 - m.go);
    const behind = lerp(tall ? 5.4 : 4.4, tall ? 5.2 : 4.3, m.go) - (m.down * 0.5);
    const fov = lerp(tall ? 50 : 40, tall ? 74 : 60 + (run.speed - 8) * 0.9, m.go);
    camera.fov = fov;
    v.set(kit.him.position.x, 0, kit.him.position.z).addScaledVector({ x: Math.cos(m.yaw), y: 0, z: -Math.sin(m.yaw) }, run.x * 0.35 * m.go);
    m.lift = near(m.lift ?? 0, Math.max(0, m.height) * 0.3, dt, 9);
    camera.position.set(v.x - Math.sin(around) * behind, lerp(1.5, tall ? 3.35 : 2.65, m.go) + m.lift, v.z - Math.cos(around) * behind);
    const ahead = 4 * m.go;
    camera.lookAt(v.x + Math.sin(m.yaw) * ahead, lerp(tall ? 0.7 : 0.95, 0.85, m.go) + m.lift, v.z + Math.cos(m.yaw) * ahead);
    // While he waits, the words stand on the left (above him on phones)
    camera.setViewOffset(kit.width, kit.height, (tall ? 0 : -0.2 * kit.width) * (1 - m.go), (tall ? -0.16 * kit.height : 0) * (1 - m.go), kit.width, kit.height);
    camera.updateProjectionMatrix();
    // The light comes from the side the camera is on, so his back is never dark
    kit.key.position.set(v.x - Math.sin(around + 0.7) * 3.4, 5, v.z - Math.cos(around + 0.7) * 3.4);
    kit.key.target.position.set(v.x + Math.sin(m.yaw) * 1.1, 0.4, v.z + Math.cos(m.yaw) * 1.1);
    kit.rim.position.set(v.x + Math.sin(m.yaw) * 4, 3, v.z + Math.cos(m.yaw) * 4);
    kit.rim.target.position.copy(kit.him.position);
    kit.rim.target.updateMatrixWorld();

    const score = run.score();
    if (score !== m.score && m.going) state.onScore?.({ score: (m.score = score), coins: run.coins });
    if (run.over && (m.since += dt) > 0.75 && !m.told) {
      m.told = true;
      state.onOver?.({ score, why: run.over });
    }
  },

  leave(kit, m) {
    kit.scene.fog = null;
    kit.camera.fov = 38;
    kit.camera.clearViewOffset();
    kit.him.position.set(0, 0, 0);
    kit.rim.position.set(-3.5, 2.8, -2.5);
    kit.rim.target.position.set(0, 0, 0);
    kit.rim.target.updateMatrixWorld();
    m.shown.forEach((s) => s.free());
    kit.scene.remove(m.world);
  },
};
