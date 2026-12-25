// A plain outdoor stage for looking at one vehicle: sun, sky reflections, asphalt.
import * as THREE from "three";
import { U } from "../js/engine/env.js";

export function studio(renderer, quality) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.05, 4000);
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene.fog = new THREE.FogExp2(0xffffff, 0.0001);
  const dir = new THREE.Vector3(0.55, 0.52, 0.42).normalize();
  U.uSunDir.value.copy(dir);
  const sun = new THREE.DirectionalLight(0xffedd2, 5.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.012;
  sun.shadow.bias = -0.0004;
  scene.add(sun, sun.target);
  const sky = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { d: { value: dir } },
    vertexShader: "varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec3 v; uniform vec3 d;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec3 r = normalize(v); float y = r.y;
        vec3 c = mix(vec3(0.95, 1.0, 1.08), vec3(0.16, 0.33, 0.72), pow(clamp(y, 0.0, 1.0), 0.45));
        vec2 p = r.xz / (y + 0.18) * 1.7; float f = n(p)*0.5 + n(p*2.1)*0.27 + n(p*4.3)*0.15 + n(p*8.9)*0.08;
        c = mix(c, vec3(1.5, 1.45, 1.4), smoothstep(0.52, 0.78, f) * smoothstep(0.02, 0.2, y));
        float s = max(dot(r, d), 0.0); c += vec3(1.0, 0.85, 0.6) * (pow(s, 6.0) * 0.25 + pow(s, 600.0) * 30.0);
        float a = atan(r.x, r.z); float ridge = 0.045 + 0.05 * n(vec2(a * 5.0, 2.0)) + 0.02 * n(vec2(a * 23.0, 7.0)) + 0.012 * n(vec2(a * 90.0, 3.0));
        if (y < ridge) c = mix(vec3(0.075, 0.10, 0.045), vec3(0.24, 0.3, 0.34), 0.45) * (0.8 + 0.3 * n(vec2(a * 160.0, y * 200.0)));
        if (y < 0.0) c = vec3(0.2, 0.195, 0.18);
        gl_FragColor = vec4(c, 1.0); 
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 24), sky);
  const pm = new THREE.PMREMGenerator(renderer), s2 = new THREE.Scene();
  s2.add(dome);
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  scene.environment = pm.fromScene(s2, 0, 1, 2000).texture;
  renderer.toneMapping = tm;
  scene.add(dome);
  const map = new THREE.TextureLoader().load("../assets/textures/cobble_diff_1k.jpg");
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(300, 300); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, color: 0xd8d8d8, roughness: 0.92 }));
  ground.receiveShadow = true;
  scene.add(ground);
  return {
    scene, camera, sun, ground, dome,
    fit(L) { const r = L * 0.75; sun.position.copy(dir).multiplyScalar(L * 3); Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: L * 6 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.needsUpdate = true; },
  };
}
