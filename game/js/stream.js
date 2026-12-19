const ZONE = 36;

function keyOf(x, z) {
  return `${Math.floor(x / ZONE)}:${Math.floor(z / ZONE)}`;
}

function zoneCenter(key) {
  const [ix, iz] = key.split(":").map(Number);
  return { x: (ix + 0.5) * ZONE, z: (iz + 0.5) * ZONE };
}

export function createStreamer(scene, options = {}) {
  const mobile = !!options.mobile;
  const detailIn = mobile ? 44 : 52;
  const detailOut = mobile ? 58 : 66;
  const silIn = mobile ? 124 : 142;
  const silOut = mobile ? 142 : 160;
  const cacheLimit = mobile ? 8 : 12;
  // Furniture only shows through open doors at street level. Leave enough
  // room for the hall's widest corner and approach, independent of shell LOD.
  const interiorNear = mobile ? 18 : 22;
  const zones = new Map();
  let builds = 0;
  let disposals = 0;
  let reused = 0;

  function ensure(key) {
    if (!zones.has(key)) {
      const center = zoneCenter(key);
      zones.set(key, {
        key,
        x: center.x,
        z: center.z,
        state: "unseen",
        built: false,
        lastUsed: 0,
        pending: [],
      });
    }
    return zones.get(key);
  }

  function addPending(x, z, item) {
    const zone = ensure(keyOf(x, z));
    item.x = x;
    item.z = z;
    item.state = "unseen";
    zone.pending.push(item);
    if (item.silhouette) {
      item.silhouette.visible = false;
      scene.add(item.silhouette);
    }
  }

  function buildItem(item) {
    if (item.detail) return;
    if (item.build) item.detail = item.build();
    if (item.detail && !item.detail.parent) scene.add(item.detail);
    builds += 1;
  }

  function disposeItem(item) {
    if (!item.detail) return;
    scene.remove(item.detail);
    item.detail.traverse((obj) => {
      if (obj.geometry?.userData?.owned) obj.geometry.dispose();
      const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
      mats.forEach((mat) => {
        if (mat?.userData?.owned) {
          mat.map?.dispose?.();
          mat.dispose();
        }
      });
    });
    item.detail = null;
    disposals += 1;
  }

  function applyItem(item, dist, now) {
    const wantDetail = item.state === "detail" ? dist < detailOut : dist < detailIn;
    const wantSil = item.state === "hidden" || item.state === "unseen" ? dist < silIn : dist < silOut;
    if (wantDetail) {
      if (item.detail && item.state !== "detail") reused += 1;
      buildItem(item);
      if (item.detail) item.detail.visible = true;
      if (item.detail?.userData?.interior) item.detail.userData.interior.visible = dist < interiorNear;
      if (item.silhouette) item.silhouette.visible = false;
      item.state = "detail";
      item.lastUsed = now;
      return;
    }
    if (item.detail) {
      item.detail.visible = false;
      if (item.detail.userData?.interior) item.detail.userData.interior.visible = false;
    }
    if (wantSil) {
      if (item.silhouette) item.silhouette.visible = true;
      item.state = "silhouette";
      return;
    }
    if (item.silhouette) item.silhouette.visible = false;
    item.state = "hidden";
  }

  function trimCache(focusX, focusZ) {
    const cached = [];
    zones.forEach((zone) => {
      zone.pending.forEach((item) => {
        if (item.detail && item.state !== "detail") cached.push(item);
      });
    });
    if (cached.length <= cacheLimit) return;
    cached.sort((a, b) => Math.hypot(a.x - focusX, a.z - focusZ) - Math.hypot(b.x - focusX, b.z - focusZ));
    cached.slice(cacheLimit).forEach(disposeItem);
  }

  function update(focus, velocity = { x: 0, z: 0 }, now = 0) {
    const lookX = focus.x + velocity.x * 1.15;
    const lookZ = focus.z + velocity.z * 1.15;
    zones.forEach((zone) => {
      let anyDetail = false;
      let anySil = false;
      let anyBuilt = false;
      zone.pending.forEach((item) => {
        const dist = Math.min(
          Math.hypot(item.x - focus.x, item.z - focus.z),
          Math.hypot(item.x - lookX, item.z - lookZ)
        );
        applyItem(item, dist, now);
        if (item.state === "detail") anyDetail = true;
        if (item.state === "silhouette") anySil = true;
        if (item.detail) anyBuilt = true;
      });
      zone.built = anyBuilt;
      zone.state = anyDetail ? "detail" : anySil ? "silhouette" : "hidden";
      if (anyDetail) zone.lastUsed = now;
    });
    trimCache(focus.x, focus.z);
  }

  function ensureAround(x, z) {
    update({ x, z }, { x: 0, z: 0 }, performance.now());
    zones.forEach((zone) => {
      zone.pending.forEach((item) => {
        const dist = Math.hypot(item.x - x, item.z - z);
        if (dist < detailOut) {
          buildItem(item);
          if (item.detail) item.detail.visible = true;
          if (item.detail?.userData?.interior) item.detail.userData.interior.visible = dist < interiorNear;
          if (item.silhouette) item.silhouette.visible = false;
          item.state = "detail";
        }
      });
    });
  }

  function stats() {
    let detail = 0;
    let silhouette = 0;
    let hidden = 0;
    let cached = 0;
    zones.forEach((zone) => {
      if (zone.state === "detail") detail += 1;
      else if (zone.state === "silhouette") silhouette += 1;
      else hidden += 1;
      zone.pending.forEach((item) => {
        if (item.detail && item.state !== "detail") cached += 1;
      });
    });
    return { zones: zones.size, detail, silhouette, hidden, cached, builds, disposals, reused, cacheLimit };
  }

  return { addPending, update, ensureAround, stats, keyOf };
}
