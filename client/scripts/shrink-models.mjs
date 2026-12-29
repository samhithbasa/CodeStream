// Makes the lighter copies of the portfolio's 3D models that CodeStream downloads.
// usage (needs the portfolio's node_modules): node shrink-models.mjs in.glb out.glb <share of triangles> <texture size>
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
const need = createRequire(path.join(process.cwd(), "package.json"));
const load = (name) => import(pathToFileURL(need.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { dequantize, meshopt, prune, simplify, textureCompress, weld } = await load("@gltf-transform/functions");
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = await load("meshoptimizer");
const sharp = (await load("sharp")).default;

const [, , input, output, ratio, size] = process.argv;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(input);
const px = [Number(size), Number(size)];
await doc.transform(
  dequantize(),
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: Number(ratio), error: 0.0006 }),
  prune({ keepLeaves: true }),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: px, quality: 86, effort: 6 }),
  meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 13, quantizeWeight: 8 })
);
const p = doc.getRoot().listMeshes()[0].listPrimitives()[0];
console.log(path.basename(output), p.getIndices().getCount() / 3, "triangles");
await io.write(output, doc);
