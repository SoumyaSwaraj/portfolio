// Fullscreen pass helper shared by the sky and post pipelines.
import * as THREE from "three";

const tri = new THREE.BufferGeometry();
tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
tri.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export const FULLSCREEN_VERT = `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const NOISE_GLSL = `
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`;

export function fullscreenGeometry() { return tri; }

/** A material drawn over a whole render target. Extra options go straight to ShaderMaterial. */
export function pass(name, fragmentShader, uniforms = {}, options = {}) {
  const material = new THREE.ShaderMaterial({
    name, uniforms, fragmentShader: `precision highp float;\nprecision highp int;\n${fragmentShader}`, vertexShader: FULLSCREEN_VERT,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, ...options,
  });
  const mesh = new THREE.Mesh(tri, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return {
    material, uniforms: material.uniforms,
    render(renderer, target, clear = true, layer = 0) {
      const old = renderer.getRenderTarget(), autoClear = renderer.autoClear;
      renderer.autoClear = clear;
      renderer.setRenderTarget(target, layer);
      renderer.render(mesh, flat);
      renderer.setRenderTarget(old);
      renderer.autoClear = autoClear;
    },
    compile(renderer) { renderer.compile(mesh, flat); },
    dispose() { material.dispose(); },
  };
}

/** Half-float target, or 8-bit where float targets cannot be rendered to. */
export function hdrTarget(renderer, w, h, options = {}) {
  const ext = renderer.extensions;
  const float = ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float");
  return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: float ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...options,
  });
}

/** Raw framebuffer copy between two targets of the same formats. Restores the bound draw framebuffer. */
export function blit(renderer, from, to, w, h, depth = false) {
  const gl = renderer.getContext(), state = renderer.state, props = renderer.properties;
  if (!props.get(from).__webglFramebuffer) renderer.initRenderTarget(from);
  if (!props.get(to).__webglFramebuffer) renderer.initRenderTarget(to);
  const old = renderer.getRenderTarget();
  state.bindFramebuffer(gl.READ_FRAMEBUFFER, props.get(from).__webglFramebuffer);
  state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, props.get(to).__webglFramebuffer);
  state.disable(gl.SCISSOR_TEST);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | (depth ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
  if (old?.scissorTest) state.enable(gl.SCISSOR_TEST);
  state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, old ? props.get(old).__webglFramebuffer : null);
}
