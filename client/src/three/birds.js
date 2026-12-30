import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from "three";

// A flock over the street. Every bird follows three rules (Reynolds' boids): keep a little room,
// fly the way the neighbours fly, stay near them. A slow circle ahead of him pulls the whole flock.

const COUNT = 56;
const SEES = 3.4;
const ROOM = 1.1;

function birdShape() {
  // Seen from above: beak at +z, wings along x; the wings are folded by the vertex shader
  const p = [
    [0, 0, 0.34], [-0.07, 0.02, 0.05], [0.07, 0.02, 0.05], [0, 0.05, 0.05], [0, 0, -0.3], [-0.08, 0, -0.44], [0.08, 0, -0.44], // body and tail
    [-0.32, 0, 0.12], [-0.3, 0, -0.1], [-0.66, 0, -0.1], [0.32, 0, 0.12], [0.3, 0, -0.1], [0.66, 0, -0.1], [-0.05, 0.02, -0.14], [0.05, 0.02, -0.14],
  ];
  const f = [0, 3, 1, 0, 2, 3, 1, 3, 4, 3, 2, 4, 0, 1, 2, 1, 4, 2, 4, 5, 6, 1, 7, 13, 7, 8, 13, 7, 9, 8, 2, 14, 10, 10, 14, 11, 10, 11, 12];
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(p.flat()), 3));
  g.setIndex(f);
  g.computeVertexNormals();
  return g;
}

export function createBirds() {
  const shape = birdShape();
  const beat = new InstancedBufferAttribute(new Float32Array(COUNT), 1);
  shape.setAttribute("beat", beat);
  const clock = { value: 0 };
  const material = new MeshStandardMaterial({ color: "#3a3842", roughness: 0.8, side: DoubleSide });
  material.onBeforeCompile = (s) => {
    s.uniforms.clock = clock;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float beat; uniform float clock;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat wing = abs(position.x); float glide = smoothstep(-0.2, 0.6, sin(clock * 0.7 + beat));\ntransformed.y += wing * sin(clock * 13.0 + beat * 5.0 - wing * 2.0) * 0.85 * glide + wing * 0.12;");
  };
  const mesh = new InstancedMesh(shape, material, COUNT);
  mesh.frustumCulled = false;
  const birds = Array.from({ length: COUNT }, (_, i) => {
    beat.setX(i, Math.random() * 7);
    return { at: new Vector3(), go: new Vector3(), size: 0.75 + Math.random() * 0.4 };
  });
  const [goal, push, m, q, s, x, y, z] = [new Vector3(), new Vector3(), new Matrix4(), new Quaternion(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let fresh = true;
  let half = 0;

  return {
    mesh,
    birds,
    scatter: () => (fresh = true),
    /** him: where he is, ahead: unit vector of the street, speed: his speed */
    update(dt, time, him, ahead, speed) {
      clock.value = time;
      goal.set(him.x + ahead.x * 20 + Math.cos(time * 0.55) * 7, 8.5 + Math.sin(time * 0.37) * 2.5, him.z + ahead.z * 20 + Math.sin(time * 0.55) * 7);
      if (fresh) {
        for (const b of birds) {
          b.at.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 9).add(goal);
          b.go.set(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(8);
        }
        fresh = false;
      }
      const top = speed + 7;
      half = 1 - half; // in every picture one half of the flock looks around, the other half just flies
      birds.forEach((b, i) => {
        if (i % 2 === half) return void b.at.addScaledVector(b.go, dt);
        let [n, cx, cy, cz, vx, vy, vz] = [0, 0, 0, 0, 0, 0, 0];
        push.set(0, 0, 0);
        for (const o of birds) {
          if (o === b) continue;
          const [dx, dy, dz] = [b.at.x - o.at.x, b.at.y - o.at.y, b.at.z - o.at.z];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > SEES * SEES) continue;
          n += 1;
          cx += o.at.x; cy += o.at.y; cz += o.at.z;
          vx += o.go.x; vy += o.go.y; vz += o.go.z;
          if (d2 < ROOM * ROOM) push.x += dx / (d2 + 0.05), push.y += dy / (d2 + 0.05), push.z += dz / (d2 + 0.05);
        }
        const pull = b.at.distanceTo(goal) > 14 ? 2.2 : 0.75;
        x.copy(goal).sub(b.at).multiplyScalar(pull).addScaledVector(push, 7);
        if (n) {
          x.x += (cx / n - b.at.x) * 1.5 + (vx / n - b.go.x) * 1.4;
          x.y += (cy / n - b.at.y) * 1.5 + (vy / n - b.go.y) * 1.4;
          x.z += (cz / n - b.at.z) * 1.5 + (vz / n - b.go.z) * 1.4;
        }
        if (b.at.y < 5) x.y += (5 - b.at.y) * 12;
        b.go.addScaledVector(x.clampLength(0, 26), dt * 2);
        const v = b.go.length() || 1;
        b.go.multiplyScalar(Math.min(top, Math.max(5, v)) / v);
        b.at.addScaledVector(b.go, dt);
        return undefined;
      });
      birds.forEach((b, i) => {
        z.copy(b.go).normalize();
        x.set(z.z, 0, -z.x).normalize();
        y.crossVectors(z, x);
        q.setFromRotationMatrix(m.makeBasis(x, y, z));
        mesh.setMatrixAt(i, m.compose(b.at, q, s.setScalar(b.size)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
