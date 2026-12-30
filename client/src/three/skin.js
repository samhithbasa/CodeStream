import { Color, Vector3 } from "three";

// His model has one picture of colours and nothing that tells skin from denim. For the game, where he
// stands in real light, the shader finds that out from the colours: every cloth gets its own shine,
// the folds in the picture get depth, places that face the ground get darker, and the light behind
// him catches his edges.

export function createSkin() {
  const uniforms = { rimWay: { value: new Vector3(0, 0, 1) }, rimColor: { value: new Color() }, ground: { value: 0 } };
  const dress = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vStand;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvStand = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vStand;
      uniform vec3 rimWay, rimColor;
      uniform float ground;`)
      .replace("#include <map_pars_fragment>", "#include <map_pars_fragment>\nfloat tone(vec2 at) { return dot(texture2D(map, at).rgb, vec3(0.35, 0.5, 0.15)); }")
      .replace("#include <map_fragment>", `#include <map_fragment>
        vec3 dye = diffuseColor.rgb;
        float light = max(dye.r, max(dye.g, dye.b));
        float colourful = (light - min(dye.r, min(dye.g, dye.b))) / max(light, 0.001);
        float skin = smoothstep(0.5, 0.68, colourful) * smoothstep(0.12, 0.3, light) * step(dye.b, dye.g);
        float shirt = (1.0 - skin) * smoothstep(0.2, 0.34, colourful) * smoothstep(0.06, 0.16, light);
        float white = (1.0 - smoothstep(0.12, 0.28, colourful)) * smoothstep(0.35, 0.6, light);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(dye, vec3(0.3, 0.55, 0.15))) * vec3(1.16, 0.96, 0.82), skin * 0.34);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(0.78, 0.94, shirt), 0.5, white), 0.46, skin);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          // The folds and the knitting, read from the light and dark of the picture
          vec2 dx = clamp(dFdx(vMapUv), -0.004, 0.004), dy = clamp(dFdy(vMapUv), -0.004, 0.004);
          float h = tone(vMapUv);
          vec2 slope = vec2(tone(vMapUv + dx) - h, tone(vMapUv + dy) - h) * 0.055 * (1.0 - 0.75 * skin);
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          vec3 r1 = cross(py, normal), r2 = cross(normal, px);
          float det = dot(px, r1) * faceDirection;
          vec3 bent = abs(det) * normal - sign(det) * (slope.x * r1 + slope.y * r2);
          // Triangles seen edge-on have no size to work with; they keep their own direction
          if (dot(bent, normal) > 0.35 * length(bent) && abs(det) > 1e-12) normal = normalize(bent);
        }`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
        {
          vec3 n = inverseTransformDirection(normal, viewMatrix);
          float tall = vStand.y - ground;
          float open = mix(0.34, 1.0, smoothstep(-0.75, 0.55, n.y)) * mix(0.55, 1.0, smoothstep(0.0, 0.95, tall));
          reflectedLight.indirectDiffuse *= open;
          reflectedLight.indirectSpecular *= open;
          vec3 calm = nonPerturbedNormal; // the folds would make the edge sparkle
          float facing = dot(calm, normalize(vViewPosition));
          float edge = pow(1.0 - saturate(facing), 2.6) * smoothstep(-0.05, 0.12, facing);
          float side = smoothstep(-0.25, 0.8, dot(inverseTransformDirection(calm, viewMatrix), rimWay));
          reflectedLight.directDiffuse += rimColor * edge * side * (0.25 + diffuseColor.rgb) * mix(1.0, 1.5, shirt);
        }`);
  };
  return { uniforms, dress };
}
