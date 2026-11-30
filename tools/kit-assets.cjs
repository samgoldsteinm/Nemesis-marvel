// Convert the Quaternius "Universal Base Characters" and "Modular Character Outfits - Fantasy" packs (CC0)
// into the compact kit models the game loads (public/models/kit/*.glb).
//
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//   node tools/kit-assets.cjs <folder with the packs' glTF exports and textures, flattened>
//
// Every model is on the Universal Animation Library skeleton (same 65 bone names), so the game binds the
// meshes straight onto a fighter's animated bones. Textures are resized and stored as WebP, roughness/ORM
// maps are dropped (the game sets its own), and geometry is meshopt-compressed.
const path = require('path'), fs = require('fs');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTTextureWebP } = require('@gltf-transform/extensions');
const { prune, dedup, reorder, quantize, textureCompress } = require('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder } = require('meshoptimizer');
const sharp = require('sharp');

const SRC = path.resolve(process.argv[2] || '.');
const OUT = path.join(__dirname, '..', 'public', 'models', 'kit');

/** out name → source glTF, base-colour swaps, texture sizes. */
const JOBS = [
  // Bodies: the "light" base colour has pale grey briefs instead of black (they disappear under painted suits).
  { out: 'hero_m', src: 'Superhero_Male_FullBody.gltf', swap: { 'T_Superhero_Male_Dark.png': 'T_Superhero_Male_Ligh.png' }, size: 1024 },
  { out: 'hero_f', src: 'Superhero_Female_FullBody.gltf', swap: { 'T_Superhero_Female_Dark_BaseColor.png': 'T_Superhero_Female_Light_BaseColor.png' }, size: 1024 },
  // Hairstyles (rigged to the head bone).
  ...['Hair_Long', 'Hair_Buns', 'Hair_SimpleParted', 'Hair_Buzzed', 'Hair_BuzzedFemale', 'Hair_Beard'].map((h) => ({ out: h.toLowerCase().replace('hair_', 'hair_'), src: h + '.gltf', size: 512 })),
  // Outfits: every piece is its own mesh inside the set, picked by name at runtime.
  { out: 'ranger_m', src: 'Male_Ranger.gltf', swap: { 'T_Regular_Male_Dark_BaseColor.png': 'T_Regular_Male_Dark_BaseColor.png' }, size: 2048, normal: 1024 },
  { out: 'ranger_f', src: 'Female_Ranger.gltf', size: 2048, normal: 1024 },
  { out: 'peasant_m', src: 'Male_Peasant.gltf', size: 2048, normal: 1024 },
  { out: 'peasant_f', src: 'Female_Peasant.gltf', size: 2048, normal: 1024 },
];

(async () => {
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  fs.mkdirSync(OUT, { recursive: true });
  for (const job of JOBS) {
    const doc = await io.read(path.join(SRC, job.src));
    const root = doc.getRoot();
    // Base-colour swaps and dropping roughness maps.
    for (const mat of root.listMaterials()) {
      const bc = mat.getBaseColorTexture();
      const uri = bc?.getURI();
      if (bc && job.swap && job.swap[uri] && fs.existsSync(path.join(SRC, job.swap[uri]))) bc.setImage(fs.readFileSync(path.join(SRC, job.swap[uri]))).setMimeType('image/png');
      mat.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setRoughnessFactor(0.6).setMetallicFactor(0);
    }
    // Missing normal maps in the source (referenced but not shipped): drop the reference.
    for (const t of root.listTextures()) if (!t.getImage() || t.getImage().byteLength === 0) t.dispose();
    await doc.transform(
      prune(), dedup(),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [job.size, job.size], slots: /baseColor|emissive/ , quality: 82 }),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [job.normal ?? job.size, job.normal ?? job.size], slots: /normal/, quality: 88 }),
      reorder({ encoder: MeshoptEncoder }), quantize(),
    );
    doc.createExtension(require('@gltf-transform/extensions').EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'filter' });
    const file = path.join(OUT, job.out + '.glb');
    await io.write(file, doc);
    console.log(job.out.padEnd(18), (fs.statSync(file).size / 1024).toFixed(0) + ' KB', root.listMeshes().map((m) => m.getName()).join(', '));
  }
  void EXTTextureWebP;
})();
