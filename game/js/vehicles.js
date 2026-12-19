import * as THREE from "three";
import { toon, addOutline } from "./toon.js";

function part(group, geo, mat, x, y, z, outline = true) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (outline) addOutline(mesh, 1.035);
  return mesh;
}

function lamp(color, intensity = 0.35) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.28,
    metalness: 0.12,
  });
}

export function buildAnimeCar(color = 0xd64545) {
  return buildAlpineTourer(color);
}

export function buildAlpineTourer(color = 0xf3e6c4) {
  const group = new THREE.Group();
  const cream = toon({ color });
  const creamDeep = toon({ color: 0xe6d3ae });
  const ink = toon({ color: 0x2a2430 });
  const glass = toon({ color: 0x8ec4dc, transparent: true, opacity: 0.42 });
  const chrome = toon({ color: 0xe7eef4 });
  const rubber = toon({ color: 0x1c1c22 });
  const spoke = toon({ color: 0xcbb892 });
  const headMat = lamp(0xfff1c4, 0.25);
  const tailMat = lamp(0xc43b3b, 0.2);
  const brakeMat = lamp(0xff4a3a, 0.12);

  part(group, new THREE.BoxGeometry(1.48, 0.36, 2.85), cream, 0, 0.5, 0.02);
  const nose = part(group, new THREE.SphereGeometry(0.62, 16, 12), cream, 0, 0.54, 1.28, false);
  nose.scale.set(1.12, 0.4, 0.7);
  const tail = part(group, new THREE.SphereGeometry(0.58, 16, 12), creamDeep, 0, 0.56, -1.26, false);
  tail.scale.set(1.16, 0.38, 0.68);
  const hood = part(group, new THREE.SphereGeometry(0.7, 14, 10), cream, 0, 0.7, 0.78, false);
  hood.scale.set(0.95, 0.22, 0.85);

  [[-0.78, 1.08], [0.78, 1.08], [-0.8, -1.05], [0.8, -1.05]].forEach(([x, z]) => {
    const fender = part(group, new THREE.SphereGeometry(0.34, 14, 10), cream, x, 0.48, z, false);
    fender.scale.set(0.7, 0.48, 1.15);
    const arch = part(group, new THREE.TorusGeometry(0.3, 0.035, 8, 14, Math.PI), creamDeep, x * 1.02, 0.34, z, false);
    arch.rotation.y = Math.PI / 2;
  });

  part(group, new THREE.BoxGeometry(1.28, 0.08, 1.35), cream, 0, 1.28, -0.12, false);
  const windshield = part(group, new THREE.BoxGeometry(1.18, 0.46, 0.04), glass, 0, 1.02, 0.52, false);
  windshield.rotation.x = -0.38;
  const rearGlass = part(group, new THREE.BoxGeometry(1.12, 0.38, 0.04), glass, 0, 1.02, -0.78, false);
  rearGlass.rotation.x = 0.34;
  part(group, new THREE.BoxGeometry(0.035, 0.4, 1.12), glass, -0.64, 1.02, -0.12, false);
  part(group, new THREE.BoxGeometry(0.035, 0.4, 1.12), glass, 0.64, 1.02, -0.12, false);
  part(group, new THREE.BoxGeometry(0.04, 0.46, 0.04), chrome, -0.62, 1.02, 0.48, false);
  part(group, new THREE.BoxGeometry(0.04, 0.46, 0.04), chrome, 0.62, 1.02, 0.48, false);
  part(group, new THREE.BoxGeometry(1.22, 0.03, 0.03), chrome, 0, 1.24, 0.5, false);
  part(group, new THREE.BoxGeometry(1.16, 0.03, 0.03), chrome, 0, 1.2, -0.74, false);
  part(group, new THREE.BoxGeometry(1.22, 0.28, 1.2), creamDeep, 0, 0.86, -0.12, false);

  part(group, new THREE.BoxGeometry(1.58, 0.08, 0.12), chrome, 0, 0.34, 1.72, false);
  part(group, new THREE.BoxGeometry(1.54, 0.08, 0.12), chrome, 0, 0.34, -1.68, false);
  part(group, new THREE.BoxGeometry(0.58, 0.18, 0.05), chrome, 0, 0.54, 1.68, false);
  part(group, new THREE.BoxGeometry(1.5, 0.03, 2.4), chrome, 0, 0.68, 0.02, false);
  part(group, new THREE.BoxGeometry(0.14, 0.07, 0.18), ink, -0.86, 0.92, 0.32, false);
  part(group, new THREE.BoxGeometry(0.14, 0.07, 0.18), ink, 0.86, 0.92, 0.32, false);

  const headlights = [];
  const tails = [];
  const brakes = [];
  [[-0.46, 1.62], [0.46, 1.62]].forEach(([x, z]) => {
    const bezel = part(group, new THREE.CylinderGeometry(0.12, 0.12, 0.06, 14), chrome, x, 0.62, z, false);
    bezel.rotation.x = Math.PI / 2;
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), headMat);
    lens.position.set(x, 0.62, z + 0.03);
    group.add(lens);
    headlights.push(lens);
  });
  [[-0.5, -1.6], [0.5, -1.6]].forEach(([x, z]) => {
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.05), tailMat);
    lens.position.set(x, 0.6, z);
    group.add(lens);
    tails.push(lens);
    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.04), brakeMat);
    brake.position.set(x, 0.6, z - 0.02);
    group.add(brake);
    brakes.push(brake);
  });

  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.18, 14);
  rimGeo.rotateZ(Math.PI / 2);
  [[-0.78, 1.08, true], [0.78, 1.08, true], [-0.8, -1.05, false], [0.8, -1.05, false]].forEach(([x, z, front]) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.28, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, rubber);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, chrome);
    spin.add(tire, rim);
    for (let i = 0; i < 5; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.26, 0.024), spoke);
      bar.rotation.x = (i / 5) * Math.PI;
      spin.add(bar);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 10), chrome);
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);
    pivot.add(spin);
    group.add(pivot);
    wheels.push({ pivot, spin, front, x, z });
  });

  const glowL = new THREE.SpotLight(0xfff1c8, 0, 16, 0.46, 0.42, 1.2);
  glowL.position.set(-0.46, 0.62, 1.66);
  glowL.target.position.set(-0.46, 0.15, 7);
  const glowR = glowL.clone();
  glowR.position.x = 0.46;
  glowR.target.position.x = 0.46;
  group.add(glowL, glowL.target, glowR, glowR.target);

  group.userData.alpine = true;
  group.userData.wheels = wheels;
  group.userData.headlights = headlights;
  group.userData.tails = tails;
  group.userData.brakes = brakes;
  group.userData.glows = [glowL, glowR];
  group.userData.headMat = headMat;
  group.userData.tailMat = tailMat;
  group.userData.brakeMat = brakeMat;
  group.userData.wheelSpin = 0;
  return group;
}

