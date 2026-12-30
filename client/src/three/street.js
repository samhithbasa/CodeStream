import {
  BackSide, BoxGeometry, BufferAttribute, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, EquirectangularReflectionMapping, Euler, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PMREMGenerator, PlaneGeometry, Quaternion, RepeatWrapping, ShaderChunk, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HALF, KEYS, LANE } from "./run";
import { WET } from "./film";
import kitUrl from "../assets/street/street.glb?url";
import cobbleD from "../assets/street/cobble-diff.webp";
import cobbleN from "../assets/street/cobble-nor.webp";
import cobbleA from "../assets/street/cobble-arm.webp";
import cobbleH from "../assets/street/cobble-disp.webp";
import paverD from "../assets/street/paver-diff.webp";
import paverN from "../assets/street/paver-nor.webp";
import paverA from "../assets/street/paver-arm.webp";
import skyDay from "../assets/street/sky-day.webp";
import skyNight from "../assets/street/sky-night.webp";

// The street he runs through. Houses are put together from the walls, windows, doors and cornices
// of one scanned kit, each drawn many times at once.

// Two savings in the light calculation of three.js, neither of which can be seen. A lamp is left out
// where its light does not reach. And the shadow of the sun comes from two maps: one with the houses,
// which is drawn now and then, and a small one around him (the second light, which gives no light).
{
  const point = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
  const [before, sun] = ShaderChunk.lights_fragment_begin.split("getDirectionalLightInfo( directionalLight, directLight );");
  if (sun && before.includes(point)) {
    const shadow = (i) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowIntensity, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`;
    ShaderChunk.lights_fragment_begin = `${before.replace(point, `if ( directLight.visible ) { ${point} }`)}getDirectionalLightInfo( directionalLight, directLight );
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 0
        directLight.color *= receiveShadow ? ${shadow(1)} : 1.0;
      #endif
      #if !( defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 1 )
      ${sun.replace(point, `${point}
#endif`)}`;
  }
}

const FACE = 4.7; // from the middle of the street to the houses
const DEEP = 8;
const STORY = 3.2;
const TILE = 2.1;
const CURB = 0.14;
const PLASTER = ["#f0e6d2", "#e3cfa8", "#ddd6cb", "#efe9df", "#c9b48e", "#beb5a6", "#dcb98f", "#cf9f78"];
const WINDOWS = ["win_large", "win_double", "win_small", "win_arch", "win_arch2"];
const TALL = [2, 3, 3, 3, 4, 4, 5];
const up = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const at = new Vector3();
const turn = new Quaternion();
const size = new Vector3();

const place = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => new Matrix4().compose(at.set(x, y, z), turn.setFromAxisAngle(up, ry), size.set(sx, sy, sz));

/** The packed file keeps small whole numbers; the shapes here need real ones */
function real(geometry, matrix) {
  const g = geometry.clone();
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name];
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i += 1) for (let k = 0; k < a.itemSize; k += 1) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new BufferAttribute(out, a.itemSize));
  }
  return g.applyMatrix4(matrix);
}

function picture(w, h, draw) {
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  draw(c.getContext("2d"), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const move = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(m4.compose(at.set(x, y, z), turn.setFromEuler(new Euler(rx, ry, rz)), size.set(1, 1, 1)));
const pipe = (r, length) => new CylinderGeometry(r, r, length, 10);

/** Rooms behind the window panes: the line of sight is followed into a box of 3 x 3 x 3.5 metres */
function windowGlass(lit) {
  const m = new MeshStandardMaterial({ color: "#07080b", roughness: 0.06, metalness: 0, emissive: "#ffffff" });
  m.onBeforeCompile = (s) => {
    s.uniforms.lit = lit;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot, vLook; varying float vHouse;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        mat4 whole = modelMatrix * instanceMatrix;
        vSpot = position;
        vLook = position - transpose(mat3(whole)) * (cameraPosition - whole[3].xyz);
        vHouse = fract(sin(dot(floor(whole[3].xyz * 3.0), vec3(12.99, 78.23, 37.72))) * 43758.55);`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot, vLook; varying float vHouse; uniform vec2 lit;")
      .replace("#include <emissivemap_fragment>", `
        vec3 look = normalize(vLook);
        vec3 toWall = (mix(vec3(-3.0, 0.0, -3.6), vec3(0.0, 3.0, 0.4), step(0.0, look)) - vSpot) / look;
        float stop = min(toWall.x, min(toWall.y, toWall.z));
        vec3 hit = vSpot + look * stop;
        float on = step(1.0 - lit.x, vHouse);
        vec3 wall = mix(vec3(0.74, 0.6, 0.43), vec3(0.62, 0.55, 0.5), step(0.5, fract(vHouse * 7.0)));
        vec3 room = stop == toWall.y ? (look.y > 0.0 ? vec3(0.85, 0.76, 0.62) : vec3(0.23, 0.14, 0.08)) : wall;
        vec2 frame = abs(vec2(hit.x + 1.1 + vHouse, hit.y - 1.65)) - vec2(0.36, 0.26);
        if (stop == toWall.z) room *= max(frame.x, frame.y) < 0.0 ? 0.35 : 1.0;
        float lamp = 1.0 / (0.35 + dot(hit - vec3(-1.5, 2.4, -1.9), hit - vec3(-1.5, 2.4, -1.9)));
        room *= 0.18 + 0.9 * lamp;
        float drape = smoothstep(0.32, 0.4, abs(vSpot.x + 1.5) - 0.3 * fract(vHouse * 13.0));
        room = mix(room, vec3(0.66, 0.56, 0.42) * (0.34 + 0.12 * sin(vSpot.x * 62.0)), drape * step(0.4, fract(vHouse * 5.0)));
        totalEmissiveRadiance = room * mix(vec3(0.05, 0.055, 0.07), vec3(1.0, 0.72, 0.42) * lit.y, on);`);
  };
  return m;
}

