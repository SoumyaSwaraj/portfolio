import * as THREE from "three";
import { mergeStatic } from "./batch.js";

const spans = { stone: 3.2, slate: 2.4, oak: 2, flagstones: 3, limewash: 2.5 };

export async function loadKeepKit(loader) {
  const maps = {};
  await Promise.all(Object.entries(spans).map(async ([name, span]) => {
    const texture = await loader.loadAsync(`assets/textures/keep-${name}.webp`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = 4;
    texture.userData.span = span;
    maps[name] = texture;
  }));
  return makeKeepKit(maps);
}

// Give each facet its own local horizontal axis so a narrowing hip or spire
// doesn't stretch the top course of slates. V measures distance up the slope.
function roofGeometry(top, bottom, height, sides) {
  const a = Math.PI / sides;
  const geo = new THREE.CylinderGeometry(top, bottom, height, sides, 1, false, a).toNonIndexed();
  const { uv, position } = geo.attributes;
  const rise = Math.hypot(height, (bottom - top) * Math.cos(a));
  for (let i = 0; i < uv.count; i++) {
    const angle = (Math.floor(i / 6) + 1) * 2 * a;
    const x = position.getX(i), z = position.getZ(i);
    const u = i < sides * 6 ? x * Math.cos(angle) - z * Math.sin(angle) : x;
    const v = i < sides * 6 ? (position.getY(i) / height + 0.5) * rise : z;
    uv.setXY(i, u / spans.slate, v / spans.slate);
  }
  return geo;
}

// Local origin is the centre of the Keep. A section is drawn along local X,
// with +Z outwards, so the same masonry closes all four elevations.
function makeKeepKit(maps) {
  const materials = new Map();
  function material(color, map = null) {
    const key = `${color}:${map?.uuid || ""}`;
    if (!materials.has(key)) materials.set(key, new THREE.MeshLambertMaterial({ color, map, flatShading: true }));
    return materials.get(key);
  }
  const stone = material(0xffffff, maps.stone);
  const plaster = material(0xffffff, maps.limewash);
  const paving = material(0xffffff, maps.flagstones);
  const trim = material(0xd9bf92);
  const foot = material(0x948674);
  const shade = material(0x554b46);
  const slate = material(0xffffff, maps.slate);
  const gilt = material(0xe5af56);
  const oak = material(0xffffff, maps.oak);
  const scarlet = material(0x963241);
  const light = new THREE.MeshBasicMaterial({ color: 0xffcd7a });

  function mesh(parent, geometry, mat, x, y, z) {
    const part = new THREE.Mesh(geometry, mat);
    part.position.set(x, y, z);
    part.castShadow = mat !== light;
    part.receiveShadow = true;
    parent.add(part);
    return part;
  }
  function block(parent, mat, x, y, z, w, h, d) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (mat.map) {
      const { uv, normal, position } = geo.attributes;
      for (let i = 0; i < uv.count; i++) {
        const side = Math.abs(normal.getX(i)) > 0.5;
        const horizontal = Math.abs(normal.getY(i)) > 0.5;
        const u = side ? position.getZ(i) + z : position.getX(i) + x;
        const v = horizontal ? position.getZ(i) + z : position.getY(i) + y;
        const alongY = mat === oak && h > w && h > d && !horizontal;
        const span = mat.map.userData.span;
        uv.setXY(i, (alongY ? v : u) / span, (alongY ? u : v) / span);
      }
    }
    return mesh(parent, geo, mat, x, y, z);
  }
  function face(parent, x, z, angle) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = angle;
    parent.add(group);
    return group;
  }
  function arch(parent, radius, spring, height, depth, gallery = false) {
    const shape = new THREE.Shape();
    shape.moveTo(-radius, height);
    shape.lineTo(-radius, spring);
    shape.absarc(0, spring, radius, Math.PI, 0, true);
    shape.lineTo(radius, height);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 12 });
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / spans.stone, uv.getY(i) / spans.stone);
    mesh(parent, geo, stone, 0, 0, -depth / 2);
    const band = radius * 0.17;
    // A gallery's adjacent arches already share a masonry pier.
    if (!gallery) for (const sign of [-1, 1]) {
      block(parent, trim, sign * (radius + band / 2), spring / 2, 0, band, spring, depth + 0.3);
      block(parent, foot, sign * (radius + band / 2), spring, 0, band * 1.55, 0.18, depth + 0.45);
    }
    for (let i = 0; i < 15; i++) {
      const angle = (i + 0.5) * Math.PI / 15;
      const r = radius + band / 2;
      const key = i === 7;
      const brick = block(parent, gallery ? stone : key ? gilt : i % 2 ? foot : trim, Math.cos(angle) * r, spring + Math.sin(angle) * r,
        0, r * Math.PI / 15, key ? band * 1.6 : band, gallery ? 0.51 : depth + (key ? 0.46 : 0.29));
      brick.rotation.z = angle - Math.PI / 2;
    }
  }
  function windowBay(parent, x, y, z, scale = 1) {
    const bay = face(parent, x, z, 0);
    bay.position.y = y;
    bay.scale.setScalar(scale);
    block(bay, shade, 0, 0, 0, 0.98, 1.36, 0.14);
    block(bay, light, 0, 0, 0.079, 0.68, 1.16, 0.04);
    block(bay, oak, 0, 0, 0.118, 0.07, 1.27, 0.06);
    block(bay, oak, 0, 0.24, 0.118, 0.75, 0.085, 0.06);
    for (const sign of [-1, 1]) block(bay, trim, sign * 0.49, 0, 0.09, 0.15, 1.42, 0.22);
    block(bay, trim, 0, -0.76, 0.12, 1.35, 0.16, 0.42);
    block(bay, trim, 0, 0.75, 0.1, 1.24, 0.18, 0.34);
    block(bay, foot, 0, 0.92, 0.07, 1.42, 0.15, 0.44);
  }
  function spire(parent, x, z, base, radius, height, flag) {
    const segments = 8;
    const tower = face(parent, x, z, 0);
    function drum(y, h, bottom, top, mat) {
      const geo = mat === slate ? roofGeometry(top, bottom, h, segments)
        : new THREE.CylinderGeometry(top, bottom, h, segments, 1, false, Math.PI / segments);
      if (mat === stone) {
        const uv = geo.attributes.uv;
        const girth = segments * 2 * bottom * Math.sin(Math.PI / segments);
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * girth / spans.stone, (uv.getY(i) * h + y) / spans.stone);
      }
      mesh(tower, geo, mat, 0, y + h / 2, 0);
    }
    drum(base, height, radius, radius, stone);
    drum(base, 0.68, radius * 1.1, radius, foot);
    const top = base + height;
    drum(top - 3.28, 0.19, radius * 1.06, radius * 1.06, trim);
    drum(top - 0.48, 0.48, radius, radius * 1.13, foot);
    drum(top, 0.28, radius * 1.15, radius * 1.15, trim);
    drum(top + 0.28, 0.22, radius * 1.24, radius * 1.2, shade);
    drum(top + 0.5, radius * 0.45, radius * 1.23, radius * 0.87, slate);
    drum(top + 0.5 + radius * 0.45, radius * 1.68, radius * 0.87, 0.09, slate);
    const crown = top + 0.5 + radius * 2.13;
    drum(crown - 0.14, 0.43, 0.21, 0.05, gilt);
    for (let i = 0; i < 4; i++) {
      const side = face(tower, 0, 0, i * Math.PI / 2);
      windowBay(side, 0, top - 1.89, radius * 0.924, 0.83);
    }
    if (flag) {
      drum(crown, 1.9, 0.055, 0.045, gilt);
      const cloth = new THREE.Shape();
      cloth.moveTo(0, 0); cloth.lineTo(1.95, -0.18); cloth.lineTo(1.52, -0.5);
      cloth.lineTo(1.95, -0.88); cloth.lineTo(0, -0.74); cloth.closePath();
      mesh(tower, new THREE.ExtrudeGeometry(cloth, { depth: 0.045, bevelEnabled: false }), scarlet, 0, crown + 1.8, 0);
    }
  }
  function section(parent, span, height, thickness, radius, spring, outer) {
    const z = thickness / 2;
    const wings = radius ? [-1, 1] : [0];
    for (const sign of wings) {
      const width = radius ? span - radius : span * 2;
      const x = sign * (span + radius) / 2;
      block(parent, stone, x, height / 2, 0, width, height, thickness);
      block(parent, foot, x, 0.43, 0, width, 0.86, thickness + 0.17);
      block(parent, trim, x, 0.94, 0, width, 0.16, thickness + 0.25);
    }
    if (radius) arch(parent, radius, spring, height, thickness);
    block(parent, foot, 0, height - 0.32, 0, span * 2, 0.36, thickness + 0.25);
    block(parent, trim, 0, height - 0.04, 0, span * 2, 0.23, thickness + 0.4);
    if (outer) {
      for (let i = -8; i <= 8; i++) {
        block(parent, stone, i * 1.92, height + 0.56, 0, 1.13, 1.04, thickness);
        block(parent, trim, i * 1.92, height + 1.11, 0, 1.2, 0.1, thickness + 0.08);
      }
      for (const x of [-13, -9, -5, 0, 5, 9, 13]) {
        if (radius && Math.abs(x) < 7) continue;
        block(parent, foot, x, 2.96, z, 0.87, 5.9, 0.68);
        block(parent, trim, x, 5.91, z, 1.06, 0.22, 0.83);
        block(parent, shade, x, 4.35, z + 0.35, 0.14, 1.22, 0.06);
      }
    } else {
      for (const x of [-4.2, 0, 4.2]) {
        for (const y of [1.8, 5.1, 8.1]) {
          if (radius && !x && y < 4) continue;
          windowBay(parent, x, y, z);
          const inside = face(parent, x, -z, Math.PI);
          windowBay(inside, 0, y, 0, 0.88);
        }
      }
      block(parent, foot, 0, 6.5, 0, span * 2, 0.2, thickness + 0.18);
    }
  }

  function buildExterior(group, spec) {
    const span = spec.w / 2;
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2;
      const side = face(group, Math.sin(angle) * span, Math.cos(angle) * span, angle);
      section(side, span + 0.27, spec.h, 0.54, i ? 0 : 1.25, 1.78, false);
    }
    block(group, slate, 0, spec.h + 0.06, 0, 16.9, 0.2, 16.9);
    const roof = roofGeometry(4.6, 12.2, 3.6, 4);
    mesh(group, roof, slate, 0, spec.h + 1.93, 0);
    spire(group, 0, 0, spec.h + 2.9, 3.24, 6.3, true);
    for (const x of [-8.55, 8.55]) for (const z of [-8.55, 8.55]) spire(group, x, z, 0, 1.58, 11.8, false);
  }

  function buildYard(scene, spec, walls) {
    const yard = new THREE.Group();
    yard.position.set(spec.x, 0, spec.z);
    const span = 18, height = 7.1, radius = 2.6, thick = 1.22;
    const wall = (x, z, w, d, h, bottom = 0) => walls.push({
      minX: x - w / 2, maxX: x + w / 2, minZ: spec.z + z - d / 2, maxZ: spec.z + z + d / 2, minY: bottom, maxY: h,
    });
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const side = face(yard, Math.sin(a) * span, Math.cos(a) * span, a);
      section(side, span, height, thick, i ? 0 : radius, 2.95, true);
    }
    wall(0, -span, 36, thick, height);
    wall(0, span, radius * 2, thick, height, 5.24);
    for (const sign of [-1, 1]) {
      wall(sign * span, 0, thick, 36, height);
      wall(sign * (span + radius) / 2, span, span - radius, thick, height);
      for (const z of [-span, span]) {
        spire(yard, sign * span, z, 0, 2.2, 11.45, true);
        wall(sign * span, z, 4.1, 4.1, 11.45);
      }
      spire(yard, sign * 5.25, span, 0, 1.92, 9.3, false);
      wall(sign * 5.25, span, 3.56, 3.56, 9.3);
      // A covered walk on each side of the courtyard, with a clear passage
      // between the columns and the curtain wall.
      const gallery = face(yard, sign * 15.32, 0, sign * Math.PI / 2);
      block(gallery, oak, 0, 3.82, 0, 24.34, 0.28, 4.44);
      block(gallery, slate, 0, 4.34, 0, 24.6, 0.26, 4.66).rotation.x = -0.2;
      block(gallery, oak, 0, 3.63, -1.93, 24.6, 0.28, 0.34);
      for (let n = -3; n <= 3; n++) {
        const x = n * 4;
        block(gallery, stone, x, 1.8, -1.93, 0.52, 3.6, 0.52);
        block(gallery, stone, x, 0.24, -1.93, 0.62, 0.48, 0.62);
        block(gallery, stone, x, 2.32, -1.93, 0.55, 0.14, 0.55);
        wall(sign * 13.39, x, 0.56, 0.56, 3.6);
        if (n !== 3) {
          const bay = face(gallery, x + 2, -1.93, 0);
          bay.position.y = 1.39;
          bay.scale.y = 0.67;
          arch(bay, 1.75, 1.42, 3.5, 0.33, true);
        }
      }
      // Fabric and bronze hardware sit clear of the arch opening.
      for (const x of [sign * 5.25, sign * 18]) {
        const z = x === sign * 18 ? 20.1 : 19.82;
        block(yard, scarlet, x, 4.42, z, 1.15, 3.38, 0.08);
        block(yard, gilt, x, 6.14, z, 1.52, 0.12, 0.16);
        block(yard, gilt, x, 4.8, z + 0.055, 0.54, 0.54, 0.06).rotation.z = Math.PI / 4;
      }
    }
    block(yard, paving, 0, -0.08, 0, 35.4, 0.22, 35.4);
    for (let i = 0; i < 6; i++) {
      for (const x of [-1, 1]) block(yard, trim, x, 0.055, 9.28 + i * 1.92, 1.965, 0.06, 1.89);
    }
    scene.add(mergeStatic(yard));
  }
  return { buildYard, buildExterior, block, stone, plaster, oak, trim, scarlet, gilt, light };
}
