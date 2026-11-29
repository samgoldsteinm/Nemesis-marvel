// Reads raw animation tracks and the reference skeleton out of Unreal Engine 4 *editor* .uasset files
// (tested on 4.19 packages): AnimSequence → { name, numFrames, length, tracks: { bone: { pos[], rot[], scl[] } } },
// Skeleton → { bones: [{ name, parent, rot, pos, scl }] }. Values are in UE space (cm, Z-up, left-handed).
// Used by tools/finisher-anims.cjs. No engine needed: editor packages keep the uncompressed key arrays.
const fs = require('fs');

class R {
  constructor(buf) { this.b = buf; this.o = 0; }
  i32() { const v = this.b.readInt32LE(this.o); this.o += 4; return v; }
  u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  i64() { const v = Number(this.b.readBigInt64LE(this.o)); this.o += 8; return v; }
  u8() { return this.b[this.o++]; }
  f32() { const v = this.b.readFloatLE(this.o); this.o += 4; return v; }
  skip(n) { this.o += n; }
  fstr() {
    const n = this.i32();
    if (n === 0) return '';
    if (n > 0) { const s = this.b.toString('latin1', this.o, this.o + n - 1); this.o += n; return s; }
    const s = this.b.toString('utf16le', this.o, this.o + (-n - 1) * 2); this.o += -n * 2; return s;
  }
}

function readPackage(file) {
  const r = new R(fs.readFileSync(file));
  if (r.u32() !== 0x9e2a83c1) throw new Error('not a uasset: ' + file);
  const legacy = r.i32();
  if (legacy !== -4) r.i32(); // LegacyUE3Version
  const ue4 = r.i32(); r.i32(); // FileVersionUE4, licensee
  const ncv = r.i32(); r.skip(ncv * 20); // custom versions (guid + version)
  r.i32(); r.fstr(); r.u32(); // TotalHeaderSize, FolderName, PackageFlags
  const nameCount = r.i32(), nameOffset = r.i32();
  if (ue4 >= 516) r.fstr(); // LocalizationId
  if (ue4 >= 459) { r.i32(); r.i32(); } // gatherable text
  const exportCount = r.i32(), exportOffset = r.i32();
  const importCount = r.i32(), importOffset = r.i32();
  // Names (with two hash shorts since VER_UE4_NAME_HASHES_SERIALIZED = 504).
  r.o = nameOffset;
  const names = [];
  for (let i = 0; i < nameCount; i++) { names.push(r.fstr()); if (ue4 >= 504) r.skip(4); }
  const fname = () => { const i = r.i32(), n = r.i32(); const s = names[i]; return n ? `${s}_${n - 1}` : s; };
  r.o = importOffset;
  const imports = [];
  for (let i = 0; i < importCount; i++) { const pkg = fname(), cls = fname(); const outer = r.i32(); imports.push({ cls, name: fname(), outer, pkg }); }
  r.o = exportOffset;
  const exports = [];
  for (let i = 0; i < exportCount; i++) {
    const cls = r.i32(); r.i32(); if (ue4 >= 508) r.i32(); r.i32(); // class, super, template, outer
    const name = fname(); r.u32();
    const size = ue4 >= 511 ? r.i64() : r.i32(), off = ue4 >= 511 ? r.i64() : r.i32();
    r.skip(12 + 16 + 4); if (ue4 >= 365) r.skip(4); if (ue4 >= 485) r.skip(4); if (ue4 >= 507) r.skip(20);
    const clsName = cls < 0 ? imports[-cls - 1].name : cls > 0 ? 'export' : 'Class';
    exports.push({ name, cls: clsName, size, off });
  }
  return { r, ue4, names, fname, imports, exports };
}

/** Tagged properties at the reader's position; returns { props, end }. Only the value types this tool needs are decoded. */
function readProps(pk) {
  const { r, fname, ue4 } = pk;
  const props = {};
  for (;;) {
    const name = fname();
    if (name === 'None') break;
    const type = fname(); const size = r.i32(); r.i32();
    let inner = null;
    if (type === 'StructProperty') { inner = fname(); if (ue4 >= 441) r.skip(16); }
    else if (type === 'BoolProperty') { props[name] = !!r.u8(); }
    else if (type === 'ByteProperty' || type === 'EnumProperty') fname();
    else if (type === 'ArrayProperty' || type === 'SetProperty') inner = fname();
    else if (type === 'MapProperty') { inner = fname(); fname(); }
    if (ue4 >= 503 && r.u8()) r.skip(16);
    const start = r.o;
    if (type === 'IntProperty') props[name] = r.i32();
    else if (type === 'FloatProperty') props[name] = r.f32();
    else if (type === 'NameProperty') props[name] = fname();
    else if (type === 'ArrayProperty' && inner === 'NameProperty') { const n = r.i32(); props[name] = Array.from({ length: n }, () => fname()); }
    else if (type === 'ArrayProperty' && inner === 'StructProperty' && name === 'TrackToSkeletonMapTable') {
      // Inner tag: count, then a struct tag (name, type, size, index, struct name, guid, has-guid), then N ints.
      const n = r.i32(); fname(); fname(); r.i32(); r.i32(); fname(); r.skip(16); if (ue4 >= 503) r.u8();
      const out = [];
      for (let i = 0; i < n; i++) { const t = fname(); if (t === 'None') { i--; continue; } fname(); r.i32(); r.i32(); if (ue4 >= 503) r.u8(); out.push(r.i32()); fname(); }
      props[name] = out;
    }
    r.o = start + size;
  }
  return props;
}

