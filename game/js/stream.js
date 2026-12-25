// Chooses what each building shows: full detail, its share of the single
// town-wide shell mesh, and whether the furnished room is worth drawing.
import * as THREE from "three";

/** One mesh holding every building's distant shell. Showing or hiding one only rewrites the index. */
export function createShells(material) {
  const parts = [], mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  let index = null, stale = false;
  mesh.name = "town-shells"; mesh.castShadow = mesh.receiveShadow = true;
  return {
    mesh,
    add(geometry, x, y, z) { parts.push({ geometry, x, y, z, list: null, on: true }); return parts.length - 1; },
    /** Join everything added so far into one vertex buffer. */
    build() {
      const count = parts.reduce((n, p) => n + p.geometry.attributes.position.count, 0), out = mesh.geometry;
      for (const [name, a] of Object.entries(parts[0].geometry.attributes)) out.setAttribute(name, new THREE.BufferAttribute(new a.array.constructor(count * a.itemSize), a.itemSize, a.normalized));
      let first = 0, total = 0;
      for (const p of parts) {
        const g = p.geometry;
        for (const [name, a] of Object.entries(g.attributes)) out.attributes[name].array.set(a.array, first * a.itemSize);
        const pos = out.attributes.position.array;
        for (let i = first; i < first + g.attributes.position.count; i++) { pos[i * 3] += p.x; pos[i * 3 + 1] += p.y; pos[i * 3 + 2] += p.z; }
        p.list = Uint32Array.from(g.index.array, i => i + first); p.geometry = null; first += g.attributes.position.count; total += p.list.length;
        g.dispose();
      }
      index = new THREE.BufferAttribute(new Uint32Array(total), 1).setUsage(THREE.DynamicDrawUsage);
      out.setIndex(index); out.computeBoundingSphere(); stale = true;
      this.flush();
    },
    show(id, on) { if (parts[id].on !== on) { parts[id].on = on; stale = true; } },
    flush() {
      if (!stale || !index) return;
      let n = 0;
      for (const p of parts) if (p.on) { index.array.set(p.list, n); n += p.list.length; }
      index.needsUpdate = true; mesh.geometry.setDrawRange(0, n); mesh.visible = n > 0; stale = false;
    },
  };
}

/** items: {x, z, w, d, near, detail: Object3D, room: Object3D|null, shell: id, onRoom(on)}; the door is on +z. */
export function createStreamer(shells, { near = 52 } = {}) {
  const items = [];
  const streamer = {
    near,
    add(item) { items.push(Object.assign(item, { full: false, open: false })); item.detail.visible = false; if (item.room) item.room.visible = false; },
    update(focus, velocity) {
      const h = (focus.y || 0) * 0.8, lx = focus.x + (velocity?.x || 0) * 1.15, lz = focus.z + (velocity?.z || 0) * 1.15;
      for (const item of items) {
        const here = Math.hypot(item.x - focus.x, item.z - focus.z, h), d = Math.min(here, Math.hypot(item.x - lx, item.z - lz, h));
        const reach = streamer.near * (item.near || 1), room = item.d / 2 + 12, full = d < (item.full ? reach * 1.14 : reach), open = !!item.room && here < (item.open ? room + 3 : room);
        if (full !== item.full) { item.full = item.detail.visible = full; shells.show(item.shell, !full); }
        if (open !== item.open) { item.open = item.room.visible = open; item.onRoom?.(open); }
      }
      shells.flush();
    },
    /** A room is only ever seen from inside or through its own front door. */
    look(eye) {
      for (const i of items) if (i.open) i.room.visible = eye.z > i.z + i.d / 2 - 1 || (Math.abs(eye.x - i.x) < i.w / 2 && Math.abs(eye.z - i.z) < i.d / 2);
    },
    ensureAround(x, z) { streamer.update({ x, z }); },
    stats() { let detail = 0, rooms = 0; for (const i of items) { detail += i.full; rooms += i.open; } return { buildings: items.length, detail, shells: items.length - detail, rooms }; },
  };
  return streamer;
}
