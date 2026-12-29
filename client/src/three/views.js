import { MathUtils, Mesh, PlaneGeometry, ShadowMaterial, Vector3 } from "three";
import { DESK, SCREEN, SEAT, createDesk } from "./desk";
import { STRIDE } from "./animator";
import { calm } from "../lib/scroll";

const { lerp, clamp, smoothstep: smooth } = MathUtils;
const FEET = 0.5; // his feet are this far in front of the middle of the chair
const near = (now, goal, dt, speed) => now + (goal - now) * (1 - Math.exp(-dt * speed));
const v = new Vector3();

/** px position of a point on the stage, inside the canvas */
function toPx(kit, x, y, z) {
  v.set(x, y, z).project(kit.camera);
  return [((v.x + 1) / 2) * kit.width, ((1 - v.y) / 2) * kit.height];
}

/** CSS matrix that lays a w × h box onto four corners (top left, top right, bottom right, bottom left) */
export function matrixFor(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  return `matrix3d(${[a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1].map((n) => n.toFixed(9)).join(",")})`;
}

function seatHim(kit, x, z, yaw) {
  kit.chair.position.set(x, 0, z);
  kit.chair.rotation.y = yaw;
  kit.him.position.set(x + Math.sin(yaw) * FEET, 0, z + Math.cos(yaw) * FEET);
  kit.him.rotation.y = yaw;
}

