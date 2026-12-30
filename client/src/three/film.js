import {
  DepthTexture, GLSL3, HalfFloatType, Matrix4, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from "three";

// What happens to a picture of the street after it is drawn: reflections on the wet ground that are
// looked up in the picture itself, light that hangs in the air, bloom, and the tone of the film.

export const LAMPS = 6;

/** Where the ground is wet, 0..1. The stones and the reflections ask the same function. */
export const WET = /* glsl */ `
float wetHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float wetNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wetHash(i), wetHash(i + vec2(1, 0)), f.x), mix(wetHash(i + vec2(0, 1)), wetHash(i + 1.0), f.x), f.y);
}
float wet(vec2 p) {
  float n = wetNoise(p * 0.55 + 40.0) * 0.62 + wetNoise(p * 1.7 + 90.0) * 0.27 + wetNoise(p * 5.1) * 0.11;
  return smoothstep(0.49, 0.57, n);
}`;

const vertexShader = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const pass = (uniforms, fragmentShader, more) => new ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false, ...more });
const u = (value) => ({ value });

export function createFilm(gl) {
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material, target) => {
    quad.material = material;
    gl.setRenderTarget(target);
    gl.render(quad, flat);
  };
  const target = (options) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, ...options });
  const makePicture = (samples) => target({ depthBuffer: true, samples, depthTexture: new DepthTexture(4, 4, UnsignedIntType) });

  let picture = makePicture(4);
  const air = target({ count: 2 });
  const joined = target();
  const glow = Array.from({ length: 5 }, () => target());
  const glowUp = glow.slice(0, -1).map(() => target());

  const fx = pass({
    tColor: u(null), tDepth: u(null), sunMap: u(null), sunMatrix: u(new Matrix4()), toView: u(new Matrix4()), toScreen: u(new Matrix4()), toWorld: u(new Matrix4()), look: u(new Matrix4()),
    eye: u(new Vector3()), sunWay: u(new Vector3(0, 1, 0)), sunColor: u(new Vector3()), lampColor: u(new Vector3()), lamps: u(Array.from({ length: LAMPS }, () => new Vector4())),
    haze: u(0.02), mirror: u(1), beams: u(1), time: u(0),
  }, /* glsl */ `
    precision highp sampler2DShadow;
    layout(location = 0) out vec4 outMirror;
    layout(location = 1) out vec4 outAir;
    in vec2 vUv;
    uniform sampler2D tColor, tDepth;
    uniform sampler2DShadow sunMap;
    uniform mat4 sunMatrix, toView, toScreen, toWorld, look;
    uniform vec3 eye, sunWay, sunColor, lampColor;
    uniform vec4 lamps[${LAMPS}];
    uniform float haze, mirror, beams, time;
    ${WET}
    vec3 viewAt(vec2 at) {
      vec4 p = toView * vec4(vec3(at, texture(tDepth, at).r) * 2.0 - 1.0, 1.0);
      return p.xyz / p.w;
    }
    // Sixteen different starts in every square of 4 x 4, which the next pass evens out exactly
    float start() {
      ivec2 p = ivec2(gl_FragCoord.xy) & 3;
      int x = p.x ^ p.y;
      return (float(((x & 1) << 3) | ((p.y & 1) << 2) | (x & 2) | ((p.y & 2) >> 1)) + 0.5) / 16.0;
    }
    void main() {
      vec3 here = viewAt(vUv);
      vec3 world = (toWorld * vec4(here, 1.0)).xyz;
      float jump = start();
      outMirror = vec4(0.0);

      // ---- Screen space reflections ----
      float road = smoothstep(-0.07, -0.04, world.y) * (1.0 - smoothstep(0.012, 0.03, world.y));
      float walk = 1.0 - smoothstep(0.004, 0.012, abs(world.y - 0.14));
      float ground = max(road, walk * 0.4) * mirror;
      float far = length(here);
      if (ground > 0.01 && far < 60.0) {
        float pool = wet(world.xz) * road;
        vec2 wave = vec2(wetNoise(world.xz * 9.0 + time * 0.6), wetNoise(world.xz * 9.0 + 50.0 - time * 0.5)) - 0.5;
        vec3 up = normalize(vec3(wave.x, 0.0, wave.y) * mix(0.16, 0.012, pool) + vec3(0, 1, 0));
        vec3 n = normalize((look * vec4(up, 0.0)).xyz);
        vec3 to = here / far;
        vec3 ray = reflect(to, n);
        float t = 0.12, before = 0.0;
        for (int i = 0; i < 28; i++) {
          float s = t * (0.9 + 0.2 * jump);
          vec3 p = here + ray * s;
          vec4 c = toScreen * vec4(p, 1.0);
          vec2 at = c.xy / c.w * 0.5 + 0.5;
          if (c.w <= 0.0 || any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) break;
          float behind = viewAt(at).z - p.z;
          if (behind > 0.0 && behind < 0.25 + s * 0.3) {
            float a = before, b = s;
            for (int k = 0; k < 5; k++) {
              float mid = (a + b) * 0.5;
              p = here + ray * mid;
              c = toScreen * vec4(p, 1.0);
              at = c.xy / c.w * 0.5 + 0.5;
              if (viewAt(at).z > p.z) b = mid; else a = mid;
            }
            vec2 edge = smoothstep(vec2(0.0), vec2(0.12, 0.08), at) * smoothstep(vec2(0.0), vec2(0.12, 0.08), 1.0 - at);
            float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(dot(-to, n), 0.0, 1.0), 4.0);
            float much = ground * mix(0.32, 1.0, pool) * clamp(fresnel * 1.5, 0.0, 0.92) * edge.x * edge.y * (1.0 - smoothstep(35.0, 60.0, far));
            outMirror = vec4(min(textureLod(tColor, at, 0.0).rgb, vec3(12.0)) * much, much);
            break;
          }
          before = s;
          t = t * 1.2 + 0.03;
        }
      }

      // ---- Volumetric light ----
      vec3 light = vec3(0.0);
      vec3 way = world - eye;
      float full = length(way);
      way /= full;
      float end = min(full, 46.0);
      if (beams > 0.0) {
        const int STEPS = 16;
        float stride = end / float(STEPS);
        float lit = 0.0;
        for (int i = 0; i < STEPS; i++) {
          vec3 p = eye + way * stride * (float(i) + jump);
          vec3 s = (sunMatrix * vec4(p, 1.0)).xyz;
          float open = any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0))) ? 0.35 : texture(sunMap, vec3(s.xy, s.z - 0.0015));
          lit += open * exp(-max(p.y, 0.0) * 0.09);
        }
        float c = dot(way, sunWay);
        float phase = 0.28 + 0.72 * 0.5 / pow(1.5625 - 1.5 * c * 0.8333, 1.5);
        light += sunColor * lit * stride * phase * haze;
      }
      // Around every lamp: the light it spreads along the whole line of sight, worked out exactly
      for (int i = 0; i < ${LAMPS}; i++) {
        vec3 q = eye - lamps[i].xyz;
        float b = dot(way, q);
        float s = sqrt(max(0.012, dot(q, q) - b * b));
        light += lampColor * lamps[i].w * (atan((full + b) / s) - atan(b / s)) / s * haze;
      }
      outAir = vec4(light, 1.0);
    }`, { glslVersion: GLSL3 });

  const join = pass({ tColor: u(null), tMirror: u(null), tAir: u(null), texel: u(new Vector2()) }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tColor, tMirror, tAir;
    uniform vec2 texel;
    vec4 even(sampler2D t) {
      return (texture2D(t, vUv + texel * vec2(-1, -1)) + texture2D(t, vUv + texel * vec2(1, -1)) + texture2D(t, vUv + texel * vec2(-1, 1)) + texture2D(t, vUv + texel * vec2(1, 1))) * 0.25;
    }
    void main() {
      vec4 m = even(tMirror);
      gl_FragColor = vec4(texture2D(tColor, vUv).rgb * (1.0 - m.a) + m.rgb + even(tAir).rgb, 1.0);
    }`);

  const down = pass({ tColor: u(null), texel: u(new Vector2()), first: u(0) }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tColor;
    uniform vec2 texel;
    uniform float first;
    vec3 at(float x, float y) {
      vec3 c = min(texture2D(tColor, vUv + texel * vec2(x, y)).rgb, vec3(24.0));
      float l = max(c.r, max(c.g, c.b));
      return first > 0.5 ? c * smoothstep(1.0, 2.6, l) / (1.0 + l * 0.12) : c;
    }
    void main() {
      vec3 c = at(0.0, 0.0) * 0.125 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125;
      c += (at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0)) * 0.03125 + (at(0.0, -2.0) + at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, 2.0)) * 0.0625;
      gl_FragColor = vec4(c, 1.0);
    }`);
  const up = pass({ tColor: u(null), tSharp: u(null), texel: u(new Vector2()) }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tColor, tSharp;
    uniform vec2 texel;
    vec3 at(float x, float y) { return texture2D(tColor, vUv + texel * vec2(x, y)).rgb; }
    void main() {
      vec3 c = at(0.0, 0.0) * 0.25 + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 0.125 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.0625;
      gl_FragColor = vec4(texture2D(tSharp, vUv).rgb + c * 0.85, 1.0);
    }`);
  const last = pass({ tColor: u(null), tGlow: u(null), bloom: u(0.3), time: u(0), texel: u(new Vector2()), smoothEdges: u(0) }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tColor, tGlow;
    uniform float bloom, time, smoothEdges;
    uniform vec2 texel;
    float bright(vec3 c) { float l = dot(c, vec3(0.3, 0.59, 0.11)); return l / (1.0 + l); }
    vec3 see(vec2 off) { return texture2D(tColor, vUv + off * texel).rgb; }
    // FXAA: looks along an edge and mixes a little of both sides
    vec3 edges() {
      vec3 m = see(vec2(0.0));
      if (smoothEdges < 0.5) return m;
      float a = bright(see(vec2(-1, -1))), b = bright(see(vec2(1, -1))), c = bright(see(vec2(-1, 1))), d = bright(see(vec2(1, 1))), l = bright(m);
      float low = min(l, min(min(a, b), min(c, d))), high = max(l, max(max(a, b), max(c, d)));
      if (high - low < 0.03) return m;
      vec2 way = vec2((c + d) - (a + b), (a + c) - (b + d));
      way = clamp(way / (min(abs(way.x), abs(way.y)) + max((a + b + c + d) * 0.03, 0.008)), -8.0, 8.0);
      vec3 near = 0.5 * (see(way * -0.1667) + see(way * 0.1667));
      vec3 wide = near * 0.5 + 0.25 * (see(way * -0.5) + see(way * 0.5));
      float w = bright(wide);
      return w < low || w > high ? near : wide;
    }
    void main() {
      vec3 c = edges() + texture2D(tGlow, vUv).rgb * bloom;
      vec2 off = vUv - 0.5;
      c *= 1.0 - dot(off, off) * 0.55;
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.014;
    }`, { toneMapped: true });

  const size = new Vector2();
  const film = {
    level: 2, // 2 everything, 1 edges smoothed the cheap way, 0 no reflections and no beams
    resize() {
      gl.getDrawingBufferSize(size);
      const [w, h] = [Math.max(8, size.x), Math.max(8, size.y)];
      picture.setSize(w, h);
      joined.setSize(w, h);
      air.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
      glow.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
      glowUp.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    },
    lower() {
      if (!film.level) return false;
      film.level -= 1;
      if (film.level === 1) {
        picture.depthTexture.dispose();
        picture.dispose();
        picture = makePicture(0);
        film.resize();
      }
      return true;
    },
    compile(scene, camera) {
      gl.setRenderTarget(picture);
      const done = gl.compileAsync(scene, camera);
      gl.setRenderTarget(null);
      return done;
    },
    /** look: { sun, sunColor, lampColor, lamps, haze, bloom } */
    render(scene, camera, look, time) {
      gl.setRenderTarget(picture);
      gl.render(scene, camera);
      const f = fx.uniforms;
      f.tColor.value = picture.texture;
      f.tDepth.value = picture.depthTexture;
      f.toView.value.copy(camera.projectionMatrixInverse);
      f.toScreen.value.copy(camera.projectionMatrix);
      f.toWorld.value.copy(camera.matrixWorld);
      f.look.value.copy(camera.matrixWorldInverse);
      f.eye.value.setFromMatrixPosition(camera.matrixWorld);
      f.sunMap.value = look.sun.shadow.map?.depthTexture ?? null;
      f.sunMatrix.value.copy(look.sun.shadow.matrix);
      f.sunWay.value.copy(look.sun.position).sub(look.sun.target.position).normalize();
      f.sunColor.value.copy(look.sunColor);
      f.lampColor.value.copy(look.lampColor);
      look.lamps.forEach((l, i) => f.lamps.value[i].copy(l));
      f.haze.value = look.haze;
      f.mirror.value = film.level > 0 ? 1 : 0;
      f.beams.value = film.level > 0 && f.sunMap.value ? 1 : 0;
      f.time.value = time;
      draw(fx, air);

      join.uniforms.tColor.value = picture.texture;
      [join.uniforms.tMirror.value, join.uniforms.tAir.value] = air.textures;
      join.uniforms.texel.value.set(1 / air.width, 1 / air.height);
      draw(join, joined);

      let from = joined;
      glow.forEach((t, i) => {
        down.uniforms.tColor.value = from.texture;
        down.uniforms.texel.value.set(1 / from.width, 1 / from.height);
        down.uniforms.first.value = i ? 0 : 1;
        draw(down, t);
        from = t;
      });
      for (let i = glowUp.length - 1; i >= 0; i -= 1) {
        up.uniforms.tColor.value = from.texture;
        up.uniforms.tSharp.value = glow[i].texture;
        up.uniforms.texel.value.set(1 / from.width, 1 / from.height);
        draw(up, glowUp[i]);
        from = glowUp[i];
      }
      last.uniforms.tColor.value = joined.texture;
      last.uniforms.tGlow.value = from.texture;
      last.uniforms.bloom.value = look.bloom;
      last.uniforms.smoothEdges.value = film.level < 2 ? 1 : 0;
      last.uniforms.texel.value.set(1 / joined.width, 1 / joined.height);
      last.uniforms.time.value = time % 10;
      draw(last, null);
    },
    /** Gives the memory of the graphics card back while the game is not shown */
    rest() {
      gl.setRenderTarget(null);
      picture.depthTexture.dispose();
      [picture, air, joined, ...glow, ...glowUp].forEach((t) => t.dispose());
    },
  };
  return film;
}
