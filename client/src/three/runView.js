import { BackSide, CanvasTexture, Color, DirectionalLight, DoubleSide, FogExp2, Group, MathUtils, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, PointLight, Scene, Vector3, Vector4 } from "three";
import { HALF, LANE, createRun } from "./run";
import { buildPiece, getStreet } from "./street";
import { createBirds } from "./birds";
import { createSkin } from "./skin";
import { LAMPS, createFilm } from "./film";
import { isDark } from "../lib/theme";
import { calm } from "../lib/scroll";

// What the endless run looks like: an old street after the rain, in the last sun of the day, and at
// night when the dark colours are on. The rules are in run.js, the houses in street.js.

const { clamp, lerp } = MathUtils;
const near = (now, goal, dt, speed) => now + (goal - now) * (1 - Math.exp(-dt * speed));
const v = new Vector3();
const front = new Vector3();
const POOL = 5; // lamps that really light the street; the others only glow

const DAY = {
  haze: "#dcc3a4", thick: 0.0085, sky: 0.85, env: 0.8, sun: "#ffd29a", power: 5.2, way: new Vector3(0.62, 0.62, 0.45), fill: 1.5, rim: new Color("#ffd9a6").multiplyScalar(2.3), fillColor: "#fff1dc", exposure: 0.95,
  lamp: 0, glass: 0.9, bulb: 1.6, amber: 3.2, arrows: 3.4, lit: [0.22, 1.5], air: { sun: new Color("#ffc98a").multiplyScalar(1.9), lamp: new Color("#ffb05c").multiplyScalar(0.05), haze: 0.026, bloom: 0.2 },
};
const NIGHT = {
  haze: "#141726", thick: 0.0125, sky: 0.6, env: 0.15, sun: "#a9b9e6", power: 0.75, way: new Vector3(0.5, 0.8, 0.35), fill: 1.5, rim: new Color("#ffb56a").multiplyScalar(1.1), fillColor: "#c9d2f2", exposure: 1.12,
  lamp: 26, glass: 7, bulb: 5, amber: 5, arrows: 4, lit: [0.46, 3.4], air: { sun: new Color("#8ea2d8").multiplyScalar(0.16), lamp: new Color("#ffb05c").multiplyScalar(1.5), haze: 0.03, bloom: 0.34 },
};