export async function loadAlpineCar(loader, mobile = false) {
  const gltf = await loader.loadAsync("assets/models/vehicles/alpine.glb");
  const root = gltf.scene;
  root.name = "alpine";
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = !mobile;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat) => {
      if (!mat) return;
      if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.side = THREE.DoubleSide;
      if (mat.transparent || mat.opacity < 1) {
        mat.transparent = true;
        mat.depthWrite = false;
      }
    });
  });
  const wheels = [
    { pivot: root.getObjectByName("steer_FL"), spin: root.getObjectByName("wheel_FL"), front: true },
    { pivot: root.getObjectByName("steer_FR"), spin: root.getObjectByName("wheel_FR"), front: true },
    { pivot: root.getObjectByName("wheel_RL"), spin: root.getObjectByName("wheel_RL"), front: false },
    { pivot: root.getObjectByName("wheel_RR"), spin: root.getObjectByName("wheel_RR"), front: false },
  ];
  if (wheels.some((wheel) => !wheel.pivot || !wheel.spin)) {
    throw new Error("alpine wheel nodes missing");
  }
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  const group = new THREE.Group();
  group.add(root);
  group.userData.alpine = true;
  group.userData.hero = true;
  group.userData.body = root;
  group.userData.wheels = wheels;
  group.userData.wheelSpin = 0;
  group.userData.wheelRadius = 0.286;
  group.userData.cabinView = false;
  group.userData.size = { x: size.x, y: size.y, z: size.z };
  group.userData.bounds = {
    min: { x: box.min.x, y: box.min.y, z: box.min.z },
    max: { x: box.max.x, y: box.max.y, z: box.max.z },
  };
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 18),
    new THREE.MeshBasicMaterial({
      color: 0x1c2418,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.05, 1.72, 1);
  shadow.position.y = 0.035;
  shadow.renderOrder = 1;
  shadow.name = "car-contact";
  group.add(shadow);
  group.userData.contact = shadow;
  return group;
}