function readAnim(file) {
  const pk = readPackage(file);
  const ex = pk.exports.find((e) => e.cls === 'AnimSequence');
  if (!ex) throw new Error('no AnimSequence in ' + file);
  const { r } = pk;
  r.o = ex.off;
  const props = readProps(pk);
  const trackNames = props.AnimationTrackNames;
  if (!trackNames) throw new Error('no AnimationTrackNames (cooked?) in ' + file);
  // Raw tracks follow the object/curve data: find "count, then BulkSerialize(12)/num/data, (16), (12)" that parses cleanly.
  const n = trackNames.length, end = ex.off + ex.size, b = r.b;
  for (let o = r.o; o < end - 8; o++) {
    if (b.readInt32LE(o) !== n || b.readInt32LE(o + 4) !== 12) continue;
    const tracks = {}; let p = o + 4, ok = true;
    for (let t = 0; t < n && ok; t++) {
      const arr = (es) => {
        if (b.readInt32LE(p) !== es) { ok = false; return []; }
        const c = b.readInt32LE(p + 4); p += 8;
        if (c < 0 || c > 100000 || p + c * es > end) { ok = false; return []; }
        const out = [];
        for (let i = 0; i < c; i++) { const v = []; for (let k = 0; k < es / 4; k++) v.push(b.readFloatLE(p + (i * es) + k * 4)); out.push(v); }
        p += c * es; return out;
      };
      const pos = arr(12), rot = ok ? arr(16) : [], scl = ok ? arr(12) : [];
      if (ok && rot.length && Math.abs(Math.hypot(...rot[0]) - 1) > 0.01) ok = false;
      tracks[trackNames[t]] = { pos, rot, scl };
    }
    if (ok) return { name: ex.name, numFrames: props.NumFrames, length: props.SequenceLength, tracks };
  }
  throw new Error('raw tracks not found in ' + file);
}

/** Reference skeleton from a Skeleton (or SkeletalMesh) package: FReferenceSkeleton after the tagged properties. */
function readSkeleton(file) {
  const pk = readPackage(file);
  const ex = pk.exports.find((e) => e.cls === 'Skeleton') ?? pk.exports.find((e) => e.cls === 'SkeletalMesh');
  const { r } = pk;
  r.o = ex.off;
  readProps(pk);
  // Scan for RawRefBoneInfo: count N, then N × (FName, parent int32, [ExportName FString]); first bone has parent -1.
  const b = r.b, end = ex.off + ex.size;
  for (let o = r.o; o < end - 8; o++) {
    const n = b.readInt32LE(o);
    if (n < 2 || n > 1000) continue;
    try {
      r.o = o + 4;
      const bones = [];
      for (let i = 0; i < n; i++) {
        const ni = r.i32(), nn = r.i32();
        if (ni < 0 || ni >= pk.names.length || nn !== 0) throw 0;
        const parent = r.i32();
        if (parent < -1 || parent >= i || (i === 0) !== (parent === -1)) throw 0;
        r.fstr(); // ExportName (editor data)
        bones.push({ name: pk.names[ni], parent });
      }
      if (r.i32() !== n) throw 0; // RawRefBonePose count
      for (const bo of bones) { bo.rot = [r.f32(), r.f32(), r.f32(), r.f32()]; bo.pos = [r.f32(), r.f32(), r.f32()]; bo.scl = [r.f32(), r.f32(), r.f32()]; }
      if (bones.some((bo) => Math.abs(Math.hypot(...bo.rot) - 1) > 0.01)) throw 0;
      return { bones };
    } catch { /* keep scanning */ }
  }
  throw new Error('reference skeleton not found in ' + file);
}

module.exports = { readAnim, readSkeleton, readPackage, readProps };

if (require.main === module) {
  const f = process.argv[2];
  if (/Skeleton|SK_/.test(f)) console.log(JSON.stringify(readSkeleton(f).bones.map((b) => [b.name, b.parent, b.pos.map((v) => +v.toFixed(2))])));
  else { const a = readAnim(f); console.log(a.name, a.numFrames, a.length, Object.entries(a.tracks).map(([k, t]) => `${k}:${t.pos.length}/${t.rot.length}`).join(' ')); }
}