/** Everything of the game that is kept between visits */
export async function prepareRun(kit) {
  if (kit.extras.run) return;
  const parts = await getStreet(kit.gl);
  await parts.air(isDark());
  if (kit.extras.run) return;
  const scene = new Scene();
  scene.fog = new FogExp2("#000000", 0.01);
  const sun = new DirectionalLight("#ffffff", 1);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2.2;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 90 });
  // The shadow of the houses is drawn again only when he has come a few metres further. His own has
  // a small map that moves with him; see the first lines of street.js.
  sun.shadow.autoUpdate = false;
  const his = new DirectionalLight("#ffffff", 0);
  his.castShadow = true;
  his.shadow.mapSize.setScalar(768);
  Object.assign(his.shadow, { bias: -0.0005, normalBias: 0.02, radius: 2 });
  Object.assign(his.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 1, far: 30 });
  const fill = new DirectionalLight("#ffffff", 0.5); // keeps his back readable, wherever the sun is
  const pool = Array.from({ length: POOL }, () => new PointLight("#ffb366", 0, 13, 1.8));
  const birds = createBirds();
  const above = new Group(); // the sky comes last, where nothing else has been drawn
  above.renderOrder = 99;
  above.add(parts.sky);
  scene.add(sun, sun.target, his, his.target, fill, fill.target, ...pool, above, birds.mesh);
  const { shadowMap } = kit.gl;
  const draw = shadowMap.render;
  const alone = new Object3D();
  shadowMap.render = (lights, from, camera) => {
    if (from !== scene) return draw.call(shadowMap, lights, from, camera);
    if (sun.shadow.needsUpdate) draw.call(shadowMap, [sun], run.world, camera);
    alone.children = [kit.him];
    return draw.call(shadowMap, [his], alone, camera);
  };
  const skin = createSkin();
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const pen = c.getContext("2d");
  const soft = pen.createRadialGradient(32, 32, 2, 32, 32, 32);
  [[0, "#e6e6e6"], [0.35, "#9a9a9a"], [0.7, "#2c2c2c"], [1, "#000000"]].forEach(([at, tone]) => soft.addColorStop(at, tone));
  pen.fillStyle = soft;
  pen.fillRect(0, 0, 64, 64);
  const dab = new CanvasTexture(c);
  // A dark spot under each foot, darkest where the sole touches the stones
  const steps = ["LeftToeBase", "RightToeBase"].map((name) => {
    let bone = null;
    kit.body.traverse((o) => o.isBone && o.name.replace(/^mixamorig\d*:?/, "") === name && (bone ??= o));
    const mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#000000", alphaMap: dab, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    scene.add(mesh);
    return { bone, mesh };
  });
  const run = { parts, scene, skin, steps, sun, his, fill, pool, birds, film: createFilm(kit.gl), look: { sun, sunColor: new Vector3(), lampColor: new Vector3(), lamps: Array.from({ length: LAMPS }, () => new Vector4()), haze: 0, bloom: 0 } };
  run.paint = async (dark) => {
    run.dark = dark;
    const air = await parts.air(dark);
    if (run.dark !== dark) return;
    const t = (run.tone = dark ? NIGHT : DAY);
    const { mat, sky } = parts;
    scene.environment = air.env;
    scene.environmentIntensity = t.env;
    scene.fog.color.set(t.haze);
    scene.fog.density = t.thick;
    Object.assign(sky.material.uniforms, { tSky: { value: air.sky }, haze: { value: scene.fog.color }, dark: { value: dark ? 1 : 0 }, power: { value: t.sky } });
    sun.color.set(t.sun);
    sun.intensity = t.power;
    fill.color.set(t.fillColor);
    fill.intensity = t.fill;
    skin.uniforms.rimColor.value.copy(t.rim);
    for (const l of pool) l.visible = t.lamp > 0; // by day nothing is calculated for them
    sun.shadow.needsUpdate = true;
    parts.lit.value.set(...t.lit);
    mat.lamp_glass.emissiveIntensity = t.glass;
    mat.bulb.color.set("#ffc27a").multiplyScalar(t.bulb);
    mat.amber.color.set("#ff9d1f").multiplyScalar(t.amber);
    for (const a of Object.values(parts.arrows)) a.color.set("#ffffff").multiplyScalar(t.arrows);
    run.look.sunColor.set(t.air.sun.r, t.air.sun.g, t.air.sun.b);
    run.look.lampColor.set(t.air.lamp.r, t.air.lamp.g, t.air.lamp.b);
    run.look.haze = t.air.haze;
    run.look.bloom = t.air.bloom;
  };
  await run.paint(isDark());
  kit.extras.run = run;
  if (import.meta.env.DEV) window.__game = Object.assign(run, { kit });
}

/**
 * state.press(key) and state.begin() are put there by the view; the page may give
 * state.onScore({ score, coins }), state.onOver({ score, why }) and state.paused.
 */
