/**
 * Readable books for the Swaraj Keep reading room.
 *
 * Isolated module. The integrator owns movement lock, the interact key, and HUD prompts.
 *
 *   import { createKeepBooks } from "./modules/keep-books.js";
 *   const keepBooks = createKeepBooks({
 *     container: document.body,
 *     scene,
 *     camera,
 *     canvas,
 *     onOpen() { setControlLock(true); },
 *     onClose() { setControlLock(false); },
 *   });
 *   keepBooks.update(dt, snapshot);
 *   keepBooks.tryOpen();
 *   keepBooks.isOpen();
 *   keepBooks.dispose();
 *
 * Click or tap a titled book, or call tryOpen() when the walker is close.
 * Escape and the close button exit the reader. Opening a book calls onOpen
 * so the host can pause movement until onClose.
 *
 * The reader is a physical open book: hardcover, two-page spread on desktop,
 * page-flip turns, cover open and shut.
 */

import * as THREE from "three";

const KEEP = { x: 0, z: -78 };
const KEEP_UPPER = 3.25;
const REACH = 2.35;
const REACH_Y = 2.15;
const STREAM = 42;
const STYLE_MARK = "data-skb-css";
const DRAG_PX = 10;
const FLIP_MS = 820;
const COVER_MS = 640;
const SWIPE_PX = 46;
const COVERS = ["#7a2f32", "#2f4d63", "#3d5a3a", "#6a4a28", "#4a3358", "#6a3330", "#2c3848", "#5a4034"];

const CASE_X = [-5.85, -2.5, 2.25, 5.85];
const HIT_Z = -6.7;
const FEATURED_Z = -6.48;
const SPINE = ["#8a3d32", "#3d5a6a", "#4f7a52", "#c4a05a", "#6a4060", "#a05048", "#3d4a58", "#7a5844"];

export const KEEP_BOOKS = [
  {
    id: "taxi-honked-dawn",
    title: "The Taxi That Honked at Dawn",
    pages: [
      "Every morning the yellow taxi waited by the square and honked once, politely, like a kettle that had learned manners.",
      "One dawn a gull sat on the roof and honked back. The taxi, embarrassed, honked a third time, which is how the town learned a new greeting.",
      "Now if you hear three honks, it is not traffic. It is a bird and a car agreeing that breakfast can wait one more minute.",
      "The driver still leaves the window down, in case the gull wants a lift to the keep. The gull always declines. The view is better from the taxi roof.",
    ],
  },
  {
    id: "gull-picnic-guide",
    title: "A Gull's Guide to Square Picnics",
    pages: [
      "Rule one of a square picnic: share the crumbs, even the ones that look too small to be official crumbs.",
      "Rule two: sit on the good blanket. The statue does not mind company, but it does mind jam on the pedestal.",
      "Rule three: taxis are not tables. A gull who uses a taxi roof as a table will be asked, kindly, to honk elsewhere.",
      "Follow the rules and the square will feed you, slightly sandy and very pleased with itself.",
    ],
  },
  {
    id: "statue-lost-hat",
    title: "How the Statue Lost Its Hat",
    pages: [
      "The statue in the square once wore a very serious hat. It made the pigeons stand up straighter.",
      "Then a sideways breeze arrived, and a gull arrived with it, and the hat left without saying goodbye.",
      "The taxi found the hat near the fountain, slightly damp and very proud of its adventure.",
      "They put it back. The statue looked serious again, though everyone agreed it smelled faintly of gull.",
    ],
  },
  {
    id: "keep-stairs-tea",
    title: "Keep Stairs and Other Small Adventures",
    pages: [
      "The keep stairs are twelve steps tall and one biscuit wide, if you carry the biscuit carefully.",
      "Halfway up, the landing offers tea. Tea tastes braver when you have just climbed something that squeaks.",
      "A gull once asked for the sugar bowl. The keep said yes, then hid the spoons, because gulls stir with enthusiasm.",
      "If you reach the reading room, sit down. The shelves have been waiting, and they like a quiet visitor.",
    ],
  },
  {
    id: "flying-biscuits",
    title: "Flying Lessons for Nervous Biscuits",
    pages: [
      "Lesson one: biscuits need seatbelts. A biscuit in open air becomes a snack with opinions.",
      "Lesson two: waving is friendly. Waving is not steering. The plane prefers the stick to applause.",
      "A gull flew alongside and offered advice, most of it about chips. The pilot nodded politely and kept both hands busy.",
      "They landed with crumbs on the seats and dignity optional. The biscuits, somehow, were still biscuits.",
    ],
  },
  {
    id: "island-sideways-weather",
    title: "Island Weather, Mostly Sideways",
    pages: [
      "Island weather arrives from the side, as if the sky had forgotten which way down was.",
      "Hats travel faster than boats. If your hat leaves, wave. It may send a postcard from the next island.",
      "The taxi used its wipers as fans and declared the day breezy, which is island for hold onto your lunch.",
      "By evening the wind sat down, the keep lights came on, and the forecast said warm, silly, and fine.",
    ],
  },
  {
    id: "bird-taxi-complaint",
    title: "The Bird Who Filed a Taxi Complaint",
    pages: [
      "A gull wrote a formal complaint on a napkin and pecked it twice so it would look official.",
      "The charge was honking during a nap. The taxi said the honk was a greeting. The gull said naps outrank greetings.",
      "They took the napkin to the keep. The clerk stamped it twice, then offered tea, which improved the mood of everyone except the napkin.",
      "The case was settled with one shared biscuit. The gull still files a complaint sometimes, just to visit the stamp.",
    ],
  },
  {
    id: "upper-landing-tea",
    title: "Tea on the Upper Landing",
    pages: [
      "The upper landing keeps the good cups, the ones with tiny gold rims and no chips worth mentioning.",
      "Mind the twelfth step. It squeaks on purpose, so the teapot knows company is coming.",
      "Gulls may visit. They take milk. They do not take sugar, unless nobody is looking, which is always.",
      "Drink slowly. The reading room is through the door, and the books like you to arrive with warm hands.",
    ],
  },
  {
    id: "keep-door-bow",
    title: "Why the Keep Door Prefers a Bow",
    pages: [
      "The keep door is old, polite, and fond of a small bow. A nod will do if your arms are full of books.",
      "The taxi once bowed with its bumper. The door creaked, which in door language means thank you.",
      "A gull bowed by accident, mid-sneeze. The door opened anyway. Kindness counts, even when it is accidental.",
      "Now visitors bow, the door swings, and the reading room pretends it did not hear everyone giggling.",
    ],
  },
  {
    id: "night-lights-town",
    title: "Night Lights Over Swaraj Town",
    pages: [
      "At night the keep windows blink like sleepy eyes, one gold square at a time.",
      "The statue keeps the night shift in the square. It does not snore. Statues are professional that way.",
      "A late plane hummed over the airfield. An early bird hummed back, badly, and called it music.",
      "Morning arrived still a little silly. The taxi honked once, and the town remembered how to be a town.",
    ],
  },
  {
    id: "plane-packed-lunch",
    title: "The Plane That Packed a Lunch",
    pages: [
      "The plane packed two sandwiches, one map, and a napkin that insisted on being folded like a swan.",
      "Over the water a gull inspected the crusts and stamped the napkin with one polite footprint.",
      "They ate above the little islands, where the trees look like broccoli and the boats look like toys.",
      "When they landed, every crumb was counted. All present. The swan napkin asked to fly again tomorrow.",
    ],
  },
  {
    id: "airborne-picnic",
    title: "Picnic Rules for Slightly Airborne Guests",
    pages: [
      "Picnic rule one: hold the blanket. A blanket that leaves becomes a very confident kite.",
      "A breeze tried to join the meal and took a hat as a souvenir. The hat was returned, slightly proud.",
      "Guests may hover. Guests may not snatch. Gulls who snatch are invited to read rule one again.",
      "They finished on the grass, windswept and happy. The keep watched from the hill and saved them a shelf.",
    ],
  },
];