export function dressAlpineCabin(group) {
  if (!group || group.userData.cabinDress) return group;
  const dress = new THREE.Group();
  dress.name = "cabinDress";
  const cream = toon({ color: 0xf0e2c8 });
  const ink = toon({ color: 0x2c2830 });
  const brass = toon({ color: 0xd8c08a });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.44, 0.28), ink);
  dash.position.set(0, 0.82, 0.62);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.018, 0.28), brass);
  lip.position.set(0, 1.042, 0.62);
  dress.add(dash, lip);
  const gauges = [
    gauge(dress, -0.36, 0.962, 0.472, "km/h"),
    gauge(dress, -0.23, 0.962, 0.472, "TURN"),
    gauge(dress, -0.10, 0.962, 0.472, "RPM"),
  ];

  const wheel = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.016, 8, 18), ink);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.016, 0.016), brass);
  const spoke2 = spoke.clone();
  spoke2.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 10), brass);
  hub.rotation.x = Math.PI / 2;
  wheel.add(rim, spoke, spoke2, hub);
  wheel.position.set(-0.23, 0.88, 0.34);
  wheel.rotation.x = -0.42;
  dress.add(wheel);

  [[-0.62, 0.5], [0.62, 0.5]].forEach(([x, z]) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.47, 0.07), cream);
    pillar.position.set(x, 1.266, z);
    pillar.rotation.x = -0.18;
    dress.add(pillar);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.43, 1.02), ink);
    door.position.set(x, 0.816, 0.032);
    dress.add(door);
  });
  const header = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.05, 0.22), cream);
  header.position.set(0, 1.51, 0.45);
  dress.add(header);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.4), toon({ color: 0x6a4330 }));
  seat.position.set(-0.32, 0.52, -0.02);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.08), toon({ color: 0x5a3828 }));
  back.position.set(-0.32, 0.74, -0.22);
  dress.add(seat, back);

  dress.visible = false;
  group.add(dress);
  group.userData.cabinDress = dress;
  group.userData.cabinGauges = gauges;
  group.userData.cabinWheel = wheel;
  return group;
}

export function setAlpineCabinView(mesh, cabin) {
  if (!mesh?.userData?.hero) return;
  const next = !!cabin;
  if (mesh.userData.cabinDress) mesh.userData.cabinDress.visible = next;
  if (mesh.userData.cabinView === next) return;
  mesh.userData.cabinView = next;
  mesh.userData.body.visible = !next;
}

export function updateAlpineCabin(mesh, state) {
  if (!mesh?.userData?.cabinDress || !mesh.userData.cabinView) return;
  const speed = Math.abs(state.speed || 0);
  const gauges = mesh.userData.cabinGauges || [];
  if (gauges[0]) gauges[0].rotation.z = -0.8 + Math.min(speed / 18, 1) * 2.2;
  if (gauges[1]) gauges[1].rotation.z = (state.steer || 0) * 1.4;
  if (gauges[2]) gauges[2].rotation.z = -0.4 + Math.min(speed / 22, 1) * 1.6;
  if (mesh.userData.cabinWheel) mesh.userData.cabinWheel.rotation.z = -(state.steer || 0) * 1.6;
}

export function updateAlpineCar(mesh, state) {
  if (!mesh?.userData?.alpine) return;
  const dt = state.dt || 0;
  const speed = state.speed || 0;
  const steer = state.steer || 0;
  const radius = mesh.userData.wheelRadius || 0.28;
  mesh.userData.wheelSpin += (speed * dt) / radius;
  mesh.userData.wheels.forEach((wheel) => {
    if (wheel.spin) wheel.spin.rotation.x = mesh.userData.wheelSpin;
    if (wheel.front && wheel.pivot) wheel.pivot.rotation.y = steer;
  });
  if (!mesh.userData.headMat) return;
  const driving = !!state.driving;
  const braking = !!state.braking;
  mesh.userData.headMat.emissiveIntensity = driving ? 1.35 : 0.22;
  mesh.userData.tailMat.emissiveIntensity = driving ? 0.7 : 0.18;
  mesh.userData.brakeMat.emissiveIntensity = braking ? 1.6 : 0.1;
  mesh.userData.glows.forEach((light) => {
    light.intensity = driving ? 2.4 : 0;
  });
}

function gauge(dress, x, y, z, label) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const g = canvas.getContext("2d");
  g.translate(96, 96);
  for (const [r, color] of [[96, "#ad865b"], [90, "#26252b"], [80, "#ffedca"]]) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#332d30";
  for (let i = 0; i <= 24; i++) {
    g.save();
    g.rotate((i - 12) * 0.18);
    if (i >= 21) g.fillStyle = "#bc4930";
    g.fillRect(-2, -74, 4, i % 3 ? 9 : 19);
    g.restore();
  }
  g.textAlign = "center";
  g.font = "bold 25px Segoe UI, sans-serif";
  g.fillText(label, 0, 50);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.056, 32), new THREE.MeshBasicMaterial({ map }));
  face.rotation.y = Math.PI;
  face.position.set(x, y, z);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.04, 0.003).translate(0, 0.015, 0), toon({ color: 0xc43b3b }));
  needle.position.set(x, y, z - 0.003);
  dress.add(face, needle);
  return needle;
}

