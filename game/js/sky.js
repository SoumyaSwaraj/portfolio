import * as THREE from "three";
import { toonGradient } from "./toon.js";

function cloudTexture(seed) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 1024, 512);

  const lobes = [];
  const count = 11 + (seed % 3);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const arch = Math.sin(t * Math.PI);
    lobes.push({
      x: 120 + t * 780 + Math.sin(seed * 2.1 + i * 1.4) * 28,
      y: 292 - arch * (78 + (seed % 3) * 10) + Math.cos(i * 1.7 + seed) * 16,
      rx: 78 + ((i * 19 + seed * 7) % 54) + arch * 24,
      ry: 36 + ((i * 13 + seed * 3) % 22) + arch * 16,
    });
  }

  lobes.forEach((lobe) => {
    g.fillStyle = "rgba(126, 148, 188, 0.28)";
    g.beginPath();
    g.ellipse(lobe.x + 6, lobe.y + 22, lobe.rx * 1.04, lobe.ry * 0.62, 0, 0, Math.PI * 2);
    g.fill();
  });

  lobes.forEach((lobe, i) => {
    const grd = g.createRadialGradient(lobe.x - 16, lobe.y - 18, 4, lobe.x, lobe.y + 6, Math.max(lobe.rx, lobe.ry) * 1.05);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.38, i % 2 ? "rgba(255, 250, 244, 0.98)" : "rgba(248, 246, 255, 0.97)");
    grd.addColorStop(0.72, "rgba(255, 232, 220, 0.72)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(lobe.x, lobe.y, lobe.rx, lobe.ry, 0, 0, Math.PI * 2);
    g.fill();
  });

  g.globalCompositeOperation = "source-atop";
  const wash = g.createLinearGradient(0, 140, 0, 430);
  wash.addColorStop(0, "rgba(255,255,255,0.08)");
  wash.addColorStop(0.55, "rgba(255, 220, 204, 0.12)");
  wash.addColorStop(1, "rgba(150, 142, 190, 0.38)");
  g.fillStyle = wash;
  g.fillRect(0, 0, 1024, 512);

  g.globalCompositeOperation = "destination-in";
  const fade = g.createLinearGradient(0, 0, 0, 512);
  fade.addColorStop(0, "rgba(0,0,0,0)");
  fade.addColorStop(0.12, "rgba(0,0,0,1)");
  fade.addColorStop(0.82, "rgba(0,0,0,1)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 1024, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2f6ec4) },
      mid: { value: new THREE.Color(0x79b4f4) },
      horizon: { value: new THREE.Color(0xffd2b4) },
      low: { value: new THREE.Color(0xf0a8b8) },
      sunDir: { value: new THREE.Vector3(0.42, 0.38, 0.18).normalize() },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 top;
      uniform vec3 mid;
      uniform vec3 horizon;
      uniform vec3 low;
      uniform vec3 sunDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      void main() {
        vec3 dir = normalize(vPos);
        float h = dir.y;
        vec3 col = mix(low, horizon, smoothstep(-0.22, 0.02, h));
        col = mix(col, mid, smoothstep(0.0, 0.28, h));
        col = mix(col, top, smoothstep(0.24, 0.92, h));
        float sun = pow(max(dot(dir, sunDir), 0.0), 120.0);
        col += vec3(1.0, 0.94, 0.78) * sun * 1.35;
        float glow = pow(max(dot(dir, sunDir), 0.0), 5.0);
        col += vec3(1.0, 0.68, 0.42) * glow * 0.38;
        float band = noise(dir.xz * 2.4 + vec2(dir.y * 2.2, 0.4));
        float haze = smoothstep(0.42, 0.78, band) * smoothstep(-0.02, 0.16, h) * smoothstep(0.48, 0.16, h);
        col = mix(col, vec3(1.0, 0.93, 0.88), haze * 0.22);
        float cirrus = noise(vec2(dir.x * 8.0, dir.y * 18.0));
        col = mix(col, vec3(1.0, 0.98, 0.96), smoothstep(0.62, 0.86, cirrus) * smoothstep(0.18, 0.55, h) * 0.16);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(340, 36, 20), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

// Join successive cross sections with flat, individually painted facets.
// A one-point section closes the end of a solid without degenerate faces.
function paintedPart() {
  const positions = [], colors = [];
  const ink = new THREE.Color();
  function triangle(a, b, c) {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(ink.r, ink.g, ink.b);
  }
  return {
    strip(lower, upper, color) {
      const n = Math.max(lower.length, upper.length);
      for (let i = 0; i < n; i++) {
        const tint = typeof color === "function" ? color(i) : color;
        if (tint == null) continue;
        ink.setHex(tint);
        const a = lower[i % lower.length], b = lower[(i + 1) % lower.length];
        const c = upper[(i + 1) % upper.length], d = upper[i % upper.length];
        if (a !== b) triangle(a, b, d);
        if (c !== d) triangle(b, c, d);
      }
    },
    instances(scene, material, count, name) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.InstancedMesh(geo, material, count);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // These small batches span both sides of town and move beyond their initial bounds.
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    },
  };
}

function makeBalloons(scene, mobile, material) {
  const silk = paintedPart(), trim = paintedPart();
  const cream = 0xfff1cd, gold = 0xffb846, plum = 0x57344d;
  const sides = mobile ? 16 : 24;
  // Two facets per gore: recessed seams, a scalloped gold sash and a tapered skirt.
  const profile = [
    // height, radius, paint up to next ring, scallop depth
    [-1.24, 0.18, plum], [-1.17, 0.20, gold], [-1.12, 0.22, "silk"],
    [-0.96, 0.39, "stripe"], [-0.68, 0.67, "silk"], [-0.42, 0.86, "silk"],
    [-0.20, 0.96, gold, 0.08], [-0.14, 0.98, "stripe", 0.08],
    [0.08, 1, "stripe"], [0.36, 0.96, "stripe"], [0.62, 0.83, "stripe"],
    [0.83, 0.62, "stripe"], [0.97, 0.35, "silk"], [1.02, 0.18, gold], [1.04, 0],
  ];
  let lower;
  profile.forEach(([y, r, , scallop = 0], row) => {
    const upper = r ? Array.from({ length: sides }, (_, i) => {
      const a = i * 2 * Math.PI / sides;
      const radius = i % 2 ? r : r * 0.96;
      return [Math.sin(a) * radius, y - (i % 2) * scallop, Math.cos(a) * radius];
    }) : [[0, y, 0]];
    if (row) {
      const paint = profile[row - 1][2];
      if (paint === "stripe") {
        silk.strip(lower, upper, i => i % 4 < 2 ? 0xffffff : null);
        trim.strip(lower, upper, i => i % 4 < 2 ? null : cream);
      } else if (paint === "silk") silk.strip(lower, upper, 0xffffff);
      else trim.strip(lower, upper, paint);
    } else trim.strip([[0, y, 0]], upper, plum);
    lower = upper;
  });

  function square(y, r, x = 0, z = 0) {
    return [[x - r, y, z + r], [x + r, y, z + r], [x + r, y, z - r], [x - r, y, z - r]];
  }
  // Wicker basket, rolled rim, four suspension lines and a warm burner.
  const base = square(-1.83, 0.13), band = square(-1.78, 0.14);
  const lip = square(-1.61, 0.17), rim = square(-1.55, 0.17);
  trim.strip([[0, -1.83, 0]], base, plum);
  trim.strip(base, band, 0x844335);
  trim.strip(band, lip, 0xc3753b);
  trim.strip(lip, rim, gold);
  trim.strip(rim, [[0, -1.55, 0]], plum);
  for (const [x, , z] of rim) {
    trim.strip(square(-1.55, 0.012, x, z), square(-1.22, 0.012, x * 0.7, z * 0.7), plum);
  }
  const burner = square(-1.43, 0.065);
  trim.strip(square(-1.55, 0.04), burner, plum);
  trim.strip(burner, square(-1.23, 0.035), 0xffab37);

  // Station the balloons off the north/south avenue and the intro's drone path.
  const anchors = [
    [-55, 35, -96, 5, 0xff5362],
    [65, 37, -103, 3.9, 0x20bbbe],
    [49, 29, 107, 4.7, 0xff902e],
    [-86, 38, 68, 4.2, 0xa77af8],
    [106, 32, 23, 3.6, 0xfa658c],
  ];
  const count = mobile ? 3 : anchors.length;
  const fabric = silk.instances(scene, material, count, "Balloon silk");
  const fittings = trim.instances(scene, material, count, "Balloon trim");
  for (let i = 0; i < count; i++) fabric.setColorAt(i, new THREE.Color(anchors[i][4]));

  const pose = new THREE.Object3D();
  return (t) => {
    for (let i = 0; i < count; i++) {
      const [x, y, z, size] = anchors[i];
      const drift = t * 0.085 + i * 2.4;
      pose.position.set(x + 6 * Math.sin(drift), y + 1.6 * Math.sin(drift * 2.3), z + 4 * Math.cos(drift));
      pose.rotation.set(0, i + 0.23 * Math.sin(drift), 0.035 * Math.cos(drift * 3));
      pose.scale.setScalar(size);
      pose.updateMatrix();
      fabric.setMatrixAt(i, pose.matrix);
      fittings.setMatrixAt(i, pose.matrix);
    }
    fabric.instanceMatrix.needsUpdate = fittings.instanceMatrix.needsUpdate = true;
  };
}

function makeFlocks(scene, mobile, material) {
  const body = paintedPart(), wing = paintedPart();
  const navy = 0x273050, blue = 0x455e90, ivory = 0xfff3da;
  // Local +Z is the beak. A pale breast, dark cap and forked tail read from below.
  const ring = (z, y, r) => Array.from({ length: 6 }, (_, i) => {
    const a = i * Math.PI / 3;
    return [r * Math.cos(a), y + r * Math.sin(a), z];
  });
  const tail = ring(-0.38, 0, 0.065), breast = ring(0.02, 0, 0.17);
  const head = ring(0.28, 0.07, 0.125), bill = ring(0.41, 0.07, 0.058);
  body.strip([[0, 0, -0.44]], tail, navy);
  body.strip(tail, breast, i => i < 3 ? blue : ivory);
  body.strip(breast, head, i => i < 3 ? navy : ivory);
  body.strip(head, bill, navy);
  body.strip(bill, [[0, 0.045, 0.59]], 0xffaf47);
  for (const side of [-1, 1]) {
    const fork = [[0.16 * side, 0, -0.47], [0.07 * side, 0.04, -0.47],
      [-0.02 * side, 0, -0.47], [0.07 * side, -0.04, -0.47]];
    if (side < 0) fork.reverse();
    body.strip([[0.26 * side, 0.06, -0.83]], fork, navy);
    body.strip(fork, [[0, 0, -0.2]], blue);
  }

  // Diamond sections give the swept wings thickness even when seen edge-on.
  const feather = (x, front, back, h) => [[x, h, 0], [x, 0, front], [x, -h, 0], [x, 0, back]];
  const root = feather(0.05, 0.18, -0.22, 0.08);
  const elbow = feather(0.58, 0.25, -0.18, 0.065);
  const wrist = feather(0.84, 0.16, -0.23, 0.044);
  wing.strip([[0, 0, 0]], root, navy);
  wing.strip(root, elbow, i => i < 2 ? blue : navy);
  wing.strip(elbow, wrist, i => i < 2 ? ivory : blue);
  wing.strip(wrist, [[1.36, 0, -0.44]], navy);

  // Each V follows its leader around a separate thermal. Stagger the followers
  // along the curve and across its radius so they bank together without a neighbour search.
  const paths = [
    { x: -62, y: 21, z: -57, phase: 3, speed: 0.28 },
    { x: 60, y: 25, z: -45, phase: 4.95, speed: -0.23 },
    { x: -48, y: 19, z: 57, phase: 0.4, speed: 0.32 },
  ];
  const birds = [];
  paths.forEach((path, flock) => {
    const size = mobile ? 3 : 7 - flock;
    for (let i = 0; i < size; i++) {
      const rank = Math.ceil(i / 2);
      birds.push({
        path, lag: rank * 0.18 * Math.sign(path.speed),
        offset: rank * (i % 2 ? 3.3 : -3.3),
        phase: birds.length * 2.37, scale: 0.83 + (i % 3) * 0.09,
      });
    }
  });
  const bodies = body.instances(scene, material, birds.length, "Swallows");
  const wings = wing.instances(scene, material, birds.length * 2, "Swallow wings");
  const pose = new THREE.Object3D();
  return (t) => {
    for (let i = 0; i < birds.length; i++) {
      const { path, lag, offset, phase, scale } = birds[i];
      const a = t * path.speed + path.phase - lag;
      const s = Math.sin(a), c = Math.cos(a);
      const span = offset + Math.sin(0.76 * t + phase) * 0.55;
      const rx = 19 + span, rz = 25 + span;
      const rise = 2 * a + path.phase;
      pose.position.set(path.x + rx * c, path.y + 1.8 * Math.sin(rise) + 0.56 * Math.sin(t + phase), path.z + rz * s);
      const heading = Math.atan2(-rx * s * path.speed, rz * c * path.speed);
      pose.rotation.set(-0.55 * path.speed * Math.cos(rise), heading, path.speed * (0.85 + 0.4 * c), "YXZ");
      pose.scale.setScalar(scale);
      pose.updateMatrix();
      bodies.setMatrixAt(i, pose.matrix);

      const effort = THREE.MathUtils.smoothstep(Math.sin(1.6 * t + phase), -0.6, 0.45);
      const flap = 0.13 + 0.73 * effort * Math.sin(t * 12 + phase);
      pose.rotateZ(flap);
      pose.updateMatrix();
      wings.setMatrixAt(i * 2, pose.matrix);
      // Rotate the symmetric section over instead of using a negative instance scale.
      pose.rotateZ(Math.PI - 2 * flap);
      pose.updateMatrix();
      wings.setMatrixAt(i * 2 + 1, pose.matrix);
    }
    bodies.instanceMatrix.needsUpdate = wings.instanceMatrix.needsUpdate = true;
  };
}

export function buildSky(scene, mobile) {
  const dome = makeSky();
  scene.add(dome);
  const textures = [cloudTexture(1), cloudTexture(2), cloudTexture(4), cloudTexture(7), cloudTexture(9)];
  const clouds = [];
  const layers = mobile
    ? [{ n: 8, r: 96, y: 36, s: 30 }, { n: 6, r: 150, y: 52, s: 46 }]
    : [
      { n: 10, r: 84, y: 32, s: 28 },
      { n: 9, r: 132, y: 46, s: 42 },
      { n: 8, r: 188, y: 62, s: 58 },
    ];
  layers.forEach((layer, li) => {
    for (let i = 0; i < layer.n; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures[(i + li) % textures.length],
        transparent: true,
        depthWrite: false,
        opacity: 0.98 - li * 0.07,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      const a = (i / layer.n) * Math.PI * 2 + li * 0.37;
      sprite.position.set(Math.cos(a) * layer.r, layer.y + (i % 3) * 2.4, Math.sin(a) * layer.r);
      sprite.scale.set(layer.s * (1.7 + (i % 3) * 0.18), layer.s * (0.62 + (i % 2) * 0.08), 1);
      sprite.userData.spin = 0.0034 + li * 0.0015;
      sprite.userData.radius = layer.r;
      sprite.userData.angle = a;
      sprite.userData.baseY = sprite.position.y;
      sprite.userData.opacity = mat.opacity;
      scene.add(sprite);
      clouds.push(sprite);
    }
  });

  const paint = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  const drift = makeBalloons(scene, mobile, paint);
  const soar = makeFlocks(scene, mobile, paint);

  return {
    update(dt, t, camera) {
      if (camera) dome.position.copy(camera.position);
      clouds.forEach((cloud) => {
        cloud.userData.angle += cloud.userData.spin * dt;
        const ox = camera ? camera.position.x * 0.06 : 0;
        const oz = camera ? camera.position.z * 0.06 : 0;
        cloud.position.x = Math.cos(cloud.userData.angle) * cloud.userData.radius + ox;
        cloud.position.z = Math.sin(cloud.userData.angle) * cloud.userData.radius + oz;
        cloud.position.y = cloud.userData.baseY + Math.sin(t * 0.14 + cloud.userData.angle) * 0.55;
        // A sky sprite can fill the lens on the opening descent or in flight.
        const distance = camera ? cloud.position.distanceTo(camera.position) : Infinity;
        const fade = THREE.MathUtils.smoothstep(distance, cloud.scale.x * 0.42, cloud.scale.x * 0.8);
        cloud.visible = fade > 0;
        cloud.material.opacity = cloud.userData.opacity * fade;
      });
      drift(t);
      soar(t);
    },
  };
}