function assetUrl(file) {
  return new URL(`../../assets/modules/keep-books/${file}`, import.meta.url).href;
}

function cssUrl() {
  return new URL("../../css/modules/keep-books.css", import.meta.url).href;
}

function ensureStylesheet() {
  if (typeof document === "undefined") return;
  if (document.querySelector(`link[${STYLE_MARK}], link[href*="modules/keep-books.css"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = cssUrl();
  link.setAttribute(STYLE_MARK, "1");
  document.head.appendChild(link);
}

function bookById(id) {
  return KEEP_BOOKS.find((book) => book.id === id) || null;
}

function pageArt(book, index) {
  return assetUrl(`${book.id}-p${index + 1}.svg`);
}

function spineTexture(title, color) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 192;
  const g = canvas.getContext("2d");
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 192);
  g.fillStyle = "rgba(255,236,210,0.95)";
  g.fillRect(6, 12, 52, 8);
  g.fillStyle = "#e2c27a";
  g.fillRect(8, 168, 48, 6);
  g.save();
  g.translate(32, 96);
  g.rotate(-Math.PI / 2);
  g.fillStyle = "#fff6ea";
  g.font = "bold 13px Palatino Linotype, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const label = title.length > 22 ? `${title.slice(0, 20)}…` : title;
  g.fillText(label, 0, 0, 150);
  g.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function storyAt(index) {
  return KEEP_BOOKS[index % KEEP_BOOKS.length];
}

function placements() {
  const list = [];
  CASE_X.forEach((caseX, caseIndex) => {
    for (let shelf = 0; shelf < 5; shelf++) {
      const shelfY = KEEP_UPPER + 0.16 + shelf * 0.43;
      for (let i = 0; i < 13; i++) {
        const story = storyAt(caseIndex * 65 + shelf * 13 + i);
        const h = 0.24 + ((i * 7 + shelf * 3) % 5) * 0.025;
        list.push({
          storyId: story.id,
          title: story.title,
          x: KEEP.x + caseX + (i - 6) * 0.17,
          y: shelfY + 0.04 + h / 2,
          z: KEEP.z + HIT_Z,
          yaw: 0,
          floor: "upper",
          featured: false,
          thick: 0.15,
          height: h,
          depth: 0.22,
        });
      }
    }
  });
  KEEP_BOOKS.forEach((story, i) => {
    const caseIndex = i % CASE_X.length;
    const slot = Math.floor(i / CASE_X.length);
    const shelf = 1 + (slot % 3);
    const xLocal = CASE_X[caseIndex] + (slot - 1) * 0.46;
    const y = KEEP_UPPER + 0.16 + shelf * 0.43 + 0.2;
    list.push({
      storyId: story.id,
      title: story.title,
      x: KEEP.x + xLocal,
      y,
      z: KEEP.z + FEATURED_Z,
      yaw: 0,
      floor: "upper",
      featured: true,
      thick: 0.13,
      height: 0.34,
      depth: 0.22,
    });
  });
  const lower = [
    { storyId: "taxi-honked-dawn", x: 5.18, y: 1.22, z: -82.82 },
    { storyId: "statue-lost-hat", x: 5.42, y: 1.62, z: -82.82 },
    { storyId: "night-lights-town", x: 5.66, y: 1.18, z: -82.82 },
    { storyId: "keep-door-bow", x: 5.3, y: 2.02, z: -82.82 },
    { storyId: "gull-picnic-guide", x: 5.54, y: 1.58, z: -82.82 },
    { storyId: "plane-packed-lunch", x: 5.22, y: 1.98, z: -82.82 },
  ];
  lower.forEach((item) => {
    const story = bookById(item.storyId);
    list.push({
      ...item,
      title: story.title,
      yaw: 0,
      floor: "lower",
      featured: true,
      thick: 0.13,
      height: 0.32,
      depth: 0.2,
    });
  });
  return list;
}

export function listKeepBooks() {
  return KEEP_BOOKS.map((book) => ({ id: book.id, title: book.title, pages: book.pages.length }));
}

export function createKeepBooks({
  container,
  onOpen,
  onClose,
  scene,
  camera,
  canvas,
  renderer,
  parent,
  setPrompt,
  getSnapshot,
} = {}) {
  const host = {
    container: container || (typeof document !== "undefined" ? document.body : null),
    onOpen,
    onClose,
    scene,
    camera,
    canvas: canvas || renderer?.domElement || (typeof document !== "undefined" ? document.getElementById("view") : null),
    parent,
    setPrompt,
    getSnapshot,
  };

  ensureStylesheet();

  const volumes = placements();
  const group = new THREE.Group();
  group.name = "skb-keep-books";
  const meshes = [];
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const geos = [];
  const mats = [];
  const texs = [];

  volumes.forEach((vol, i) => {
    const thick = vol.thick;
    const height = vol.height;
    const depth = vol.depth;
    const geo = new THREE.BoxGeometry(thick, height, depth);
    const featured = !!vol.featured;
    const map = featured ? spineTexture(vol.title, SPINE[i % SPINE.length]) : null;
    const mat = featured
      ? new THREE.MeshLambertMaterial({
        color: map ? 0xffffff : SPINE[i % SPINE.length],
        map: map || null,
      })
      : new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(vol.x, vol.y, vol.z);
    mesh.rotation.y = vol.yaw;
    mesh.userData.keepBook = vol;
    mesh.castShadow = false;
    mesh.receiveShadow = featured;
    group.add(mesh);
    meshes.push(mesh);
    geos.push(geo);
    mats.push(mat);
    if (map) texs.push(map);
    if (!featured) return;
    const pages = new THREE.Mesh(
      new THREE.BoxGeometry(thick * 0.78, 0.016, depth * 0.86),
      new THREE.MeshLambertMaterial({ color: 0xf3e6d4 }),
    );
    pages.position.set(vol.x, vol.y + height / 2 + 0.01, vol.z);
    group.add(pages);
    geos.push(pages.geometry);
    mats.push(pages.material);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(thick + 0.01, 0.03, depth + 0.01),
      new THREE.MeshLambertMaterial({ color: 0xe5af56 }),
    );
    band.position.set(vol.x, vol.y - height * 0.18, vol.z);
    group.add(band);
    geos.push(band.geometry);
    mats.push(band.material);
  });

  const attachTo = host.parent || host.scene;
  if (attachTo) attachTo.add(group);

  let open = false;
  let closing = false;
  let current = null;
  let page = 0;
  let nearest = null;
  let snapshot = {};
  let disposed = false;
  let root = null;
  let lastFocus = null;
  let pointerDown = null;
  let busy = false;
  let flipTimer = 0;
  let coverTimer = 0;
  let drag = null;
  let swipe = null;
  let curlRaf = 0;
  const artCache = new Map();
  const curl = {
    active: false,
    dir: 1,
    p: 0,
    front: null,
    back: null,
  };

  function reducedMotion() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function phoneLayout() {
    return typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches;
  }

  function storyNow() {
    return current ? bookById(current.storyId) : null;
  }

  function pageStep() {
    return phoneLayout() ? 1 : 2;
  }

  function leafMarkup(side) {
    return `
      <article class="skb-leaf skb-${side}-leaf" data-side="${side}">
        <p class="skb-kicker">Swaraj Keep · Reading room</p>
        <h2 class="skb-title"></h2>
        <img class="skb-art" alt="" />
        <p class="skb-text"></p>
        <p class="skb-page"></p>
      </article>
    `;
  }

  function showTitleOn(index) {
    if (index < 0) return false;
    return phoneLayout() ? index === 0 : index % 2 === 0;
  }

  function fillLeaf(node, story, index) {
    if (!node) return;
    const kicker = node.querySelector(".skb-kicker");
    const title = node.querySelector(".skb-title");
    const img = node.querySelector(".skb-art");
    const text = node.querySelector(".skb-text");
    const num = node.querySelector(".skb-page");
    if (!story || index < 0 || index >= story.pages.length) {
      if (kicker) kicker.hidden = true;
      if (title) {
        title.textContent = "";
        title.hidden = true;
        title.removeAttribute("id");
      }
      if (img) {
        img.removeAttribute("src");
        img.alt = "";
      }
      if (text) text.textContent = "";
      if (num) num.textContent = "";
      node.hidden = !story;
      node.classList.remove("is-continued");
      return;
    }
    const titled = showTitleOn(index);
    node.hidden = false;
    node.classList.toggle("is-continued", !titled);
    if (kicker) kicker.hidden = !titled;
    if (title) {
      title.hidden = !titled;
      title.textContent = titled ? story.title : "";
      if (titled) title.id = "skb-title";
      else title.removeAttribute("id");
    }
    if (img) {
      img.src = pageArt(story, index);
      img.alt = `${story.title}, page ${index + 1}`;
    }
    if (text) text.textContent = story.pages[index];
    if (num) num.textContent = `Page ${index + 1} of ${story.pages.length}`;
  }

  function artImage(story, index) {
    const src = pageArt(story, index);
    let img = artCache.get(src);
    if (!img) {
      img = new Image();
      img.src = src;
      artCache.set(src, img);
    }
    return img;
  }

  function preloadStory(story) {
    if (!story) return;
    story.pages.forEach((_, index) => artImage(story, index));
  }

  function wrapText(ctx, text, maxWidth) {
    const words = String(text || "").split(/\s+/);
    const lines = [];
    let line = "";
    words.forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    });
    if (line) lines.push(line);
    return lines;
  }

  function drawPage(ctx, width, height, story, index) {
    ctx.clearRect(0, 0, width, height);
    const paper = ctx.createLinearGradient(0, 0, 0, height);
    paper.addColorStop(0, "#fbf3e2");
    paper.addColorStop(0.4, "#f7edd8");
    paper.addColorStop(1, "#efe0c4");
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, width, height);
    if (!story || index < 0 || index >= story.pages.length) return;
    const titled = showTitleOn(index);
    let y = 18;
    if (titled) {
      ctx.fillStyle = "#7a6233";
      ctx.font = "10px Segoe UI, Helvetica Neue, Arial, sans-serif";
      ctx.fillText("SWARAJ KEEP · READING ROOM", 20, y + 8);
      y += 22;
      ctx.fillStyle = "#1a1424";
      ctx.font = "500 24px Palatino Linotype, Palatino, Georgia, serif";
      wrapText(ctx, story.title, width - 40).forEach((line) => {
        ctx.fillText(line, 20, y + 22);
        y += 28;
      });
      y += 8;
    }
    const artH = titled ? Math.min(height * 0.38, 210) : Math.min(height * 0.46, 250);
    const img = artImage(story, index);
    ctx.fillStyle = "#e7d7b8";
    ctx.fillRect(20, y, width - 40, artH);
    if (img.complete && img.naturalWidth) {
      const scale = Math.min((width - 40) / img.naturalWidth, artH / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, 20 + (width - 40 - dw) / 2, y + (artH - dh) / 2, dw, dh);
    }
    ctx.strokeStyle = "rgba(26, 20, 36, 0.18)";
    ctx.strokeRect(20.5, y + 0.5, width - 41, artH);
    y += artH + 12;
    ctx.fillStyle = "#1a1424";
    ctx.font = "17px Palatino Linotype, Palatino, Georgia, serif";
    wrapText(ctx, story.pages[index], width - 40).forEach((line) => {
      ctx.fillText(line, 20, y + 16);
      y += 24;
    });
    ctx.fillStyle = "#6a5844";
    ctx.font = "12px Segoe UI, Helvetica Neue, Arial, sans-serif";
    ctx.fillText(`Page ${index + 1} of ${story.pages.length}`, 20, height - 18);
  }

  function makePageCanvas(story, index, width, height) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(width * dpr));
    canvas.height = Math.max(2, Math.round(height * dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPage(ctx, width, height, story, index);
    return canvas;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function clipHalfPlane(ctx, mx, my, nx, ny) {
    const tx = -ny;
    const ty = nx;
    const reach = 4000;
    ctx.beginPath();
    ctx.moveTo(mx + tx * reach, my + ty * reach);
    ctx.lineTo(mx - tx * reach, my - ty * reach);
    ctx.lineTo(mx - tx * reach + nx * reach, my - ty * reach + ny * reach);
    ctx.lineTo(mx + tx * reach + nx * reach, my + ty * reach + ny * reach);
    ctx.closePath();
    ctx.clip();
  }

  function reflectAcross(ctx, mx, my, nx, ny) {
    const a = 1 - 2 * nx * nx;
    const b = -2 * nx * ny;
    ctx.translate(mx, my);
    ctx.transform(a, b, b, 1 - 2 * ny * ny, 0, 0);
    ctx.translate(-mx, -my);
  }

  function freeCorner(p, x0, y0, w, h, dir) {
    const startX = dir > 0 ? x0 + w : x0;
    const endX = dir > 0 ? x0 - w * 0.92 : x0 + w * 1.92;
    const travel = p < 0.5 ? p * 0.62 : 0.31 + (p - 0.5) * 1.38;
    const lift = Math.sin(clamp(p, 0, 1) * Math.PI);
    return {
      x: startX + (endX - startX) * travel,
      y: y0 + h - lift * h * 0.34,
      startX,
      startY: y0 + h,
    };
  }

  function renderCurl() {
    if (!root || !curl.active) return;
    const canvas = root.querySelector(".skb-curl");
    const volume = root.querySelector(".skb-volume");
    const leaf = root.querySelector(curl.dir > 0 ? ".skb-right-leaf" : ".skb-left-leaf");
    if (!canvas || !volume || !leaf || !curl.front || !curl.back) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const vw = volume.clientWidth;
    const vh = volume.clientHeight;
    canvas.width = Math.max(2, Math.round(vw * dpr));
    canvas.height = Math.max(2, Math.round(vh * dpr));
    canvas.style.width = `${vw}px`;
    canvas.style.height = `${vh}px`;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const x0 = leaf.offsetLeft;
    const y0 = leaf.offsetTop;
    const w = leaf.offsetWidth;
    const h = leaf.offsetHeight;
    if (curl.p <= 0.015) {
      ctx.drawImage(curl.front, x0, y0, w, h);
      return;
    }

    const corner = freeCorner(curl.p, x0, y0, w, h, curl.dir);
    const dx = corner.x - corner.startX;
    const dy = corner.y - corner.startY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dx / len;
    const ny = dy / len;
    const mx = (corner.startX + corner.x) / 2;
    const my = (corner.startY + corner.y) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, w, h);
    ctx.clip();
    clipHalfPlane(ctx, mx, my, -nx, -ny);
    ctx.drawImage(curl.front, x0, y0, w, h);
    ctx.restore();

    ctx.save();
    if (curl.p < 0.58) {
      ctx.beginPath();
      ctx.rect(curl.dir > 0 ? x0 - 2 : 0, 0, curl.dir > 0 ? vw - x0 + 2 : x0 + w + 2, vh);
      ctx.clip();
    }
    clipHalfPlane(ctx, mx, my, nx, ny);
    reflectAcross(ctx, mx, my, nx, ny);
    ctx.save();
    ctx.translate(x0 + w, y0);
    ctx.scale(-1, 1);
    ctx.drawImage(curl.back, 0, 0, w, h);
    ctx.restore();
    const shade = ctx.createLinearGradient(mx - nx * 40, my - ny * 40, mx + nx * 70, my + ny * 70);
    shade.addColorStop(0, "rgba(255, 248, 230, 0.22)");
    shade.addColorStop(0.4, "rgba(70, 42, 22, 0.06)");
    shade.addColorStop(1, "rgba(40, 24, 12, 0.18)");
    ctx.fillStyle = shade;
    ctx.fillRect(x0 - w, y0 - h, w * 3, h * 3);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = `rgba(48, 28, 12, ${0.2 + 0.22 * Math.sin(curl.p * Math.PI)})`;
    ctx.lineWidth = 12;
    ctx.shadowColor = "rgba(30, 18, 10, 0.3)";
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(mx - ny * h, my + nx * h);
    ctx.quadraticCurveTo(mx + nx * 18, my + ny * 18, mx + ny * h, my - nx * h);
    ctx.stroke();
    ctx.restore();
  }

  function stopCurl() {
    if (curlRaf) cancelAnimationFrame(curlRaf);
    curlRaf = 0;
    curl.active = false;
    curl.p = 0;
    curl.front = null;
    curl.back = null;
    const canvas = root?.querySelector(".skb-curl");
    canvas?.classList.remove("is-active");
    const ctx = canvas?.getContext?.("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function prepareCurl(dir, story) {
    const leftIndex = phoneLayout() ? page : page - (page % 2);
    const leaf = root.querySelector(dir > 0 ? ".skb-right-leaf" : ".skb-left-leaf");
    const rect = { width: leaf.offsetWidth, height: leaf.offsetHeight };
    let frontIndex;
    let backIndex;
    if (phoneLayout()) {
      frontIndex = page;
      backIndex = page + dir;
    } else if (dir > 0) {
      frontIndex = leftIndex + 1;
      backIndex = leftIndex + 2;
    } else {
      frontIndex = leftIndex;
      backIndex = leftIndex - 1;
    }
    curl.dir = dir;
    curl.p = 0;
    curl.front = makePageCanvas(story, frontIndex, rect.width, rect.height);
    curl.back = makePageCanvas(story, backIndex, rect.width, rect.height);
    curl.active = true;
    root.querySelector(".skb-curl")?.classList.add("is-active");
    if (dir > 0) {
      fillLeaf(root.querySelector(".skb-right-leaf"), story, phoneLayout() ? page + 1 : Math.min(story.pages.length - 1, leftIndex + 3));
    } else {
      fillLeaf(root.querySelector(".skb-left-leaf"), story, phoneLayout() ? page - 1 : Math.max(0, leftIndex - 2));
      if (phoneLayout()) fillLeaf(root.querySelector(".skb-right-leaf"), story, page - 1);
    }
    renderCurl();
  }

  function ui() {
    if (root || typeof document === "undefined") return root;
    root = document.createElement("div");
    root.className = "skb-root hidden";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "skb-title");
    root.innerHTML = `
      <button class="skb-close" type="button" aria-label="Close book">Close</button>
      <div class="skb-stage">
        <div class="skb-volume is-shut">
          <div class="skb-board skb-board-left"></div>
          <div class="skb-board skb-board-right"></div>
          <div class="skb-stack skb-stack-left"></div>
          <div class="skb-stack skb-stack-right"></div>
          ${leafMarkup("left")}
          <div class="skb-gutter" aria-hidden="true"></div>
          ${leafMarkup("right")}
          <canvas class="skb-curl" aria-hidden="true"></canvas>
          <button class="skb-corner skb-corner-prev" type="button" aria-label="Turn back a page"></button>
          <button class="skb-corner skb-corner-next" type="button" aria-label="Turn forward a page"></button>
          <div class="skb-cover">
            <div class="skb-cover-face">
              <span>Swaraj Keep</span>
              <strong class="skb-cover-title"></strong>
            </div>
            <div class="skb-cover-inside"></div>
          </div>
        </div>
        <div class="skb-tools">
          <button class="skb-nav skb-prev" type="button">Previous</button>
          <p class="skb-hint">Turn a corner, swipe, or use the arrows</p>
          <button class="skb-nav skb-next" type="button">Next</button>
        </div>
      </div>
    `;
    (host.container || document.body).appendChild(root);
    root.querySelector(".skb-close").addEventListener("click", close);
    root.querySelector(".skb-prev").addEventListener("click", () => turn(-1));
    root.querySelector(".skb-next").addEventListener("click", () => turn(1));
    bindCorner(root.querySelector(".skb-corner-next"), 1);
    bindCorner(root.querySelector(".skb-corner-prev"), -1);
    bindSwipe(root.querySelector(".skb-volume"));
    root.addEventListener("click", (event) => {
      if (event.target === root) close();
    });
    return root;
  }

  function paint() {
    if (!root || !current) return;
    const story = storyNow() || KEEP_BOOKS[0];
    const last = story.pages.length - 1;
    page = Math.max(0, Math.min(last, page));
    const left = root.querySelector(".skb-left-leaf");
    const right = root.querySelector(".skb-right-leaf");
    if (phoneLayout()) {
      fillLeaf(right, story, page);
      fillLeaf(left, story, -1);
    } else {
      const leftIndex = page - (page % 2);
      fillLeaf(left, story, leftIndex);
      fillLeaf(right, story, leftIndex + 1);
      page = leftIndex;
    }
    const coverTitle = root.querySelector(".skb-cover-title");
    if (coverTitle) coverTitle.textContent = story.title;
    if (!root.querySelector("#skb-title")) {
      const fallback = root.querySelector(".skb-leaf .skb-title:not([hidden])") || root.querySelector(".skb-cover-title");
      if (fallback) fallback.id = "skb-title";
    }
    const atStart = page <= 0;
    const atEnd = phoneLayout() ? page >= last : page + 1 >= last;
    root.querySelector(".skb-prev").disabled = atStart || busy;
    root.querySelector(".skb-next").disabled = atEnd || busy;
    root.querySelector(".skb-corner-prev").disabled = atStart || busy;
    root.querySelector(".skb-corner-next").disabled = atEnd || busy;
  }

  function finishFlip(dir) {
    const story = storyNow();
    if (!story) return;
    page += dir * pageStep();
    busy = false;
    stopCurl();
    root?.querySelector(".skb-volume")?.classList.remove("is-dragging");
    paint();
  }

  function animateCurl(dir, from = 0) {
    const start = performance.now();
    const origin = from;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / FLIP_MS);
      const eased = t * t * (3 - 2 * t);
      curl.p = origin + (1 - origin) * eased;
      renderCurl();
      if (t < 1) curlRaf = requestAnimationFrame(tick);
      else finishFlip(dir);
    };
    if (curlRaf) cancelAnimationFrame(curlRaf);
    curlRaf = requestAnimationFrame(tick);
  }

  function turn(dir) {
    if (!open || closing || !current || busy) return;
    const story = storyNow();
    if (!story) return;
    const step = pageStep();
    const next = page + dir * step;
    if (next < 0) return;
    if (phoneLayout() && next >= story.pages.length) return;
    if (!phoneLayout() && dir > 0 && page >= story.pages.length - 2) return;
    if (!phoneLayout() && dir < 0 && page <= 0) return;

    if (reducedMotion()) {
      page = Math.max(0, next);
      paint();
      return;
    }

    busy = true;
    paint();
    prepareCurl(dir, story);
    root.querySelector(".skb-volume").classList.remove("is-dragging");
    clearTimeout(flipTimer);
    animateCurl(dir, 0);
  }

  function bindCorner(node, dir) {
    if (!node) return;
    node.addEventListener("pointerdown", (event) => {
      if (!open || closing || busy || node.disabled) return;
      event.preventDefault();
      node.setPointerCapture?.(event.pointerId);
      drag = { dir, id: event.pointerId, x: event.clientX, moved: 0, curling: false };
    });
    node.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      drag.moved = dx;
      const story = storyNow();
      if (!story) return;
      const width = Math.max(120, root.querySelector(".skb-volume").getBoundingClientRect().width * (phoneLayout() ? 0.7 : 0.42));
      const raw = dir > 0 ? Math.min(0, dx) : Math.max(0, dx);
      const progress = clamp(Math.abs(raw) / width, 0, 1);
      if (progress < 0.02 && !drag.curling) return;
      if (!drag.curling) {
        busy = true;
        paint();
        prepareCurl(dir, story);
        drag.curling = true;
      }
      root.querySelector(".skb-volume").classList.add("is-dragging");
      curl.p = progress;
      renderCurl();
    });
    const endDrag = (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = drag.moved;
      const dirNow = drag.dir;
      const curling = drag.curling;
      const progress = curl.p;
      drag = null;
      root.querySelector(".skb-volume").classList.remove("is-dragging");
      const threshold = 28;
      const commit = (dirNow > 0 && dx < -threshold) || (dirNow < 0 && dx > threshold) || Math.abs(dx) < 8;
      if (commit) {
        if (!curling) {
          busy = false;
          turn(dirNow);
        } else {
          animateCurl(dirNow, progress);
        }
        return;
      }
      if (curling) {
        stopCurl();
        busy = false;
        paint();
      }
    };
    node.addEventListener("pointerup", endDrag);
    node.addEventListener("pointercancel", endDrag);
  }

  function bindSwipe(node) {
    if (!node) return;
    node.addEventListener("pointerdown", (event) => {
      if (!open || closing || busy) return;
      if (event.target.closest(".skb-corner, .skb-nav, .skb-close")) return;
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    const finishSwipe = (x, y, id) => {
      if (!swipe || (id != null && swipe.id !== id)) return;
      const dx = x - swipe.x;
      const dy = y - swipe.y;
      swipe = null;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
      turn(dx < 0 ? 1 : -1);
    };
    node.addEventListener("pointerup", (event) => {
      finishSwipe(event.clientX, event.clientY, event.pointerId);
    });
    node.addEventListener("touchstart", (event) => {
      if (!open || closing || busy || swipe) return;
      if (event.target.closest(".skb-corner, .skb-nav, .skb-close")) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      swipe = { id: `touch-${touch.identifier}`, x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    node.addEventListener("touchend", (event) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      finishSwipe(touch.clientX, touch.clientY, `touch-${touch.identifier}`);
    });
  }

  function setCoverColor(storyId) {
    const volume = root?.querySelector(".skb-volume");
    if (!volume) return;
    const index = Math.max(0, KEEP_BOOKS.findIndex((book) => book.id === storyId));
    const color = COVERS[index % COVERS.length];
    volume.style.setProperty("--skb-cover", color);
    volume.style.setProperty("--skb-cover-2", color);
  }

  function openVolume(vol) {
    if (disposed || !vol || closing) return false;
    const story = bookById(vol.storyId);
    if (!story) return false;
    ui();
    const wasOpen = open;
    current = vol;
    page = 0;
    open = true;
    closing = false;
    busy = false;
    lastFocus = document.activeElement;
    root.hidden = false;
    root.classList.remove("hidden");
    document.body.classList.add("skb-reading");
    setCoverColor(story.id);
    preloadStory(story);
    paint();
    const volume = root.querySelector(".skb-volume");
    volume.classList.remove("is-open", "is-shutting");
    volume.classList.add("is-shut", "is-opening");
    root.querySelector(".skb-close").focus();
    if (!wasOpen) host.onOpen?.({ bookId: story.id, title: story.title });
    host.setPrompt?.("");
    clearTimeout(coverTimer);
    const openCover = () => {
      volume.classList.remove("is-shut");
      volume.classList.add("is-open");
    };
    if (reducedMotion()) openCover();
    else requestAnimationFrame(() => requestAnimationFrame(openCover));
    coverTimer = setTimeout(() => volume.classList.remove("is-opening"), reducedMotion() ? 0 : COVER_MS);
    return true;
  }

  function finishClose() {
    open = false;
    closing = false;
    busy = false;
    current = null;
    page = 0;
    if (root) {
      root.hidden = true;
      root.classList.add("hidden");
      root.querySelector(".skb-volume")?.classList.remove("is-open", "is-opening", "is-shutting", "is-dragging");
      root.querySelector(".skb-volume")?.classList.add("is-shut");
    }
    document.body.classList.remove("skb-reading");
    host.onClose?.();
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
    lastFocus = null;
  }

  function close() {
    if (!open || closing) return;
    closing = true;
    busy = true;
    clearTimeout(flipTimer);
    stopCurl();
    const volume = root?.querySelector(".skb-volume");
    volume?.classList.remove("is-open", "is-opening");
    volume?.classList.add("is-shutting", "is-shut");
    clearTimeout(coverTimer);
    coverTimer = setTimeout(finishClose, reducedMotion() ? 0 : COVER_MS);
  }

  function playerPose(snap = snapshot) {
    return {
      x: snap.x ?? 0,
      y: snap.y ?? 0,
      z: snap.z ?? 0,
    };
  }

  function findNearest(snap = snapshot) {
    const p = playerPose(snap);
    let best = null;
    let bestDist = REACH;
    volumes.forEach((vol) => {
      const dx = vol.x - p.x;
      const dz = vol.z - p.z;
      const dy = vol.y - (p.y + 1.2);
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) return;
      if (Math.abs(dy) > REACH_Y) return;
      bestDist = dist;
      best = vol;
    });
    return best;
  }

  function tryOpen(idOrSnap) {
    if (disposed) return false;
    if (open) return true;
    if (typeof idOrSnap === "string") {
      const vol = volumes.find((item) => item.storyId === idOrSnap) || volumes.find((item) => item.title === idOrSnap);
      return openVolume(vol);
    }
    const snap = idOrSnap && typeof idOrSnap === "object" ? idOrSnap : (host.getSnapshot?.() || snapshot);
    snapshot = snap || snapshot;
    const vol = findNearest(snapshot);
    return openVolume(vol);
  }

  function pick(event) {
    if (!host.camera || !host.canvas || open) return null;
    const rect = host.canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, host.camera);
    const hits = raycaster.intersectObjects(meshes, false);
    return hits[0]?.object?.userData?.keepBook || null;
  }

  function onPointerDown(event) {
    if (open || event.button) return;
    pointerDown = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  function onPointerUp(event) {
    if (!pointerDown || pointerDown.id !== event.pointerId) return;
    const dx = event.clientX - pointerDown.x;
    const dy = event.clientY - pointerDown.y;
    pointerDown = null;
    if (Math.hypot(dx, dy) > DRAG_PX) return;
    const vol = pick(event);
    if (vol) openVolume(vol);
  }

  function onKey(event) {
    if (!open) return;
    if (event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.code === "ArrowRight" || event.code === "PageDown") {
      event.preventDefault();
      turn(1);
    }
    if (event.code === "ArrowLeft" || event.code === "PageUp") {
      event.preventDefault();
      turn(-1);
    }
  }

  if (host.canvas) {
    host.canvas.addEventListener("pointerdown", onPointerDown);
    host.canvas.addEventListener("pointerup", onPointerUp);
  }
  if (typeof addEventListener === "function") {
    addEventListener("keydown", onKey, true);
  }

  ui();

  return {
    update(dt, nextSnapshot) {
      if (disposed) return;
      snapshot = nextSnapshot || host.getSnapshot?.() || snapshot;
      const p = playerPose(snapshot);
      const nearKeep = Math.hypot(p.x - KEEP.x, p.z - KEEP.z) < STREAM;
      group.visible = nearKeep || open;
      nearest = nearKeep ? findNearest(snapshot) : null;
      meshes.forEach((mesh) => {
        const vol = mesh.userData.keepBook;
        const hot = nearest && vol?.featured && vol.storyId === nearest.storyId;
        mesh.scale.setScalar(hot && !open ? 1.08 : 1);
      });
      if (!open && nearest && host.setPrompt) {
        host.setPrompt(`E · Read ${nearest.title}`);
      }
    },
    tryOpen,
    close,
    isOpen() {
      return open;
    },
    nearest() {
      return nearest;
    },
    books() {
      return listKeepBooks();
    },
    volumes() {
      return volumes.map((vol) => ({ ...vol }));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(flipTimer);
      clearTimeout(coverTimer);
      stopCurl();
      if (open || closing) finishClose();
      if (host.canvas) {
        host.canvas.removeEventListener("pointerdown", onPointerDown);
        host.canvas.removeEventListener("pointerup", onPointerUp);
      }
      if (typeof removeEventListener === "function") {
        removeEventListener("keydown", onKey, true);
      }
      if (group.parent) group.parent.remove(group);
      geos.forEach((geo) => geo.dispose());
      mats.forEach((mat) => mat.dispose());
      texs.forEach((tex) => tex.dispose());
      root?.remove();
      root = null;
      document.body?.classList.remove("skb-reading");
    },
  };
}