/** Stones or slabs that are wet in the same places as their reflections */
function wetGround(material, pools) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nvarying vec2 vGround;\n${WET}`)
      .replace("#include <displacementmap_vertex>", `#include <displacementmap_vertex>
        vec4 groundAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          groundAt = instanceMatrix * groundAt;
        #endif
        vGround = (modelMatrix * groundAt).xz;
        ${pools ? "transformed.y = mix(transformed.y, max(transformed.y, -0.012), wet(vGround));" : ""}`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vGround;\n${WET}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\nfloat pool = ${pools ? "wet(vGround)" : "0.0"};\ndiffuseColor.rgb *= mix(${pools ? "0.78" : "0.9"}, 0.42, pool);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor * 0.72, 0.05, pool);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, pool * 0.96));");
  };
  return material;
}

const skyShader = {
  vertexShader: "varying vec3 vWay; void main() { vWay = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }",
  fragmentShader: /* glsl */ `
    varying vec3 vWay;
    uniform sampler2D tSky;
    uniform vec3 haze, zenith;
    uniform float dark, power;
    float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    void main() {
      vec3 w = normalize(vWay);
      vec2 at = vec2(atan(w.z, w.x) * 0.15915494 + 0.5, asin(clamp(w.y, -1.0, 1.0)) * 0.31830989 + 0.5);
      vec3 c = textureLod(tSky, at, 0.0).rgb;
      c = c / (1.004 - min(c, 0.985)) * power;
      vec3 cell = floor(w * 150.0);
      vec3 night = zenith * (0.55 + 0.45 * w.y) + step(0.9972, hash(cell)) * smoothstep(0.15, 0.5, w.y) * (0.4 + hash(cell + 3.0)) * 0.55;
      c = mix(c, night, dark);
      gl_FragColor = vec4(mix(haze, c, smoothstep(0.02, 0.42, w.y)), 1.0);
    }`,
};

let parts = null;
/** Downloads and prepares everything once */
export const getStreet = (gl) => (parts ??= make(gl).catch((error) => {
  parts = null;
  throw error;
}));

async function make(gl) {
  const loader = new TextureLoader();
  const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const load = async (url, color) => {
    const t = await loader.loadAsync(url);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = anisotropy;
    if (color) t.colorSpace = SRGBColorSpace;
    return t;
  };
  const [file, cd, cn, ca, ch, pd, pn, pa] = await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(kitUrl),
    load(cobbleD, true), load(cobbleN), load(cobbleA), load(cobbleH), load(paverD, true), load(paverN), load(paverA),
  ]);

  // ---- What things are made of ----
  const lit = { value: new Vector2(0.3, 1) };
  const solid = (color, roughness, metalness = 0, more = {}) => new MeshStandardMaterial({ color, roughness, metalness, ...more });
  const mat = {
    road: wetGround(solid("#ffffff", 1, 0, { map: cd, normalMap: cn, roughnessMap: ca, aoMap: ca, displacementMap: ch, displacementScale: 0.045, displacementBias: -0.041 }), true),
    walk: wetGround(solid("#ffffff", 1, 0, { map: pd, normalMap: pn, roughnessMap: pa, aoMap: pa }), false),
    curb: solid("#c4bfca", 0.8, 0, { map: pd, normalMap: pn }),
    pit: solid("#4b3b2e", 1, 0, { map: cd, normalMap: cn, side: BackSide }),
    glass: windowGlass(lit),
    iron: solid("#1b1b1f", 0.5, 0.15),
    steel: solid("#a5a4ae", 0.38, 0.9),
    gold: solid("#e0ab4e", 0.24, 1, { emissive: "#c98a22", emissiveIntensity: 0.22 }),
    lamp_glass: solid("#fff2da", 0.2, 0, { emissive: "#ffb861", emissiveIntensity: 1 }),
    bulb: new MeshBasicMaterial({ color: "#ffd9a0" }),
    amber: new MeshBasicMaterial({ color: "#ffab2e" }),
  };
  const kit = {};
  file.scene.updateMatrixWorld(true);
  file.scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name;
    if (!mat[name]) {
      const { map, normalMap, roughnessMap } = o.material;
      for (const t of [map, normalMap, roughnessMap]) if (t) t.anisotropy = anisotropy, (t.wrapS = t.wrapT = RepeatWrapping);
      mat[name] = solid("#ffffff", 1, name === "objects" ? 0.6 : 0, { map, normalMap, roughnessMap, aoMap: roughnessMap });
    }
    let of = o;
    while (of.parent && of.parent !== file.scene) of = of.parent;
    (kit[of.name] ??= []).push({ name, geometry: real(o.geometry, o.matrixWorld) });
  });
  mat.wall = mat.plaster.clone();
  mat.wall.vertexColors = true;
  const hazard = picture(512, 64, (g, w, h) => {
    g.fillStyle = "#17181c";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#e2ac45";
    for (let x = -64; x < w; x += 64) {
      g.beginPath();
      g.moveTo(x, h), g.lineTo(x + 32, h), g.lineTo(x + 96, 0), g.lineTo(x + 64, 0);
      g.fill();
    }
    g.globalAlpha = 0.16;
    g.fillStyle = "#17181c";
    for (let i = 0; i < 500; i += 1) g.fillRect(Math.random() * w, Math.random() * h, Math.random() * 9, 1 + Math.random() * 2);
  });
  mat.hazard = solid("#ffffff", 0.5, 0.1, { map: hazard });

  // ---- Shapes ----
  const flat = (w, l) => {
    const g = new PlaneGeometry(HALF * 2, TILE, w, l).rotateX(-Math.PI / 2);
    const { uv } = g.attributes;
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) * 2);
    return g;
  };
  const slab = new BoxGeometry(FACE - HALF - 0.16, CURB, TILE);
  for (let i = 0; i < slab.attributes.uv.count; i += 1) slab.attributes.uv.setX(i, slab.attributes.uv.getX(i) * 1.2);
  const leg = 1.98;
  const shape = {
    tile: flat(64, 32), tileFar: flat(12, 6),
    slab, curb: new BoxGeometry(0.16, CURB + 0.16, TILE),
    pit: new BoxGeometry(HALF * 2, 2.6, 1),
    coin: mergeGeometries([new CylinderGeometry(0.21, 0.21, 0.035, 22).rotateX(Math.PI / 2), new TorusGeometry(0.21, 0.028, 5, 22), new TorusGeometry(0.11, 0.012, 3, 12).translate(0, 0, 0.018), new TorusGeometry(0.11, 0.012, 3, 12).translate(0, 0, -0.018)].map((g) => g.toNonIndexed())),
    gatePipes: mergeGeometries([
      ...[-1, 1].flatMap((x) => [-0.32, 0.32].map((z) => move(pipe(0.035, 3), x * (HALF + 0.12), 1.5, z))),
      ...[1.22, 2.02, 2.85].flatMap((y) => [-0.32, 0.32].map((z) => move(pipe(0.03, HALF * 2 + 0.7), 0, y, z, 0, 0, Math.PI / 2))),
      ...[-1, 1].flatMap((x) => [0.35, 1.22, 2.02, 2.85].map((y) => move(pipe(0.03, 0.76), x * (HALF + 0.12), y, 0, Math.PI / 2))),
      ...[-1, 1].map((x) => move(pipe(0.022, 2.1), x * (HALF + 0.17), 1.2, 0, 0.32)),
      move(pipe(0.022, 2.4), -1, 2.43, 0.34, 0, 0, 1.22), move(pipe(0.022, 2.4), 1, 2.43, 0.34, 0, 0, -1.22),
    ]),
    gatePlanks: mergeGeometries([-0.23, 0, 0.23].map((z, i) => move(new BoxGeometry(HALF * 2 + 0.55, 0.05, 0.215), 0, 2.07 + i * 0.004, z))),
    gateBoard: new BoxGeometry(HALF * 2 + 0.3, 0.3, 0.05),
    light: new SphereGeometry(0.075, 14, 10),
    edge: new BoxGeometry(HALF * 2, 0.02, 0.16),
    pipe: pipe(0.16, HALF * 2).rotateZ(Math.PI / 2),
    post: new CylinderGeometry(0.03, 0.03, 0.75, 8),
    word: new PlaneGeometry(0.62, 0.3),
    board: new BoxGeometry(2.9, 0.95, 0.09), arrows: new PlaneGeometry(2.7, 0.78),
    boardLeg: mergeGeometries([-1, 1].map((x) => move(pipe(0.045, leg), x * 1.1, leg / 2, -0.1))),
    bulb: new SphereGeometry(0.05, 7, 5),
    chimney: new BoxGeometry(0.7, 1.5, 0.9),
  };
  const string = new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => new Vector3(-FACE + (i / 8) * FACE * 2, 5.5 - Math.sin((i / 8) * Math.PI) * 0.95, 0)));
  shape.string = new TubeGeometry(string, 28, 0.011, 4);
  const bulbs = Array.from({ length: 13 }, (_, i) => string.getPointAt((i + 1) / 14));

  const words = new Map();
  const word = (text) => {
    if (!words.has(text)) words.set(text, solid("#ffffff", 0.85, 0, { transparent: true, polygonOffset: true, polygonOffsetFactor: -2, map: picture(256, 124, (g, w, h) => {
      g.fillStyle = "#f3e7cf";
      g.font = `800 ${text.length > 3 ? 88 : 108}px "JetBrains Mono Variable", Consolas, monospace`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, w / 2, h / 2 + 6);
      g.globalCompositeOperation = "destination-out"; // paint that has seen some weather
      for (let i = 0; i < 260; i += 1) g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 5, 1 + Math.random() * 1.6);
    }) }));
    return words.get(text);
  };
  for (const k of KEYS) gl.initTexture(word(k).map); // or the first crate with a new word would hold up a picture
  const arrows = {};
  for (const way of [-1, 1]) {
    arrows[way] = new MeshBasicMaterial({ transparent: true, color: "#ffffff", map: picture(540, 156, (g, w, h) => {
      g.fillStyle = "#ffb23c";
      for (let col = 0; col < 45; col += 1) for (let row = 0; row < 13; row += 1) {
        const x = way > 0 ? col : 44 - col;
        const k = (x + Math.abs(row - 6)) % 15;
        g.globalAlpha = k < 5 ? 1 : 0.07;
        g.beginPath();
        g.arc((col + 0.5) * 12, (row + 0.5) * 12, 4.3, 0, 7);
        g.fill();
      }
      void w, void h;
    }) });
  }

  // ---- Sky and the light it gives ----
  const sky = new Mesh(new SphereGeometry(1, 48, 32), new ShaderMaterial({ ...skyShader, side: BackSide, depthWrite: false, toneMapped: false, uniforms: { tSky: { value: null }, haze: { value: new Color() }, zenith: { value: new Color("#0b1024") }, dark: { value: 0 }, power: { value: 1 } } }));
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  const pm = new PMREMGenerator(gl);
  const airs = {};
  const air = async (dark) => {
    if (airs[dark]) return airs[dark];
    const t = await loader.loadAsync(dark ? skyNight : skyDay);
    t.colorSpace = SRGBColorSpace;
    t.mapping = EquirectangularReflectionMapping;
    t.wrapS = RepeatWrapping;
    // The picture keeps bright places squeezed into 0..1; they are opened again before they give light
    const globe = new Mesh(new SphereGeometry(10, 48, 32), new ShaderMaterial({ side: BackSide, toneMapped: false, uniforms: { tSky: { value: t }, soft: { value: dark ? 0.7 : 0.55 } }, vertexShader: "varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec3 vWay; uniform sampler2D tSky; uniform float soft; void main() { vec3 w = normalize(vWay); vec3 c = textureLod(tSky, vec2(atan(w.z, w.x) * 0.15915494 + 0.5, asin(clamp(w.y, -1.0, 1.0)) * 0.31830989 + 0.5), 0.0).rgb; c = c / (1.004 - min(c, 0.97)); gl_FragColor = vec4(mix(vec3(dot(c, vec3(0.3, 0.5, 0.2))), c, soft), 1.0); }" }));
    const room = new Group();
    room.add(globe);
    const env = pm.fromScene(room, 0, 0.1, 30).texture;
    globe.geometry.dispose();
    globe.material.dispose();
    return (airs[dark] = { sky: t, env });
  };
  for (const t of [cd, cn, ca, ch, pd, pn, pa]) gl.initTexture(t);
  return { mat, kit, shape, bulbs, word, arrows, sky, air, lit };
}

/**
 * One straight piece with everything on it. Its front is +z, his right is -x. `came` is the turn
 * before it. It is put up a little at a time: call build() until it returns true.
 */
export function buildPiece(parts, piece, came) {
  const group = new Group();
  const made = [];
  const lamps = [];
  const pairs = []; // things with a light copy for the distance
  let walls = null;
  let coins = null;
  const many = (geometry, material, places, { cast = false, receive = true, colors } = {}) => {
    if (!places.length) return null;
    const mesh = new InstancedMesh(geometry, material, places.length);
    places.forEach((p, i) => mesh.setMatrixAt(i, p));
    if (colors) colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    made.push(mesh);
    return mesh;
  };
  /** Up to `reach` metres from him the full shape is drawn, beyond that the light one */
  const both = (fine, plain, material, places, reach, options) => {
    if (places.length) pairs.push({ fine: many(fine, material, places, options), plain: many(plain, material, places, options), places, reach });
  };
  const steps = raise();

  function* raise() {
    const { mat, kit, shape, bulbs, word, arrows } = parts;
    const { length: L, turn: goes } = piece;
    const lightOf = (name, of) => kit[`${name}_far`]?.find((k) => k.name === of)?.geometry;

    // ---- The road, with its holes ----
    const holes = piece.rows.filter((r) => r.kind === "gap");
    const tiles = [];
    let from = piece.number ? HALF : -26;
    for (const [end, next] of [...holes.map((r) => [r.d - r.long / 2, r.d + r.long / 2]), [L - HALF, 0]]) {
      const count = Math.max(1, Math.round((end - from) / TILE));
      const long = (end - from) / count;
      for (let i = 0; i < count; i += 1) tiles.push([from + (i + 0.5) * long, long / TILE]);
      from = next;
    }
    tiles.push([L - TILE / 2, 1], [L + TILE / 2, 1]);
    const tilePlaces = tiles.map(([z, s]) => place(0, 0, z, 0, 1, 1, s));
    both(shape.tile, shape.tileFar, mat.road, tilePlaces, 7.5);
    many(shape.pit, mat.pit, holes.map((r) => place(0, -1.33, r.d, 0, 1, 1, r.long)));
    many(shape.pipe, mat.steel, holes.map((r) => place(0, -1.05, r.d + 0.45)));
    many(shape.edge, mat.hazard, holes.flatMap((r) => [place(0, 0.004, r.d - r.long / 2 - 0.08), place(0, 0.004, r.d + r.long / 2 + 0.08)]));
    const corners = holes.flatMap((r) => [-1, 1].flatMap((x) => [-1, 1].map((z) => [x * (HALF + 0.3), r.d + (z * r.long) / 2])));
    many(shape.post, mat.steel, corners.map(([x, z]) => place(x, CURB + 0.37, z)), { cast: true });

    yield;

    // ---- Sidewalks ----
    const slabs = [];
    const curbs = [];
    for (const side of [-1, 1]) {
      // On the inside of a corner the walk ends where the next street begins, on the outside it goes round
      const start = piece.number ? (side === came ? HALF : -HALF) : -26;
      const end = side === goes ? L - HALF : L + FACE;
      const count = Math.round((end - start) / TILE);
      const long = (end - start) / count;
      for (let i = 0; i < count; i += 1) {
        const z = start + (i + 0.5) * long;
        slabs.push(place(-side * (HALF + 0.16 + (FACE - HALF - 0.16) / 2), CURB / 2, z, 0, 1, 1, long / TILE));
        if (side === goes || z < L + HALF) curbs.push(place(-side * (HALF + 0.08), CURB / 2 - 0.08, z, 0, 1, 1, long / TILE));
      }
    }
    many(shape.slab, mat.walk, slabs);
    many(shape.curb, mat.curb, curbs);

    yield;

    // ---- Houses ----
    const bays = {};
    const bay = (name, matrix, color) => {
      const b = (bays[name] ??= { places: [], colors: [] });
      b.places.push(matrix);
      b.colors.push(color);
    };
    const bodies = [];
    const chimneys = [];
    const row = (side, start, end) => {
      const count = Math.max(1, Math.round((end - start) / 3));
      const wide = (end - start) / count;
      let i = 0;
      let before = 0;
      while (i < count) {
        let n = Math.min(count - i, 3 + Math.floor(Math.random() * 3));
        if (count - i - n === 1) n += 1;
        let floors = TALL[Math.floor(Math.random() * TALL.length)];
        if (floors === before) floors = floors > 3 ? floors - 1 : floors + 1;
        before = floors;
        const color = new Color(PLASTER[Math.floor(Math.random() * PLASTER.length)]);
        const [a, b] = [Math.floor(Math.random() * 5), Math.floor(Math.random() * 5)].map((k) => WINDOWS[k]);
        const door = Math.floor(n / 2);
        const big = Math.random() < 0.5;
        const z0 = start + i * wide;
        for (let k = 0; k < n; k += 1) {
          const z = z0 + k * wide;
          // A module reaches from -3 to 0 on its own x and looks along its +z
          const put = (name, y) => bay(name, place(side * FACE, y, side > 0 ? z + wide : z, -side * (Math.PI / 2), wide / 3), color);
          const middle = Math.min(k, n - 1 - k);
          for (let f = 0; f < floors; f += 1) {
            const y = CURB + f * STORY;
            if (f) put("cornice", y - 0.2);
            if (!f && k === door) put(big ? "door_large" : "door_small", y);
            else put(f ? (middle % 2 ? b : a) : big ? "win_double" : "win_small", y);
            if (!f && k !== door) put("dado", y);
          }
          put("cornice", CURB + floors * STORY - 0.2);
          put("crown", CURB + floors * STORY);
        }
        const high = CURB + floors * STORY + 0.7;
        const body = new BoxGeometry(DEEP, high + 0.5, n * wide - 0.16).translate(side * (FACE + 0.2 + DEEP / 2), (high - 0.5) / 2, z0 + (n * wide) / 2);
        const { position, normal, uv } = body.attributes;
        const tint = [];
        for (let v = 0; v < position.count; v += 1) {
          uv.setXY(v, (Math.abs(normal.getX(v)) > 0.5 ? position.getZ(v) : position.getX(v)) / 3, (Math.abs(normal.getY(v)) > 0.5 ? position.getZ(v) : position.getY(v)) / 3);
          tint.push(color.r * 0.86, color.g * 0.86, color.b * 0.86);
        }
        body.setAttribute("color", new Float32BufferAttribute(tint, 3));
        bodies.push(body);
        chimneys.push(place(side * (FACE + 2.4), high + 0.6, z0 + wide * (0.8 + Math.random())));
        i += n;
      }
    };
    for (const hand of [-1, 1]) yield row(-hand, piece.number ? (hand === came ? FACE : -FACE) : -30, hand === goes ? L - FACE : L + FACE);
    for (const [name, { places, colors }] of Object.entries(bays)) {
      for (const { name: of, geometry } of kit[name]) {
        const light = of === "objects" || of === "trim_02" ? lightOf(name, of) : null;
        if (light) both(geometry, light, mat[of], places, 15, { cast: of === "trim_02" });
        else many(geometry, mat[of], places, { colors: of === "plaster" || of === "trim_01" ? colors : undefined });
      }
      yield;
    }
    if (!piece.number) bodies.push(new BoxGeometry(14, 14, 2).translate(0, 7, -31));
    bodies.forEach((b) => b.attributes.color || b.setAttribute("color", new Float32BufferAttribute(new Array(b.attributes.position.count * 3).fill(0.7), 3)));
    walls = new Mesh(mergeGeometries(bodies), mat.wall);
    walls.castShadow = walls.receiveShadow = true;
    walls.renderOrder = 5; // mostly hidden behind the fronts, so it comes after them
    group.add(walls);
    many(shape.chimney, mat.curb, chimneys, { cast: true });

    yield;

    // ---- Lamps and strings of light bulbs ----
    const posts = [];
    for (let z = piece.number ? 7 : -9, k = 0; z < L - 3.5; z += 7.5, k += 1) {
      if (!piece.number && z < 13 && z > 0) continue; // here he stands and waits, and the camera with him
      const side = (k + piece.number) % 2 ? 1 : -1;
      if (corners.some(([x, c]) => Math.sign(x) === side && Math.abs(c - z) < 0.5)) continue;
      posts.push(place(side * (HALF + 0.52), CURB, z, Math.PI / 2));
      lamps.push(new Vector3(side * (HALF + 0.52), CURB + 3.38, z));
    }
    for (const { name, geometry } of kit.lamp) both(geometry, lightOf("lamp", name), mat[name], posts, 14, { cast: name === "iron" });
    const strings = [];
    for (let z = 16; z < L - 6; z += 17) strings.push(z);
    many(shape.string, mat.iron, strings.map((z) => place(0, 0, z)));
    many(shape.bulb, mat.bulb, strings.flatMap((z) => bulbs.map((b) => place(b.x, b.y - 0.05, z))), { receive: false });

    yield;

    // ---- What is in his way ----
    const [crates, blocks, gates, lights] = [[], [], [], []];
    for (const [x, z] of corners) lights.push(place(x, CURB + 0.8, z));
    for (const r of piece.rows) {
      if (r.kind === "hurdle") {
        for (const x of [-1, 0, 1]) blocks.push(place(x * 1.4, 0, r.d, x * 0.03, 0.9, 0.62, 1));
        for (const x of [-1, 1]) lights.push(place(x * 1.75, 0.76, r.d));
      }
      if (r.kind === "beam") {
        gates.push(r.d);
        for (const x of [-1.9, 1.9]) lights.push(place(x, 1.72, r.d - 0.4));
      }
      if (r.kind === "keys") r.lanes.forEach((l, i) => {
        const x = -l * LANE;
        const off = ((i * 37 + r.d * 13) % 10) / 10 - 0.5;
        crates.push(place(x, 0, r.d, Math.PI + off * 0.12, 1.3, 1.35, 1.35), place(x + off * 0.06, 0.45, r.d + 0.02, Math.PI - off * 0.2, 1.25, 1.35, 1.3), place(x - off * 0.18, 0.9, r.d, off * 0.7, 1.02, 1.1, 1.1));
        const sign = new Mesh(shape.word, word(r.words[i]));
        sign.position.set(x + off * 0.06, 0.66, r.d - 0.262);
        sign.rotation.y = Math.PI - off * 0.2;
        group.add(sign);
      });
    }
    both(kit.crate[0].geometry, lightOf("crate", "crate"), mat.crate, crates, 14, { cast: true });
    many(shape.gatePipes, mat.steel, gates.map((z) => place(0, 0, z)), { cast: true });
    many(shape.gatePlanks, mat.crate, gates.map((z) => place(0, 0, z)), { cast: true });
    many(shape.gateBoard, mat.hazard, gates.map((z) => place(0, 1.36, z - 0.38)), { cast: true });

    // ---- The end of the street: a wall of concrete and a board that shows the way ----
    for (const x of [-1, 0, 1]) blocks.push(place(x * 1.44, 0, L + HALF + 0.4, x * -0.05, 0.92, 0.9, 1));
    both(kit.barrier[0].geometry, lightOf("barrier", "barrier"), mat.barrier, blocks, 14, { cast: true });
    const board = new Group();
    board.position.set(0, 0.42, L + HALF + 0.75);
    board.rotation.y = Math.PI;
    const panel = new Mesh(shape.board, mat.iron);
    panel.position.y = 1.55;
    panel.castShadow = true;
    const leds = new Mesh(shape.arrows, arrows[goes]);
    leds.position.set(0, 1.55, 0.05);
    board.add(panel, leds, new Mesh(shape.boardLeg, mat.steel));
    group.add(board);
    many(shape.light, mat.amber, lights, { receive: false });

    coins = many(shape.coin, mat.gold, piece.coins.map((c) => place(-c.lane * LANE, c.y, c.d)), { cast: true });
  }

  const spin = new Quaternion();
  let sorted = null;
  return {
    group,
    lamps,
    /** One more part of the street; true when nothing is left to do */
    build() {
      const { done } = steps.next();
      group.updateMatrixWorld(true);
      sorted = null;
      return done;
    },
    /** d: how far he is on this piece (may be less than nothing) */
    update(d, time) {
      const step = Math.round(d / 1.5);
      if (step !== sorted) {
        sorted = step;
        for (const { fine, plain, places, reach } of pairs) {
          let [near, rest] = [0, 0];
          for (const p of places) {
            if (Math.abs(p.elements[14] - step * 1.5 + 1) < reach) fine.setMatrixAt(near++, p);
            else plain.setMatrixAt(rest++, p);
          }
          if (fine.count === near && !near) continue; // all of it is far away, as before
          [fine.count, plain.count] = [near, rest];
          fine.visible = near > 0;
          plain.visible = rest > 0;
          fine.instanceMatrix.needsUpdate = plain.instanceMatrix.needsUpdate = true;
        }
      }
      if (!coins || Math.abs(d - piece.length / 2) > piece.length / 2 + 45) return;
      spin.setFromAxisAngle(up, time * 3.2);
      piece.coins.forEach((c, i) => coins.setMatrixAt(i, m4.compose(at.set(-c.lane * LANE, c.y, c.d), spin, size.setScalar(c.taken ? 0.0001 : 1))));
      coins.instanceMatrix.needsUpdate = true;
    },
    free() {
      made.forEach((o) => o.dispose());
      walls?.geometry.dispose();
    },
  };
}