export function dressPlane(group) {
  const cream = toon({ color: 0xf4efe4 });
  const red = toon({ color: 0xd4524a });
  const ink = toon({ color: 0x2a2430 });
  const wood = toon({ color: 0x6a4330 });
  const brass = toon({ color: 0xd8c08a });
  const bounds = group.userData.bounds || { size: { x: 8.2, y: 2.6, z: 9.4 }, max: { z: 4.7 }, min: { z: -4.7 } };
  const noseZ = (group.userData.nose?.z || bounds.max?.z || 4.6) - 0.08;

  const cockpit = new THREE.Group();
  cockpit.name = "plane-cockpit";
  const floor = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 1.35), wood);
  floor.position.set(0, 0.92, 0.15);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 1.2), cream);
  left.position.set(-0.46, 1.12, 0.12);
  const right = left.clone();
  right.position.x = 0.46;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.4), toon({ color: 0x5a3828 }));
  seat.position.set(0, 1.02, -0.18);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.08), toon({ color: 0x4a2e22 }));
  back.position.set(0, 1.26, -0.4);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.41, 0.24), ink);
  dash.position.set(0, 1.112, 0.681);
  cockpit.add(floor, left, right, seat, back, dash);

  const needles = {
    speed: gauge(cockpit, -0.135, 1.234, 0.55, "SPD"),
    alt: gauge(cockpit, 0, 1.234, 0.55, "ALT"),
    compass: gauge(cockpit, 0.135, 1.234, 0.55, "HDG"),
  };
  const horizon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.01, 0.01), toon({ color: 0x7ec8e8 }));
  horizon.position.set(0, 1.13, 0.54);
  cockpit.add(horizon);

  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.24, 8), wood);
  stick.position.set(0, 1.12, 0.18);
  cockpit.add(stick);

  [[-0.38, 0.78], [0.38, 0.78]].forEach(([x, z]) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.421, 0.028), brass);
    pillar.position.set(x, 1.515, z);
    cockpit.add(pillar);
  });
  const bow = new THREE.Mesh(new THREE.BoxGeometry(0.785, 0.025, 0.028), brass);
  bow.position.set(0, 1.725, 0.78);
  cockpit.add(bow);

  const wingL = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.7), red);
  wingL.position.set(-1.55, 1.02, 0.35);
  const wingR = wingL.clone();
  wingR.position.x = 1.55;
  const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 0.72), cream);
  stripeL.position.set(-1.7, 1.03, 0.35);
  const stripeR = stripeL.clone();
  stripeR.position.x = 1.7;
  cockpit.add(wingL, wingR, stripeL, stripeR);
  cockpit.visible = false;
  group.add(cockpit);

  const prop = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.85, 0.07), wood);
  const blade2 = blade.clone();
  blade2.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), brass);
  prop.add(blade, blade2, hub);
  prop.position.set(group.userData.nose?.x || 0, 1.18, noseZ);
  prop.name = "plane-prop";
  group.add(prop);

  group.userData.prop = prop;
  group.userData.cockpit = cockpit;
  group.userData.needles = needles;
  group.userData.horizon = horizon;
  group.userData.stick = stick;
  group.userData.pilot = { x: 0, y: 1.46, z: -0.1 };
  return group;
}

export function setPlaneCabinView(mesh, cabin) {
  if (!mesh) return;
  const next = !!cabin;
  const model = mesh.getObjectByName("plane-model");
  const cockpit = mesh.userData.cockpit;
  if (model) model.visible = !next;
  if (cockpit) cockpit.visible = next;
  if (mesh.userData.prop) mesh.userData.prop.visible = !next;
}

export function updatePlaneInstruments(mesh, state) {
  if (!mesh?.userData?.needles) return;
  const speed = state.speed || 0;
  const alt = state.y || 0;
  const yaw = state.yaw || 0;
  mesh.userData.needles.speed.rotation.z = -0.9 + Math.min(speed / 28, 1) * 2.4;
  mesh.userData.needles.alt.rotation.z = -0.7 + Math.min(alt / 40, 1) * 2.1;
  mesh.userData.needles.compass.rotation.z = -yaw;
  if (mesh.userData.horizon) {
    mesh.userData.horizon.position.y = 1.13 - (state.pitch || 0) * 0.045;
    mesh.userData.horizon.rotation.z = -(state.roll || 0);
  }
  if (mesh.userData.stick) {
    mesh.userData.stick.rotation.x = (state.pitch || 0) * 0.8;
    mesh.userData.stick.rotation.z = -(state.roll || 0) * 0.7;
  }
}
