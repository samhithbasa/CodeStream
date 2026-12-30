import * as THREE from "three";

/**
 * Poses a Mixamo-style rig entirely in code, starting from its T-pose.
 *
 * Every rotation is written in character space (+x his left, +y up, +z forward), so the numbers
 * below read as ordinary anatomy. Feet are placed on the ground first and the knees and hips are
 * solved from them, which is what keeps planted feet planted.
 */

// Ground covered by one full stride (two steps), in character units (he is 1.82 tall)
export const STRIDE = 1.36;

const STANCE = 0.6; // share of the stride each foot spends on the ground
const REACH = 0.32; // how far ahead of the hips the heel lands
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const rot = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * DEG);
const frac = (x) => ((x % 1) + 1) % 1;

// Cubic through (x0,y0) and (x1,y1) with the given slopes
function hermite(x, x0, y0, m0, x1, y1, m1) {
  const h = x1 - x0;
  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * m1
  );
}

// Orientation whose -y runs along a limb and whose +z faces the way the joint bends
function limbFrame(dir, pole) {
  const y = dir.clone().negate();
  const z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// ---- Arms, in degrees ----
// flex: upper arm forward (+) / back (-)    out: away from the body
// turn: upper arm rolled outward (+)        elbow: bend
// palm: forearm rolled palm-up (+)          wrist: hand bent toward the palm    curl: fingers
const REST_ARM = { flex: -1, out: 9, turn: -12, elbow: 14, palm: -8, wrist: 5, curl: 20 };
const PRESENT_ARM = { flex: 20, out: 24, turn: 42, elbow: 62, palm: 50, wrist: -6, curl: 12 };
const TALK_ARM = { flex: 14, out: 12, turn: -14, elbow: 72, palm: 28, wrist: -4, curl: 16 };

// Sitting on the chair, in character units measured from where his feet stay planted
const SEAT_DROP = 0.362;
const SEAT_BACK = 0.41;

function mixArm(a, b, t) {
  const out = {};
  for (const k of Object.keys(a)) out[k] = lerp(a[k], b[k], t);
  return out;
}

export function createAnimator(root, height = 1.82) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const rootQ = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  const rig = {};
  const order = [];
  root.traverse((o) => {
    if (!o.isBone) return;
    const name = o.name.replace(/^mixamorig\d*:?/, "");
    if (rig[name]) return;
    rig[name] = {
      bone: o,
      parent: o.parent?.isBone ? o.parent.name.replace(/^mixamorig\d*:?/, "") : null,
      local: o.quaternion.clone(),
      pos: o.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot),
      quat: rootQ.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())),
    };
    order.push(name);
  });
  const hipsLocal = rig.Hips.bone.position.clone();
  const box = new THREE.Box3().setFromObject(root).applyMatrix4(toRoot);
  const unit = (box.max.y - box.min.y) / height; // rig units per character unit
  const floor = box.min.y;

  const dirOf = (a, b) => rig[b].pos.clone().sub(rig[a].pos).normalize();
  const sides = [["Left", 1], ["Right", -1]].map(([side, sign]) => {
    const hip = rig[`${side}UpLeg`].pos;
    const knee = rig[`${side}Leg`].pos;
    const ankle = rig[`${side}Foot`].pos;
    const ball = rig[`${side}ToeBase`].pos;
    const side_ = new THREE.Vector3(sign, 0, 0);
    return {
      side,
      sign,
      hip,
      thigh: hip.distanceTo(knee),
      shin: knee.distanceTo(ankle),
      thighBind: limbFrame(dirOf(`${side}UpLeg`, `${side}Leg`), Z).invert(),
      shinBind: limbFrame(dirOf(`${side}Leg`, `${side}Foot`), Z).invert(),
      ankleH: ankle.y - floor,
      ballZ: Math.hypot(ball.x - ankle.x, ball.z - ankle.z),
      toeOut: Math.atan2((ball.x - ankle.x) * sign, ball.z - ankle.z) / DEG,
      standX: Math.abs(ankle.x),
      standZ: ankle.z,
      // Levels the T-pose arm so the angles above start from exactly horizontal
      armLevel: new THREE.Quaternion().setFromUnitVectors(dirOf(`${side}Arm`, `${side}ForeArm`), side_),
      foreLevel: new THREE.Quaternion().setFromUnitVectors(dirOf(`${side}ForeArm`, `${side}Hand`), side_),
    };
  });

  // Where the ankle is, relative to the hips, at point p of that foot's stride (rig units).
  // pitch: + heel up, - toes up.
  const stancePitch = (p) => (p < 0.3 ? -20 * (1 - ease(0, 0.11, p)) : 60 * ((p - 0.3) / 0.3) ** 2.3);
  const stanceFoot = (s, p) => {
    const pitch = stancePitch(p);
    const a = pitch * DEG;
    // Rolls over the heel on landing and over the ball when pushing off
    const pivot = pitch < 0 ? -0.055 * unit : s.ballZ;
    const y = s.ankleH * Math.cos(a) + pivot * Math.sin(a);
    const z = pivot + s.ankleH * Math.sin(a) - pivot * Math.cos(a);
    return { y, z: (REACH - STRIDE * p) * unit + z, pitch, toe: Math.min(pitch, 0) };
  };
  const slope = (s, p, key) => (stanceFoot(s, p + 0.004)[key] - stanceFoot(s, p - 0.004)[key]) / 0.008;
  const footPath = (s, p) => {
    if (p <= STANCE) return stanceFoot(s, p);
    const a = stanceFoot(s, STANCE);
    const b = stanceFoot(s, 0);
    const mid = 0.77;
    const midZ = 0.02 * unit;
    const midV = 2.75 * unit;
    const midY = s.ankleH + 0.055 * unit;
    const first = p < mid;
    const pitch = first
      ? hermite(p, STANCE, a.pitch, 150, mid, 14, -330)
      : hermite(p, mid, 14, -330, 1, b.pitch, 0);
    return {
      z: first
        ? hermite(p, STANCE, a.z, slope(s, STANCE - 0.005, "z"), mid, midZ, midV)
        : hermite(p, mid, midZ, midV, 1, b.z, -0.5 * unit),
      y: first
        ? hermite(p, STANCE, a.y, slope(s, STANCE - 0.005, "y") * 0.5, mid, midY, -0.25 * unit)
        : hermite(p, mid, midY, -0.25 * unit, 1, b.y, -0.1 * unit),
      pitch,
      toe: lerp(0, pitch, ease(STANCE, 0.72, p)),
    };
  };

  const world = {}; // rotation of each bone away from the T-pose, in character space
  const put = (name, delta) => {
    if (rig[name]) world[name] = delta;
  };
  const chain = (parent, q) => world[parent].clone().multiply(q);

  const poseArm = (s, chest, arm) => {
    const { side, sign } = s;
    const shoulder = chest
      .clone()
      .multiply(rot(Z, -sign * (5 - 0.12 * Math.max(0, arm.out - 9))))
      .multiply(rot(Y, -sign * 0.12 * arm.flex));
    put(`${side}Shoulder`, shoulder);
    const upper = chest
      .clone()
      .multiply(rot(X, -arm.flex))
      .multiply(rot(Z, -sign * (90 - arm.out)))
      .multiply(rot(X, -arm.turn));
    put(`${side}Arm`, upper.clone().multiply(s.armLevel));
    const fore = upper.multiply(rot(Y, -sign * arm.elbow));
    // The roll is shared along the forearm so the wrist skin does not pinch
    put(`${side}ForeArm`, fore.clone().multiply(rot(X, -arm.palm * 0.45)).multiply(s.foreLevel));
    const hand = fore.multiply(rot(X, -arm.palm)).multiply(rot(Z, -sign * arm.wrist));
    put(`${side}Hand`, hand.clone().multiply(s.foreLevel));
    const finger = hand.clone();
    for (const [i, k] of [[1, 0.8], [2, 1.2], [3, 0.9]]) {
      finger.multiply(rot(Z, -sign * arm.curl * k));
      for (const f of ["Index", "Middle", "Ring", "Pinky"]) {
        put(`${side}Hand${f}${i}`, finger.clone().multiply(s.foreLevel));
      }
    }
  };

  const v = new THREE.Vector3();

  // Where a joint ends up, following the rotations chosen so far down from the hips
  const jointAt = (name, hipsAt) => {
    if (name === "Hips") return hipsAt.clone();
    const { parent, pos } = rig[name];
    let turning = parent;
    while (!world[turning]) turning = rig[turning].parent;
    return jointAt(parent, hipsAt).add(pos.clone().sub(rig[parent].pos).applyQuaternion(world[turning]));
  };

  const armBasis = (dir, front) =>
    new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(dir, new THREE.Vector3().crossVectors(front, dir), front)
    );

  // Bends the arm so the wrist reaches `target`, palm down and fingers forward, and blends
  // that over whatever poseArm has already set
  const reachArm = (s, hipsAt, target, amount, curl) => {
    const { side, sign } = s;
    const shoulder = jointAt(`${side}Arm`, hipsAt);
    const upperLen = rig[`${side}Arm`].pos.distanceTo(rig[`${side}ForeArm`].pos);
    const foreLen = rig[`${side}ForeArm`].pos.distanceTo(rig[`${side}Hand`].pos);
    const dir = target.clone().sub(shoulder);
    const reach = Math.min(dir.length(), (upperLen + foreLen) * 0.995);
    dir.normalize();
    const along = (upperLen ** 2 - foreLen ** 2 + reach ** 2) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, upperLen ** 2 - along ** 2));
    const pole = new THREE.Vector3(sign * 0.75, -1, -0.35);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = dir.clone().multiplyScalar(along).addScaledVector(pole, bend);
    const fore = dir.clone().multiplyScalar(reach).sub(elbow).normalize();
    const upper = elbow.normalize();
    const hinge = new THREE.Vector3().crossVectors(upper, fore).normalize();
    const bind = armBasis(new THREE.Vector3(sign, 0, 0), Z).invert();
    const upperQ = armBasis(upper, new THREE.Vector3().crossVectors(hinge, upper)).multiply(bind);
    const foreQ = armBasis(fore, new THREE.Vector3().crossVectors(hinge, fore)).multiply(bind);
    const handQ = rot(Y, -sign * 78).multiply(rot(Z, -sign * 6));
    // Share the forearm's roll with the hand so the wrist does not pinch
    const up = Y.clone().applyQuaternion(foreQ);
    const want = Y.clone().addScaledVector(fore, -fore.y).normalize();
    const roll = Math.atan2(new THREE.Vector3().crossVectors(up, want).dot(fore), up.dot(want));
    foreQ.premultiply(new THREE.Quaternion().setFromAxisAngle(fore, roll * 0.55));
    const over = (name, q) => world[name].slerp(q, amount);
    over(`${side}Arm`, upperQ.multiply(s.armLevel));
    over(`${side}ForeArm`, foreQ.multiply(s.foreLevel));
    over(`${side}Hand`, handQ.clone().multiply(s.foreLevel));
    const finger = handQ;
    for (const i of [1, 2, 3]) {
      finger.multiply(rot(Z, -sign * curl * [0.7, 1.2, 0.8][i - 1]));
      if (world[`${side}HandIndex${i}`]) over(`${side}HandIndex${i}`, finger.clone().multiply(s.foreLevel));
    }
  };
  const poseLeg = (s, pelvis, hipsAt, foot) => {
    const { side, sign } = s;
    const hip = s.hip.clone().sub(rig.Hips.pos).applyQuaternion(pelvis).add(hipsAt);
    const yaw = rot(Y, sign * (foot.toeOut - s.toeOut));
    const pole = Z.clone().applyQuaternion(rot(Y, sign * (foot.toeOut * 0.6 + 60 * (foot.out ?? 0))));
    const to = v.set(foot.x, floor + foot.y, foot.z).clone().sub(hip);
    const reach = Math.min(to.length(), (s.thigh + s.shin) * 0.9985);
    const dir = to.normalize();
    const along = (s.thigh ** 2 - s.shin ** 2 + reach ** 2) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, s.thigh ** 2 - along ** 2));
    const front = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const knee = dir.clone().multiplyScalar(along).addScaledVector(front, bend);
    const shin = dir.clone().multiplyScalar(reach).sub(knee).normalize();
    put(`${side}UpLeg`, limbFrame(knee.normalize(), pole).multiply(s.thighBind));
    put(`${side}Leg`, limbFrame(shin, pole).multiply(s.shinBind));
    put(`${side}Foot`, yaw.clone().multiply(rot(X, foot.pitch)));
    put(`${side}ToeBase`, yaw.clone().multiply(rot(X, foot.toe)));
  };

  function settle(hipsAt) {
    // Character-space rotations to each bone's own local rotation, parents first
    const done = {};
    for (const name of order) {
      const r = rig[name];
      const parentQ = r.parent ? done[r.parent] : null;
      if (world[name]) {
        done[name] = world[name].clone().multiply(r.quat);
        const base = parentQ ?? r.quat.clone().multiply(r.local.clone().invert());
        r.bone.quaternion.copy(base.clone().invert().multiply(done[name]));
      } else {
        r.bone.quaternion.copy(r.local);
        done[name] = parentQ ? parentQ.clone().multiply(r.local) : r.quat.clone();
      }
    }
    rig.Hips.bone.position.copy(hipsLocal).add(v.copy(hipsAt).sub(rig.Hips.pos));
  }

  /**
   * phase    position in the stride (whole numbers = left heel lands)
   * walk     0 standing at rest .. 1 walking
   * time     seconds, for breathing and small shifts of weight
   * present  right arm offered toward the About copy, 0..1
   * talk     both forearms up in a small conversational gesture, 0..1
   * sit      0 standing .. 1 seated on a chair behind him; his feet stay where they are
   * type     hands on the keyboard at `keys`, 0..1
   * cross    seated: the pose of the hero figure, ankle on knee and an arm on the armrest, 0..1
   * keys     { y, z } of the keyboard in character units
   * glance   head turned toward his left, in degrees
   * shuffle  { at, much }: small steps on the spot while the chair turns under him
   * action   a one-off move from cardThrow.js: right arm angles, twist, glance and nod
   */
  function animate({ phase = 0, walk = 0, time = 0, present = 0, talk = 0, sit = 0, type = 0, cross = 0, keys = null, glance: look0 = 0, shuffle = null, action = null, nod = 0 }) {
    const glance = look0 + (action?.glance ?? 0);
    const w = walk;
    const idle = 1 - w;
    const c = Math.cos(phase * TAU);
    const s1 = Math.sin(phase * TAU);
    const breath = Math.sin(time * 1.55);
    const sway = Math.sin(time * 0.62) * 0.75 + Math.sin(time * 0.23 + 1) * 0.25;

    // Pelvis: lowest just after each heel lands, highest as he passes over the foot
    const bob = 0.901 - 0.014 * Math.cos((phase - 0.05) * 2 * TAU);
    const standY = rig.Hips.pos.y - 0.006 * unit;
    const walkY = floor + bob * unit + rig.Hips.pos.y - sides[0].hip.y;
    const hipsAt = new THREE.Vector3(
      (w * 0.022 * s1 + idle * 0.018 * sway) * unit,
      lerp(standY, walkY, w),
      rig.Hips.pos.z
    );
    // Hips travel back first, then down; the chest leans over the feet to stay balanced
    hipsAt.y -= SEAT_DROP * unit * ease(0.08, 1, sit);
    hipsAt.z -= SEAT_BACK * unit * ease(0, 0.9, sit);
    const lean = 34 * Math.sin(Math.PI * clamp01(sit * 1.04)) * (1 - 0.3 * type) + 13 * type;
    const pelvis = rot(Y, -6 * c * w)
      .multiply(rot(Z, 2.6 * s1 * w + 1.3 * sway * idle))
      .multiply(rot(X, 3 * w + lean * 0.35 - 5 * sit));
    put("Hips", pelvis);

    // Chest turns against the pelvis; the head stays level and looks ahead
    const spine = rot(Y, (11 * c * w) / 3 - (2.5 * present) / 3 + (action?.twist ?? 0) / 3)
      .multiply(rot(Z, (-3.6 * s1 * w - 2 * sway * idle) / 3))
      .multiply(rot(X, 0.4 * w + 0.35 * breath * (0.4 + 0.6 * idle) + lean * 0.22));
    put("Spine", chain("Hips", spine));
    put("Spine1", chain("Spine", spine));
    put("Spine2", chain("Spine1", spine));
    const chest = world.Spine2;
    const look = rot(Y, idle * (2.5 * Math.sin(time * 0.41) + 1.5 * Math.sin(time * 0.93)) - 13 * present + glance)
      .multiply(rot(X, 1.5 * w + idle * Math.sin(time * 0.7) + 2.2 * talk * Math.sin(time * 3.1) + 9 * type * (1 - Math.min(1, Math.abs(glance) / 25)) + lean * 0.25 + nod + (action?.nod ?? 0)));
    put("Neck", chest.clone().slerp(look, 0.5));
    put("Head", chest.clone().slerp(look, 0.92));

    for (const s of sides) {
      const p = frac(phase + (s.sign > 0 ? 0 : 0.5));

      const swing = -Math.cos((p - 0.02) * TAU); // arm goes with the opposite leg
      const late = -Math.cos((p - 0.1) * TAU); // the elbow follows a beat behind
      let arm = mixArm(
        REST_ARM,
        { flex: -2 + 20 * swing, out: 8, turn: -14, elbow: 24 + 13 * late, palm: -6, wrist: 4, curl: 26 },
        w
      );
      arm.flex += idle * 0.8 * Math.sin(time * 0.8 + s.sign);
      arm.out += idle * 0.5 * breath;
      if (s.sign < 0 && present > 0) {
        arm = mixArm(arm, PRESENT_ARM, present);
        arm.elbow += present * 7 * Math.sin(time * 1.9);
        arm.palm += present * 7 * Math.sin(time * 1.3 + 1);
        arm.out += present * 3 * Math.sin(time * 1.1);
      }
      if (talk > 0) {
        arm = mixArm(arm, TALK_ARM, talk * (s.sign < 0 ? 1 : 0.85));
        arm.elbow += talk * 9 * Math.sin(time * 2.7 + s.sign * 0.7);
        arm.out += talk * 4 * Math.sin(time * 2.1 + s.sign);
      }
      if (action && s.sign < 0) arm = { ...action.arm };
      // Hands come forward to the thighs as he sits
      arm.flex += 30 * sit;
      arm.elbow += 34 * sit;
      arm.out += 3 * sit;
      poseArm(s, chest, arm);
      if (type > 0.001 && keys) {
        const tap = Math.max(0, Math.sin(time * 11 + s.sign * 1.3) * Math.sin(time * 4.3 + s.sign * 2));
        v.set(s.sign * (0.085 + 0.012 * Math.sin(time * 1.7 + s.sign)), keys.y + 0.012 * tap, keys.z);
        const wrist = v.clone().multiplyScalar(unit);
        wrist.y += floor;
        reachArm(s, hipsAt, wrist, type, 15 + 12 * tap);
      }

      if (cross > 0.001) {
        if (s.sign > 0) v.set(0.36, 0.69, -0.02);
        else v.set(-0.15, 0.72, -0.13);
        const wrist = v.clone().multiplyScalar(unit);
        wrist.y += floor;
        reachArm(s, hipsAt, wrist, cross, 14);
      }

      const step = footPath(s, p);
      // Settling out of a stride, the trailing foot is picked up rather than dragged in
      const pickUp = step.z < 0 ? w * idle * 0.2 * unit : 0;
      const tread = shuffle ? shuffle.much * 0.05 * unit * Math.max(0, Math.sin(shuffle.at * TAU) * s.sign) : 0;
      const planted = s.sign > 0;
      poseLeg(s, pelvis, hipsAt, {
        x: lerp(s.sign * lerp(s.standX * (0.86 + 0.12 * sit), 0.062 * unit, w), (planted ? -0.06 : 0.2) * unit, cross),
        y: lerp(lerp(s.ankleH, step.y, w) + pickUp + tread, planted ? s.ankleH : 0.62 * unit, cross),
        z: lerp(lerp(s.standZ + s.sign * 0.02 * unit, rig.Hips.pos.z + step.z, w), (planted ? 0.12 : 0.02) * unit, cross),
        out: planted ? 0 : cross,
        pitch: step.pitch * w,
        toe: step.toe * w,
        toeOut: lerp(13, 6, w),
      });
    }

    settle(hipsAt);
  }

  // ---- The endless run ----
  // A sprint, written as the angles of the joints over one whole stride of a leg. It starts when the
  // foot lands; at PUSHED it leaves the ground, the heel comes up behind him and the knee drives forward.
  const PUSHED = 0.27;
  const THIGH = [[0, 31], [0.1, 17], [0.2, -6], [PUSHED, -22], [0.35, -27], [0.45, -10], [0.56, 24], [0.67, 58], [0.76, 72], [0.86, 62], [0.94, 41]]; // forward +
  const KNEE = [[0, 15], [0.09, 31], [0.18, 30], [PUSHED, 24], [0.35, 48], [0.45, 94], [0.55, 118], [0.65, 112], [0.76, 80], [0.87, 34], [0.94, 13]]; // bent +
  const ANKLE = [[0, 12], [0.09, -18], [0.18, -8], [PUSHED, 20], [0.36, 26], [0.55, 14], [0.75, -2], [0.9, 2]]; // toes pointed +
  const curve = (keys, p) => {
    const n = keys.length;
    const key = (k) => [keys[((k % n) + n) % n][0] + Math.floor(k / n), keys[((k % n) + n) % n][1]];
    const i = keys.findLastIndex((k) => k[0] <= p);
    const [a, b, c, d] = [key(i - 1), key(i), key(i + 1), key(i + 2)];
    return hermite(p, b[0], b[1], (c[1] - a[1]) / (c[0] - a[0]), c[0], c[1], (d[1] - b[1]) / (d[0] - b[0]));
  };
  const leg = { thigh: sides[0].thigh / unit, shin: sides[0].shin / unit, ankle: sides[0].ankleH / unit, ball: sides[0].ballZ / unit };
  const sprintLeg = (p) => {
    const thigh = curve(THIGH, p) * DEG;
    const knee = curve(KNEE, p) * DEG;
    const pitch = (knee - thigh) / DEG + curve(ANKLE, p);
    const a = Math.max(0, pitch) * DEG;
    return {
      z: Math.sin(thigh) * leg.thigh + Math.sin(thigh - knee) * leg.shin,
      down: Math.cos(thigh) * leg.thigh + Math.cos(thigh - knee) * leg.shin, // from the hip to the ankle
      pitch,
      stand: leg.ankle * Math.cos(a) + leg.ball * Math.sin(Math.min(a, Math.PI / 2)), // height of the ankle while the ball of the foot is on the ground
    };
  };
  // The hips are carried by the foot on the ground, and fly in an arc from one foot to the other
  const carried = (p) => {
    const l = sprintLeg(p);
    return l.down + l.stand;
  };
  const [landing, leaving] = [carried(0), carried(PUSHED)];
  const hipHeight = (phase) => {
    const p = frac(phase * 2) / 2;
    if (p <= PUSHED) return carried(p);
    const t = (p - PUSHED) / (0.5 - PUSHED);
    return lerp(leaving, landing, t) + 0.16 * t * (1 - t);
  };
  const poseOf = {
    // hip: height, back: hips behind the feet, lean: whole trunk forward, bow: extra bend of the spine, look: head up or down
    run(phase) {
      const hip = hipHeight(phase);
      const at = (sign) => {
        const p = frac(phase + (sign > 0 ? 0 : 0.5));
        const { z, down, pitch } = sprintLeg(p);
        const y = hip - down - leg.ankle - Math.max(0, Math.sin(pitch * DEG)) * leg.ball * 0.6;
        // The arm goes against its leg: elbow high behind him, then the fist up in front of the chest
        const swing = Math.cos((p - 0.31) * TAU);
        const late = Math.cos((p - 0.37) * TAU);
        return { foot: { x: 0.05, y, z, pitch }, arm: { flex: -4 + 56 * swing, out: 28 - 17 * swing, turn: -4 - 22 * swing, elbow: 86 + 25 * late, palm: -10, wrist: 3, curl: 56 } };
      };
      return { hip, back: 0.02, lean: 15, bow: 9, look: 2, twist: -19 * Math.cos((phase - 0.31) * TAU), roll: 5 * Math.cos((phase - 0.13) * TAU), side: 0.018 * Math.cos((phase - 0.13) * TAU), L: at(1), R: at(-1) };
    },
    jump: () => ({ hip: 0.92, back: 0, lean: 14, bow: 8, look: 4, twist: 6,
      L: { foot: { x: 0.09, y: 0.46, z: 0.36, pitch: 6 }, arm: { flex: -34, out: 40, turn: 0, elbow: 48, palm: 0, wrist: 0, curl: 22 } },
      R: { foot: { x: 0.09, y: 0.36, z: -0.5, pitch: 62 }, arm: { flex: 72, out: 34, turn: -10, elbow: 52, palm: 0, wrist: 0, curl: 22 } } }),
    slide: () => ({ hip: 0.235, back: 0.12, lean: -48, bow: 13, look: 6, twist: 14,
      L: { foot: { x: 0.1, y: 0.02, z: 0.72, pitch: -28 }, arm: { flex: 58, out: 26, turn: 0, elbow: 34, palm: 0, wrist: 0, curl: 18 } },
      R: { foot: { x: 0.13, y: 0.03, z: 0.2, pitch: 0 }, arm: { flex: -48, out: 30, turn: 0, elbow: 22, palm: -20, wrist: -30, curl: 6 } } }),
    drop: (phase) => ({ hip: 0.9, back: 0, lean: 24, bow: 4, look: 22, twist: 0,
      L: { foot: { x: 0.16, y: 0.25 + 0.12 * Math.sin(phase * 9), z: 0.2, pitch: 30 }, arm: { flex: 20 + 30 * Math.sin(phase * 13), out: 112, turn: 0, elbow: 24, palm: 0, wrist: 0, curl: 6 } },
      R: { foot: { x: 0.16, y: 0.3 - 0.12 * Math.sin(phase * 9), z: -0.3, pitch: 50 }, arm: { flex: 20 - 30 * Math.sin(phase * 13), out: 116, turn: 0, elbow: 30, palm: 0, wrist: 0, curl: 6 } } }),
    // Knocked back, sitting on the ground and leaning on his hands
    down: () => ({ hip: 0.15, back: 0.3, lean: -26, bow: 14, look: 24, twist: 0,
      L: { foot: { x: 0.17, y: 0, z: 0.42, pitch: -12 }, arm: { flex: -38, out: 24, turn: 0, elbow: 12, palm: -20, wrist: -46, curl: 4 } },
      R: { foot: { x: 0.2, y: 0, z: 0.24, pitch: 0 }, arm: { flex: -38, out: 24, turn: 0, elbow: 12, palm: -20, wrist: -46, curl: 4 } } }),
  };
  const mix = (a, b, t) => Object.fromEntries(Object.keys(a).map((k) => [k, typeof a[k] === "object" ? mix(a[k], b[k], t) : lerp(a[k], b[k] ?? 0, t)]));

  /** phase: position in the running stride; jump, slide, drop, down: how much of each pose, 0..1 */
  animate.run = ({ phase = 0, time = 0, bank = 0, ...much }) => {
    let pose = poseOf.run(phase);
    for (const name of ["jump", "slide", "drop", "down"]) if (much[name] > 0.001) pose = mix(pose, poseOf[name](time), Math.min(1, much[name]));
    const hipsAt = new THREE.Vector3(pose.side * unit, floor + pose.hip * unit + rig.Hips.pos.y - sides[0].hip.y, rig.Hips.pos.z - pose.back * unit);
    put("Hips", rot(Y, -pose.twist * 0.5).multiply(rot(Z, bank + pose.roll)).multiply(rot(X, pose.lean)));
    const spine = rot(Y, pose.twist / 2).multiply(rot(Z, -pose.roll * 0.5)).multiply(rot(X, pose.bow / 3));
    put("Spine", chain("Hips", spine));
    put("Spine1", chain("Spine", spine));
    put("Spine2", chain("Spine1", spine));
    const chest = world.Spine2;
    const look = rot(Z, bank * 0.4).multiply(rot(X, pose.look));
    put("Neck", chest.clone().slerp(look, 0.5));
    put("Head", chest.clone().slerp(look, 0.9));
    for (const s of sides) {
      const { foot, arm } = s.sign > 0 ? pose.L : pose.R;
      poseArm(s, chest, arm);
      const a = foot.pitch * DEG;
      poseLeg(s, world.Hips, hipsAt, { x: s.sign * foot.x * unit, y: s.ankleH + foot.y * unit + Math.max(0, Math.sin(a)) * s.ballZ * 0.6, z: rig.Hips.pos.z + foot.z * unit, pitch: foot.pitch, toe: Math.min(foot.pitch, foot.pitch * 0.45), toeOut: 5 });
    }
    settle(hipsAt);
  };
  return animate;
}
