import { BackSide, BoxGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, PMREMGenerator, PlaneGeometry, Scene } from "three";

/** The portfolio's photo studio: a big warm window, a cool fill and a ceiling strip. It shines in
    the leather, the glasses and the wood. */
export function studioLight(gl) {
  const room = new Scene();
  const flat = (color, power, side = DoubleSide) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side });
  const walls = new Mesh(new BoxGeometry(12, 7, 12), flat("#cfcadb", 0.42, BackSide));
  walls.position.y = 2.2;
  room.add(walls);
  const panel = (w, h, color, power, at) => {
    const m = new Mesh(new PlaneGeometry(w, h), flat(color, power));
    m.position.set(...at);
    m.lookAt(0, 1, 0);
    room.add(m);
  };
  for (const [x, y] of [[-1.05, 1], [1.05, 1], [-1.05, -1], [1.05, -1]]) panel(1.9, 1.8, "#ffe9c8", 9, [-5.2, 2.6 + y, 2.6 + x]);
  panel(3, 3.4, "#c9d6ff", 2.2, [5.4, 2.4, 1.5]);
  panel(5, 0.7, "#fff6e8", 7, [0.5, 5.5, 2.4]);
  const pm = new PMREMGenerator(gl);
  const { texture } = pm.fromScene(room, 0.02);
  pm.dispose();
  return texture;
}