export const runView = {
  enter(kit, state, m) {
    const game = kit.extras.run;
    if (game.dark !== isDark()) game.paint(isDark());
    game.scene.add(kit.him, kit.spot);
    m.exposure = kit.gl.toneMappingExposure;
    m.clothes = [];
    kit.him.traverse((o) => o.isMesh && m.clothes.push([o, o.material]));
    for (const [mesh, plain] of m.clothes) {
      game.worn ??= new Map();
      if (!game.worn.has(plain)) {
        const material = plain.clone();
        Object.assign(material, { envMap: null, envMapIntensity: 1, onBeforeCompile: game.skin.dress, customProgramCacheKey: () => "skin" });
        // The inside too: the street would shine through hairline gaps in his clothes
        Object.assign(material, { side: DoubleSide, shadowSide: BackSide });
        material.color.set("#e6e6e6");
        material.normalScale?.setScalar(1.5);
        game.worn.set(plain, material);
      }
      mesh.material = game.worn.get(plain);
    }
    kit.him.visible = true;
    kit.spot.visible = true;
    kit.camera.clearViewOffset();
    kit.camera.up.set(0, 1, 0);
    m.fov = kit.camera.fov;
    m.world = new Group();
    game.scene.add(m.world);
    game.world = m.world;
    game.sunAt = null;
    m.far = kit.camera.far;
    kit.camera.far = 170;
    m.shown = new Map();
    m.go = 0;
    const fresh = () => {
      m.shown.forEach((s) => (m.world.remove(s.group), s.free()));
      m.shown.clear();
      game.sunAt = null;
      m.run = createRun();
      m.places = [{ x: 0, z: 0, yaw: 0 }];
      Object.assign(m, { yaw: 0, jump: 0, slide: 0, drop: 0, down: 0, fall: 0, speed: 0, phase: 0, back: 0, bank: 0, since: 0, told: false, score: -1, height: 0 });
      state.run = m.run;
      game.birds.scatter();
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
    const game = kit.extras.run;
    if (game.dark !== isDark()) game.paint(isDark());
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
      const made = buildPiece(game.parts, run.pieces[i], run.pieces[i - 1]?.turn ?? 0);
      made.group.position.set(places[i].x, 0, places[i].z);
      made.group.rotation.y = places[i].yaw;
      m.world.add(made.group);
      m.shown.set(i, made);
      made.open = true;
    }
    // New streets go up far away and bit by bit, so that no picture has to wait for them
    let spare = 2.5;
    for (const [i, s] of m.shown) {
      while (s.open && (!m.going || i <= run.at || spare > 0)) {
        const from = performance.now();
        s.open = !s.build();
        spare -= performance.now() - from;
        if (!s.open) game.sunAt = null;
      }
      s.group.renderOrder = Math.abs(i - run.at); // what is near first: it hides the rest
    }
    for (const [i, s] of m.shown) {
      if (i < run.at - 1) {
        m.world.remove(s.group);
        s.free();
        m.shown.delete(i);
        continue;
      }
      s.update(i === run.at ? run.d : i < run.at ? run.pieces[i].length + run.d : run.d - run.pieces[run.at].length, time);
    }

    // Him
    const place = places[run.at];
    const [fx, fz] = [Math.sin(place.yaw), Math.cos(place.yaw)];
    const fallen = run.over === "gap";
    m.speed = near(m.speed, m.going && !run.over ? run.speed : 0, dt, run.over ? 9 : 5);
    if (fallen) {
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
    kit.him.rotation.y = m.yaw + turnBy * 0.55 - m.slide * 0.75; // he slides on his side, so his legs can be seen
    m.phase += (dt * m.speed) / (2.5 + m.speed * 0.2); // faster means longer strides more than quicker ones
    m.jump = near(m.jump, run.y > 0 && !run.over ? 1 : 0, dt, run.y > 0 ? 16 : 13);
    m.slide = near(m.slide, run.slide > 0 && run.y === 0 && !run.over ? 1 : 0, dt, run.slide > 0 ? 20 : 11);
    m.drop = near(m.drop, fallen ? 1 : 0, dt, 9);
    m.down = near(m.down, run.over && !fallen ? 1 : 0, dt, 10);
    m.bank = near(m.bank, clamp((run.lane * LANE - run.x) * 13, -13, 13) - clamp(turnBy * 14, -14, 14), dt, 12);
    if (m.going) kit.animate.run({ phase: m.phase, time, jump: m.jump, slide: m.slide, drop: m.drop, down: m.down, bank: m.bank });
    else kit.animate({ time: calm ? 0.4 : time });
    kit.spot.visible = !fallen && !run.pieces[run.at].rows.some((r) => r.kind === "gap" && Math.abs(r.d - run.d) < r.long / 2);
    kit.spot.position.set(kit.him.position.x, 0.008, kit.him.position.z);
    kit.spot.scale.setScalar(Math.max(0.6, 1.5 - run.y * 0.4));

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
    // The sun stays where it is; the part of the street with sharp shadows goes along with him
    const { sun, fill, pool, birds, look, tone } = game;
    front.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
    if (!game.sunAt || Math.hypot(game.sunAt.x - v.x - front.x * 13, game.sunAt.z - v.z - front.z * 13) > 6) {
      game.sunAt = { x: v.x + front.x * 16, z: v.z + front.z * 16 };
      sun.target.position.set(game.sunAt.x, 0, game.sunAt.z);
      sun.position.copy(tone.way).normalize().multiplyScalar(48).add(sun.target.position);
      sun.shadow.needsUpdate = true;
    }
    const { his } = game;
    his.target.position.copy(kit.him.position).y += 0.9;
    his.position.copy(tone.way).normalize().multiplyScalar(14).add(his.target.position);
    // Light from the open sky at the end of the street, a little from one side: from straight behind the
    // camera it would make him flat
    fill.position.set(camera.position.x + Math.cos(around) * 3.6, 5.2, camera.position.z - Math.sin(around) * 3.6);
    fill.target.position.set(kit.him.position.x, 1, kit.him.position.z);
    const { rimWay, ground } = game.skin.uniforms;
    rimWay.value.copy(tone.way).normalize().addScaledVector(v.set(Math.sin(around), 0.25, Math.cos(around)), 0.9).normalize();
    v.set(kit.him.position.x, 0, kit.him.position.z);
    ground.value = Math.min(0, m.height);
    kit.him.updateMatrixWorld(true);
    for (const { bone, mesh } of game.steps) {
      bone.getWorldPosition(mesh.position);
      const lift = Math.max(0, mesh.position.y - 0.05);
      mesh.visible = kit.spot.visible && lift < 0.7;
      mesh.position.y = 0.012;
      mesh.scale.setScalar(0.62 + lift * 1.3);
      mesh.material.opacity = 1 / (1 + lift * 5);
    }
    if (!calm || !m.flown) birds.update(dt, time, kit.him.position, front, m.speed);
    m.flown = true;

    // The nearest lamps light the street and the air. The last one fades, so none is switched on suddenly
    const lamps = [];
    for (const s of m.shown.values()) {
      s.lights ??= !s.open && s.lamps.map((l) => [l.clone().applyMatrix4(s.group.matrixWorld), new Vector3(l.x * 0.62, l.y - 0.1, l.z).applyMatrix4(s.group.matrixWorld)]);
      if (!s.lights) {
        s.lights = undefined;
        continue;
      }
      for (const [p, q] of s.lights) lamps.push([p, Math.hypot(p.x - v.x - front.x * 7, p.z - v.z - front.z * 7), q]);
    }
    lamps.sort((a, b) => a[1] - b[1]);
    const fade = (i, n) => clamp(((lamps[n]?.[1] ?? 99) - lamps[i][1]) / 5, 0, 1);
    pool.forEach((l, i) => {
      l.intensity = lamps[i] ? tone.lamp * fade(i, POOL) : 0;
      if (lamps[i]) l.position.copy(lamps[i][2]); // a step towards the street, or its own post would burn
    });
    look.lamps.forEach((l, i) => (lamps[i] ? l.set(lamps[i][0].x, lamps[i][0].y, lamps[i][0].z, fade(i, LAMPS)) : l.set(0, -50, 0, 0)));

    const score = run.score();
    if (score !== m.score && m.going) state.onScore?.({ score: (m.score = score), coins: run.coins });
    if (run.over && (m.since += dt) > 0.75 && !m.told) {
      m.told = true;
      state.onOver?.({ score, why: run.over });
    }
  },

  size: (kit) => kit.extras.run.film.resize(),
  sharp: (wide) => (wide < 768 ? 1.35 : 1.5),
  least: (wide) => (wide < 768 ? 1.1 : 0.8),
  /** Pictures per second: calm while he waits, none once a run is over and everything has come to rest */
  rate: (kit, m) => (!m.going ? 30 : m.since > 3 ? 0 : 60),
  compile: (kit) => kit.extras.run.film.compile(kit.extras.run.scene, kit.camera),
  render(kit, m, time) {
    const { film, scene, look, tone } = kit.extras.run;
    kit.gl.toneMappingExposure = tone.exposure;
    film.render(scene, kit.camera, look, time);
  },

  leave(kit, m) {
    const game = kit.extras.run;
    kit.scene.add(kit.him, kit.spot);
    for (const [mesh, plain] of m.clothes) mesh.material = plain;
    kit.gl.toneMappingExposure = m.exposure;
    kit.camera.fov = 38;
    kit.camera.far = m.far;
    kit.camera.clearViewOffset();
    kit.him.position.set(0, 0, 0);
    m.shown.forEach((s) => s.free());
    game.scene.remove(m.world);
    game.film.rest();
  },
};