function floorShadow(kit) {
  if (!kit.extras.floor) {
    const floor = new Mesh(new PlaneGeometry(16, 9), new ShadowMaterial({ color: "#2b2540", opacity: 0.26 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    kit.scene.add((kit.extras.floor = floor));
  }
  kit.extras.floor.visible = true;
}

function reset(kit) {
  kit.him.visible = true;
  kit.chair.visible = false;
  kit.spot.visible = true;
  if (kit.extras.desk) kit.extras.desk.group.visible = false;
  kit.camera.clearViewOffset();
  kit.camera.up.set(0, 1, 0);
}

/** Home: he types at his desk, and `state.p` (0 to 1) moves the visitor into his monitor.
    `state.place(css, facing)` receives where the real page has to lie. */
const desk = {
  enter(kit, state, m) {
    reset(kit);
    kit.extras.desk ??= createDesk(kit.env);
    if (!kit.extras.desk.group.parent) kit.scene.add(kit.extras.desk.group);
    kit.extras.desk.group.visible = true;
    kit.chair.visible = true;
    floorShadow(kit);
    kit.key.position.set(-0.6, 3.8, 3.2);
    kit.key.target.position.set(1.1, 0.4, 0);
    kit.rim.intensity = 0.7;
    m.glance = 0;
    m.p = state.p;
    m.in = calm ? 1 : 0;
    seatHim(kit, SEAT.x, SEAT.z, SEAT.yaw);
    kit.spot.position.set(1.5, 0.003, 0.35);
    kit.spot.scale.set(5.2, 2.8, 1);
  },
  update(kit, state, dt, time, m) {
    const { camera } = kit;
    const small = kit.width < 760;
    m.p = state.p;
    m.in = Math.min(1, m.in + dt / 1.6);
    const arrive = 1 - (1 - m.in) ** 3;
    const go = smooth(m.p, 0, 1);

    // Far away the whole desk is in view, on the right (below on phones); near, only the screen
    const tan = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const fit = Math.min(1, (small ? 0.95 : 0.84), (0.8 * kit.height * (SCREEN.w / SCREEN.h)) / kit.width);
    const close = SCREEN.w / 2 / fit / (tan * camera.aspect);
    const wide = small ? 4.15 / (2 * tan * camera.aspect) : Math.max(6.2, 5.75 / (2 * tan * camera.aspect));
    const drift = calm ? 0 : Math.sin(time * 0.3) * 0.05 * (1 - go);
    const px = state.pointer?.x ?? 0;
    m.px = near(m.px ?? 0, px, dt, 3);
    const from = [1.35 + m.px * 0.22 + drift - 0.5 * (1 - arrive), 1.72 + 0.25 * (1 - arrive), wide * (1.06 - 0.06 * arrive)];
    const to = [SCREEN.x, SCREEN.y, SCREEN.z + close];
    const travel = go;
    camera.position.set(lerp(from[0], to[0], travel), lerp(from[1], to[1], travel), Math.exp(lerp(Math.log(from[2]), Math.log(to[2]), travel)));
    camera.lookAt(lerp(1.42, SCREEN.x, travel), lerp(1.08, SCREEN.y, travel), SCREEN.z);
    const away = 1 - travel;
    camera.setViewOffset(kit.width, kit.height, (small ? 0 : -0.215 * kit.width) * away, (small ? -0.2 : 0.02) * kit.height * away - (small ? 0 : 0.032) * kit.height * travel, kit.width, kit.height);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    m.glance = near(m.glance, state.look ? 52 : 0, dt, 3.4);
    const still = calm ? 0.4 : time;
    kit.animate({ time: still, sit: 1, type: 1 - clamp(m.glance / 52, 0, 1) * 0.12, glance: m.glance, keys: { y: DESK.top + 0.045, z: 0.55 - FEET - 0.12 } });
    if (!calm) kit.extras.desk.plant.rotation.z = Math.sin(time * 0.8) * 0.012;

    const l = SCREEN.x - SCREEN.w / 2, r = SCREEN.x + SCREEN.w / 2, t = SCREEN.y + SCREEN.h / 2, b = SCREEN.y - SCREEN.h / 2;
    state.place?.([toPx(kit, l, t, SCREEN.z), toPx(kit, r, t, SCREEN.z), toPx(kit, r, b, SCREEN.z), toPx(kit, l, b, SCREEN.z)]);
  },
  leave(kit) {
    kit.extras.desk.group.visible = false;
    kit.extras.floor.visible = false;
  },
};

/** Features and Not found: he walks. state: at (px from the left, where he should be), present, look,
    side (1: he presents to the left of the screen, -1: to the right) */
const walk = {
  enter(kit, state, m) {
    reset(kit);
    kit.key.position.set(2.8, 4.2, 3.2);
    kit.key.target.position.set(0, 0.8, 0);
    kit.rim.intensity = 1.1;
    kit.key.castShadow = false;
    Object.assign(m, { x: null, phase: 0, w: 0, face: 0, present: 0, look: 0, side: state.side ?? 1 });
    kit.spot.scale.set(1.15, 0.85, 1);
  },
  update(kit, state, dt, time, m) {
    const { camera } = kit;
    const tan = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const tall = state.tall ?? 0.74; // his share of the height of the canvas
    const far = TALL_VIEW / tall / (2 * tan);
    const unit = kit.height / (TALL_VIEW / tall); // px per stage unit
    camera.position.set(0, 0.95, far);
    camera.lookAt(0, 0.95, 0);
    camera.setViewOffset(kit.width, kit.height, 0, -(((state.floor ?? 0.93) - 0.5) * kit.height - 0.95 * unit), kit.width, kit.height);
    camera.updateProjectionMatrix();

    const goal = ((state.at ?? kit.width / 2) - kit.width / 2) / unit;
    if (m.x === null) m.x = calm ? goal : state.from !== undefined ? (state.from - kit.width / 2) / unit : goal;
    const most = 2.1 * dt; // a brisk walk, however fast the page is scrolled
    const step = calm ? goal - m.x : clamp((goal - m.x) * (1 - Math.exp(-dt * 7)), -most, most);
    m.x += step;
    const speed = Math.abs(step) / Math.max(dt, 0.001);
    m.phase += Math.min(Math.abs(step) / STRIDE, 1.9 * dt);
    m.w = near(m.w, smooth(speed, 0.05, 0.45), dt, speed > 0.2 ? 10 : 5);
    const facing = speed > 0.12 ? Math.sign(step) * Math.PI * 0.46 : state.face ?? 0;
    m.face = near(m.face, facing, dt, 8);
    m.present = near(m.present, (state.present ?? 0) * (1 - m.w), dt, 4);
    m.look = near(m.look, (state.look ?? 0) * (1 - m.w), dt, 4);
    // He can only present with one arm, so for the other side he becomes his mirror image. That
    // happens in the middle of a step, seen from the side, with the legs half a stride on.
    const side = state.side ?? 1;
    if (side !== m.side && (calm || (Math.abs(m.face) > 1.2 && m.w > 0.8))) {
      m.side = side;
      m.phase += 0.5;
    }
    if (side !== m.side) m.present = near(m.present, 0, dt, 8);
    kit.him.scale.x = m.side;
    kit.him.position.set(m.x, 0, 0);
    kit.him.rotation.y = m.face;
    kit.spot.position.set(m.x, 0.003, 0.02);
    kit.animate({ phase: m.phase, walk: m.w, time: calm ? 0.4 : time, present: m.present, glance: m.look * m.side });
    state.onAt?.(m.x * unit + kit.width / 2, m.w, m.present);
  },
  leave(kit) {
    kit.key.castShadow = true;
    kit.him.scale.x = 1;
  },
};
const TALL_VIEW = 1.9;

export const VIEWS = { desk, walk };
