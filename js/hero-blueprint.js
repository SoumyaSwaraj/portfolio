/* ============================================================
   Hero · The Blueprint
   1. The Scale Tower — a Three.js hyperboloid lattice drawn in ink
      hairlines: twisting floor plates, helical mullions, three
      rust "levels" (Data / Platform / Agents) and a crown that flows
      through five knots. It builds itself floor by floor, breathes
      and turns at rest, follows the pointer, and explodes into its
      three levels as the sheet lifts away.
   2. Loader API — js/loader.js drives setBuild()/setSpin() while the
      page loads (the tower is the loader), then handoff() glides the
      camera framing from centre stage to the hero band.
   3. Entrance API — HeroBlueprint.compose() pre-poses the sheet,
      HeroBlueprint.enter(tl) plays it (called from js/loader.js).
   4. Exit — the paper sheet clips inward with rounded corners,
      revealing the dark WebGL world, which only renders once it
      can actually be seen (window.__bgHold).
   ============================================================ */
(() => {
    'use strict';

    const hero = document.getElementById('hero');
    if (!hero || !hero.classList.contains('hero-bp')) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const desktopMq = window.matchMedia('(min-width: 961px)');
    const hasGsap = !!(window.gsap && window.ScrollTrigger);
    const $ = (sel) => hero.querySelector(sel);
    const $$ = (sel) => Array.from(hero.querySelectorAll(sel));

    // The global particle world sits under an opaque sheet until the
    // hero starts to lift; skip rendering it until then.
    window.__bgHold = true;

    // With a loader running, the tower starts centre stage (mix 0) and
    // builds as the page loads; the handoff glides it to its hero spot.
    const loading = document.body.classList.contains('loading') && !reduced;
    const state = {
        build: reduced ? 1 : 0, // 0 → 1: floors rise into place
        exit: 0,                // 0 → 1: the sheet lifts (scroll)
        mix: loading ? 0 : 1,   // camera framing: 0 loader → 1 hero
        spin: 0,                // extra turn while building
        entered: reduced
    };

    /* ─────────────────────────────────────────────────────────
       1. The Scale Tower
       ───────────────────────────────────────────────────────── */
    const Tower = (() => {
        const stage = $('.bp-stage');
        const canvas = $('.bp-canvas');
        if (!stage || !canvas || typeof THREE === 'undefined') {
            hero.classList.add('bp-no3d');
            return null;
        }

        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
        } catch (e) {
            hero.classList.add('bp-no3d');
            return null;
        }
        renderer.setClearColor(0x000000, 0);
        const maxDpr = window.innerWidth < 761 ? 1.5 : 1.75;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));

        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
        const world = new THREE.Group();
        scene.add(world);

        /* — Drawing constants (world units) — */
        const INK = '#141c1a';
        const RUST = '#8a6a30';
        const FLOORS = 30;
        const FLOOR_H = 2.55;
        const SEG = 48;              // vertices per floor plate
        const MULL_STEP = 4;         // a mullion every 4th vertex → 12 per floor
        const LEVELS = [3, 14, 25];  // Data, Platform, Agents
        const TOP_Y = (FLOORS - 1) * FLOOR_H;
        const GROUND_Y = -1.4;
        const BAND_GAP = 9;          // exploded-view separation per band
        const CAM_D = 300;
        const TARGET_Y = TOP_Y * 0.5 + 4;

        // Hyperboloid silhouette: a pinched waist between a broad base
        // and a flaring top — the twist does the rest.
        const plateSize = (u) => 15.5 - 5 * u - 4.4 * Math.pow(Math.sin(Math.PI * u), 1.2);
        const bandOf = (u) => (u < 0.3 ? 0 : u < 0.66 ? 1 : 2);
        const squircle = (t, a) => {
            const c = Math.cos(t), s = Math.sin(t);
            return [
                a * Math.sign(c) * Math.pow(Math.abs(c), 0.4),
                a * Math.sign(s) * Math.pow(Math.abs(s), 0.4)
            ];
        };

        // Untwisted plate vertices, reused by geometry and packets
        const plates = [];
        for (let k = 0; k < FLOORS; k++) {
            const u = k / (FLOORS - 1);
            const a = plateSize(u);
            const ring = [];
            for (let i = 0; i < SEG; i++) ring.push(squircle((i / SEG) * Math.PI * 2, a));
            plates.push({ u, a, y: k * FLOOR_H, ring });
        }

        /* — Shared uniforms: every material reads the same state — */
        const shared = {
            uBuild: { value: state.build },
            uTwist: { value: 1.05 },
            uExplode: { value: 0 },
            uNear: { value: CAM_D - 20 },
            uFar: { value: CAM_D + 20 }
        };

        const VERT = `
            attribute float aU;
            uniform float uBuild;
            uniform float uTwist;
            uniform float uExplode;
            uniform float uTower;
            uniform float uRadial;
            uniform float uNear;
            uniform float uFar;
            varying float vAlpha;
            float bandOf(float u) { return u < 0.3 ? 0.0 : (u < 0.66 ? 1.0 : 2.0); }
            void main() {
                vec3 p = position;
                float ang = aU * uTwist * uTower;
                float c = cos(ang), s = sin(ang);
                p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
                float vis = smoothstep(aU * 0.9, aU * 0.9 + 0.1, uBuild);
                p.y += (1.0 - vis) * 6.0 + bandOf(aU) * uExplode * ${BAND_GAP.toFixed(1)} * uTower;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                float depth = clamp((-mv.z - uNear) / (uFar - uNear), 0.0, 1.0);
                vAlpha = vis * mix(1.0, 0.2, depth);
                if (uRadial > 0.0) vAlpha *= 1.0 - smoothstep(uRadial * 0.4, uRadial, length(position.xz));
                gl_Position = projectionMatrix * mv;
            }
        `;
        const FRAG = `
            uniform vec3 uColor;
            uniform float uOpacity;
            varying float vAlpha;
            void main() { gl_FragColor = vec4(uColor, vAlpha * uOpacity); }
        `;
        const inkMat = (color, opacity, opts = {}) => new THREE.ShaderMaterial({
            uniforms: Object.assign({}, shared, {
                uColor: { value: new THREE.Color(color) },
                uOpacity: { value: opacity },
                uTower: { value: opts.tower === false ? 0 : 1 },
                uRadial: { value: opts.radial || 0 }
            }),
            vertexShader: VERT,
            fragmentShader: FRAG,
            transparent: true,
            depthWrite: false,
            depthTest: false,
            side: THREE.DoubleSide
        });

        const segments = (pos, us, mat, order = 0) => {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            g.setAttribute('aU', new THREE.Float32BufferAttribute(us, 1));
            const obj = new THREE.LineSegments(g, mat);
            obj.renderOrder = order;
            obj.frustumCulled = false;
            world.add(obj);
            return obj;
        };
        const pushSeg = (pos, us, x0, y0, z0, u0, x1, y1, z1, u1) => {
            pos.push(x0, y0, z0, x1, y1, z1);
            us.push(u0, u1);
        };

        /* — Ground: site grid, footprint and a soft ink shadow — */
        const shadow = (() => {
            const pos = [], us = [];
            const R = 46, STEP = 5.75;
            for (let v = -R; v <= R + 0.01; v += STEP) {
                pushSeg(pos, us, -R, GROUND_Y, v, 0, R, GROUND_Y, v, 0);
                pushSeg(pos, us, v, GROUND_Y, -R, 0, v, GROUND_Y, R, 0);
            }
            segments(pos, us, inkMat(INK, 0.2, { tower: false, radial: R }), 0);

            const fp = [], fu = [];
            for (let i = 0; i < SEG; i++) {
                const [x0, z0] = squircle((i / SEG) * Math.PI * 2, 19.5);
                const [x1, z1] = squircle(((i + 1) / SEG) * Math.PI * 2, 19.5);
                if (i % 2 === 0) pushSeg(fp, fu, x0, GROUND_Y, z0, 0, x1, GROUND_Y, z1, 0); // dashed
            }
            segments(fp, fu, inkMat(RUST, 0.55, { tower: false }), 1);

            const c = document.createElement('canvas');
            c.width = c.height = 128;
            const ctx = c.getContext('2d');
            const grd = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
            grd.addColorStop(0, 'rgba(20,28,26,0.22)');
            grd.addColorStop(0.55, 'rgba(20,28,26,0.07)');
            grd.addColorStop(1, 'rgba(20,28,26,0)');
            ctx.fillStyle = grd;
            ctx.fillRect(0, 0, 128, 128);
            const mesh = new THREE.Mesh(
                new THREE.PlaneGeometry(64, 64),
                new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, depthTest: false, opacity: 0 })
            );
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.y = GROUND_Y - 0.05;
            mesh.renderOrder = -1;
            world.add(mesh);
            return mesh;
        })();

        /* — Floor plates (ink), level slabs (rust) — */
        (() => {
            const pos = [], us = [];
            plates.forEach((pl, k) => {
                if (LEVELS.includes(k)) return;
                for (let i = 0; i < SEG; i++) {
                    const [x0, z0] = pl.ring[i];
                    const [x1, z1] = pl.ring[(i + 1) % SEG];
                    pushSeg(pos, us, x0, pl.y, z0, pl.u, x1, pl.y, z1, pl.u);
                }
            });
            segments(pos, us, inkMat(INK, 0.36), 2);

            // Slabs: two outlines (thickness) + edge ticks + translucent fill
            const sp = [], su = [];
            const fillPos = [], fillU = [], fillIdx = [];
            LEVELS.forEach((k) => {
                const pl = plates[k];
                const T = 0.8;
                for (let i = 0; i < SEG; i++) {
                    const [x0, z0] = pl.ring[i];
                    const [x1, z1] = pl.ring[(i + 1) % SEG];
                    pushSeg(sp, su, x0, pl.y, z0, pl.u, x1, pl.y, z1, pl.u);
                    pushSeg(sp, su, x0, pl.y - T, z0, pl.u, x1, pl.y - T, z1, pl.u);
                    if (i % 6 === 0) pushSeg(sp, su, x0, pl.y, z0, pl.u, x0, pl.y - T, z0, pl.u);
                }
                const base = fillPos.length / 3;
                fillPos.push(0, pl.y, 0);
                fillU.push(pl.u);
                pl.ring.forEach(([x, z]) => { fillPos.push(x, pl.y, z); fillU.push(pl.u); });
                for (let i = 0; i < SEG; i++) fillIdx.push(base, base + 1 + i, base + 1 + ((i + 1) % SEG));
            });
            segments(sp, su, inkMat(RUST, 0.95), 4);

            const fg = new THREE.BufferGeometry();
            fg.setAttribute('position', new THREE.Float32BufferAttribute(fillPos, 3));
            fg.setAttribute('aU', new THREE.Float32BufferAttribute(fillU, 1));
            fg.setIndex(fillIdx);
            const fill = new THREE.Mesh(fg, inkMat(RUST, 0.1));
            fill.renderOrder = 1;
            fill.frustumCulled = false;
            world.add(fill);
        })();

        /* — Mullions: two helical families make the hyperboloid lattice — */
        const mullionIdx = [];
        for (let i = 0; i < SEG; i += MULL_STEP) mullionIdx.push(i);
        (() => {
            const a = [], au = [], b = [], bu = [];
            for (let k = 0; k < FLOORS - 1; k++) {
                const p0 = plates[k], p1 = plates[k + 1];
                mullionIdx.forEach((i) => {
                    const [x0, z0] = p0.ring[i];
                    const [x1, z1] = p1.ring[i];
                    pushSeg(a, au, x0, p0.y, z0, p0.u, x1, p1.y, z1, p1.u);
                    const j = (i + 2) % SEG;
                    const [x2, z2] = p1.ring[j];
                    pushSeg(b, bu, x0, p0.y, z0, p0.u, x2, p1.y, z2, p1.u);
                });
            }
            segments(a, au, inkMat(INK, 0.62), 3);
            segments(b, bu, inkMat(INK, 0.22), 3);

            // Core: four twisting columns + a rust centreline that
            // overshoots top and bottom like a drafting axis
            const c = [], cu = [];
            const CORE = 2.6;
            for (let k = 0; k < FLOORS - 1; k++) {
                const p0 = plates[k], p1 = plates[k + 1];
                [[CORE, CORE], [-CORE, CORE], [-CORE, -CORE], [CORE, -CORE]].forEach(([x, z]) => {
                    pushSeg(c, cu, x, p0.y, z, p0.u, x, p1.y, z, p1.u);
                });
            }
            segments(c, cu, inkMat(INK, 0.3), 2);

            const ax = [], axu = [];
            const DASH = 2.2;
            for (let y = GROUND_Y - 6; y < TOP_Y + 16; y += DASH * 2) {
                const u0 = Math.min(1, Math.max(0, y / TOP_Y));
                pushSeg(ax, axu, 0, y, 0, u0, 0, y + DASH, 0, u0);
            }
            segments(ax, axu, inkMat(RUST, 0.7, { tower: false }), 5);
        })();

        /* — Crown: the AI at the top of the stack ─
           A wire tube drawn in ink that flows, without a break, through
           five knots: the (2,3) torus knot, a five-lobed cinquefoil, the
           figure-eight, a Lissajous knot and the (3,5) torus knot. Each
           is a closed curve with the same number of samples; consecutive
           shapes are pre-aligned (best cyclic shift + direction) so one
           knot unfolds into the next instead of tangling. The tube's
           frame is carried along the curve by parallel transport. */
        const CROWN_SIZE = 10.5;
        const CROWN_Y = TOP_Y + CROWN_SIZE + 5.5;
        const crown = (() => {
            const KN = 300;          // samples along each knot
            const STR = 6;           // wires around the tube
            const RING = 5;          // a cross-section ring every n samples
            const TUBE_R = 0.82;
            const SIZE = CROWN_SIZE; // crown radius (world units)
            const HOLD = 2.8, MORPH = 1.9;
            const TAU = Math.PI * 2;

            const torusKnot = (p, q, R, r) => (t) => [
                (R + r * Math.cos(q * t)) * Math.cos(p * t),
                (R + r * Math.cos(q * t)) * Math.sin(p * t),
                r * Math.sin(q * t)
            ];
            const shapes = [
                torusKnot(2, 3, 2, 0.95),                                   // trefoil torus knot
                torusKnot(2, 5, 2, 0.8),                                    // cinquefoil
                (t) => [(2 + Math.cos(2 * t)) * Math.cos(3 * t),           // figure-eight
                        (2 + Math.cos(2 * t)) * Math.sin(3 * t),
                        Math.sin(4 * t)],
                (t) => [Math.cos(3 * t + 0.7), Math.cos(2 * t + 0.2), Math.cos(7 * t) * 0.7], // Lissajous knot
                torusKnot(3, 5, 2, 0.7)                                     // (3,5) torus knot
            ].map((f) => {
                const pts = new Float32Array(KN * 3);
                let maxR = 0;
                for (let i = 0; i < KN; i++) {
                    const [x, y, z] = f((i / KN) * TAU);
                    // knot plane stands upright, facing the viewer
                    pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = z;
                    maxR = Math.max(maxR, Math.hypot(x, y, z));
                }
                const s = SIZE / maxR;
                for (let i = 0; i < KN * 3; i++) pts[i] *= s;
                return pts;
            });
            // Align each shape to the previous one: pick the cyclic shift and
            // direction that minimise travel, so morphs read as one motion.
            for (let k = 1; k < shapes.length; k++) {
                const A = shapes[k - 1], B = shapes[k];
                let best = Infinity, bestShift = 0, bestRev = false;
                for (let rev = 0; rev < 2; rev++) {
                    for (let sh = 0; sh < KN; sh += 3) {
                        let d = 0;
                        for (let i = 0; i < KN; i += 4) {
                            const j = rev ? (sh - i + KN * 2) % KN : (i + sh) % KN;
                            const dx = A[i * 3] - B[j * 3], dy = A[i * 3 + 1] - B[j * 3 + 1], dz = A[i * 3 + 2] - B[j * 3 + 2];
                            d += dx * dx + dy * dy + dz * dz;
                        }
                        if (d < best) { best = d; bestShift = sh; bestRev = !!rev; }
                    }
                }
                const out = new Float32Array(KN * 3);
                for (let i = 0; i < KN; i++) {
                    const j = bestRev ? (bestShift - i + KN * 2) % KN : (i + bestShift) % KN;
                    out[i * 3] = B[j * 3]; out[i * 3 + 1] = B[j * 3 + 1]; out[i * 3 + 2] = B[j * 3 + 2];
                }
                shapes[k] = out;
            }

            const SEGS = KN * STR + Math.ceil(KN / RING) * STR;
            const posArr = new Float32Array(SEGS * 6);
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
            g.setAttribute('aU', new THREE.Float32BufferAttribute(new Float32Array(SEGS * 2).fill(1), 1));
            const mesh = new THREE.LineSegments(g, inkMat(RUST, 0.85, { tower: false }));
            mesh.renderOrder = 6;
            mesh.frustumCulled = false;
            world.add(mesh);

            const P = new Float32Array(KN * 3), T = new Float32Array(KN * 3);
            const N = new Float32Array(KN * 3), B = new Float32Array(KN * 3);
            const cosS = [], sinS = [];
            for (let s = 0; s < STR; s++) { cosS.push(Math.cos((s / STR) * TAU)); sinS.push(Math.sin((s / STR) * TAU)); }
            const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

            let clock = 0;
            const shapeAt = (time) => {
                const cycle = HOLD + MORPH;
                const n = shapes.length;
                const k = Math.floor(time / cycle) % n;
                const local = time % cycle;
                const m = local < HOLD ? 0 : ease((local - HOLD) / MORPH);
                const A = shapes[k], Bs = shapes[(k + 1) % n];
                for (let i = 0; i < KN * 3; i++) P[i] = A[i] + (Bs[i] - A[i]) * m;
                return m;
            };
            const tube = () => {
                // tangents
                for (let i = 0; i < KN; i++) {
                    const a = ((i - 1 + KN) % KN) * 3, b = ((i + 1) % KN) * 3;
                    let x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2];
                    const l = Math.hypot(x, y, z) || 1;
                    T[i * 3] = x / l; T[i * 3 + 1] = y / l; T[i * 3 + 2] = z / l;
                }
                // parallel-transported normals
                let nx = T[1], ny = -T[0], nz = 0; // ⟂ to the first tangent
                if (Math.hypot(nx, ny) < 1e-3) { nx = 0; ny = T[2]; nz = -T[1]; }
                for (let i = 0; i < KN; i++) {
                    const tx = T[i * 3], ty = T[i * 3 + 1], tz = T[i * 3 + 2];
                    const d = nx * tx + ny * ty + nz * tz;
                    nx -= d * tx; ny -= d * ty; nz -= d * tz;
                    const l = Math.hypot(nx, ny, nz) || 1;
                    nx /= l; ny /= l; nz /= l;
                    N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz;
                    B[i * 3] = ty * nz - tz * ny;
                    B[i * 3 + 1] = tz * nx - tx * nz;
                    B[i * 3 + 2] = tx * ny - ty * nx;
                }
                const vert = (i, s, o) => {
                    const c = cosS[s] * TUBE_R, sn = sinS[s] * TUBE_R;
                    posArr[o] = P[i * 3] + c * N[i * 3] + sn * B[i * 3];
                    posArr[o + 1] = P[i * 3 + 1] + c * N[i * 3 + 1] + sn * B[i * 3 + 1];
                    posArr[o + 2] = P[i * 3 + 2] + c * N[i * 3 + 2] + sn * B[i * 3 + 2];
                };
                let o = 0;
                for (let i = 0; i < KN; i++) {
                    const j = (i + 1) % KN;
                    for (let s = 0; s < STR; s++) { vert(i, s, o); vert(j, s, o + 3); o += 6; }
                }
                for (let i = 0; i < KN; i += RING) {
                    for (let s = 0; s < STR; s++) { vert(i, s, o); vert(i, (s + 1) % STR, o + 3); o += 6; }
                }
                g.attributes.position.needsUpdate = true;
            };

            shapeAt(0);
            tube();
            return {
                mesh,
                update: (dt, live) => {
                    if (live) {
                        clock += dt;
                        shapeAt(clock);
                        tube();
                    }
                }
            };
        })();

        /* — Packets: requests climbing the mullions — */
        const PACKETS = window.innerWidth < 761 ? 18 : 34;
        const TRAIL = 6;
        const packets = [];
        for (let p = 0; p < PACKETS; p++) {
            packets.push({
                m: Math.floor(Math.random() * mullionIdx.length),
                t: Math.random(),
                v: 0.04 + Math.random() * 0.05
            });
        }
        const pkPos = new Float32Array(PACKETS * TRAIL * 3);
        const pkAlpha = new Float32Array(PACKETS * TRAIL);
        const pkSize = new Float32Array(PACKETS * TRAIL);
        const pkGeo = new THREE.BufferGeometry();
        pkGeo.setAttribute('position', new THREE.BufferAttribute(pkPos, 3));
        pkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pkAlpha, 1));
        pkGeo.setAttribute('aSize', new THREE.BufferAttribute(pkSize, 1));
        const pkMat = new THREE.ShaderMaterial({
            uniforms: {
                uColor: { value: new THREE.Color(RUST) },
                uPx: { value: renderer.getPixelRatio() }
            },
            vertexShader: `
                attribute float aAlpha;
                attribute float aSize;
                uniform float uPx;
                varying float vA;
                void main() {
                    vA = aAlpha;
                    gl_PointSize = aSize * uPx;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform vec3 uColor;
                varying float vA;
                void main() {
                    float d = length(gl_PointCoord - vec2(0.5));
                    if (d > 0.5) discard;
                    gl_FragColor = vec4(uColor, smoothstep(0.5, 0.18, d) * vA);
                }
            `,
            transparent: true,
            depthWrite: false,
            depthTest: false
        });
        const pkPoints = new THREE.Points(pkGeo, pkMat);
        pkPoints.renderOrder = 7;
        pkPoints.frustumCulled = false;
        world.add(pkPoints);

        // CPU mirror of the vertex shader (twist + explode), for packets
        const towerPoint = (x, y, z, u, out) => {
            const ang = u * shared.uTwist.value;
            const c = Math.cos(ang), s = Math.sin(ang);
            out[0] = c * x - s * z;
            out[1] = y + bandOf(u) * shared.uExplode.value * BAND_GAP;
            out[2] = s * x + c * z;
            return out;
        };
        const tmpA = [0, 0, 0], tmpB = [0, 0, 0];
        const packetAt = (m, t, out) => {
            const f = Math.min(0.9999, Math.max(0, t)) * (FLOORS - 1);
            const k = Math.floor(f), fr = f - k;
            const i = mullionIdx[m];
            const p0 = plates[k], p1 = plates[k + 1];
            towerPoint(p0.ring[i][0], p0.y, p0.ring[i][1], p0.u, tmpA);
            towerPoint(p1.ring[i][0], p1.y, p1.ring[i][1], p1.u, tmpB);
            out[0] = tmpA[0] + (tmpB[0] - tmpA[0]) * fr;
            out[1] = tmpA[1] + (tmpB[1] - tmpA[1]) * fr;
            out[2] = tmpA[2] + (tmpB[2] - tmpA[2]) * fr;
        };
        const tmpP = [0, 0, 0];
        const updatePackets = (dt, live) => {
            const on = Math.min(1, Math.max(0, (state.build - 0.97) * 30)) * (live ? 1 : 0);
            packets.forEach((pk, p) => {
                pk.t += pk.v * dt;
                if (pk.t > 1) {
                    pk.t = 0;
                    pk.m = Math.floor(Math.random() * mullionIdx.length);
                    pk.v = 0.04 + Math.random() * 0.05;
                }
                for (let j = 0; j < TRAIL; j++) {
                    const t = pk.t - j * 0.012;
                    const idx = p * TRAIL + j;
                    packetAt(pk.m, t, tmpP);
                    pkPos[idx * 3] = tmpP[0];
                    pkPos[idx * 3 + 1] = tmpP[1];
                    pkPos[idx * 3 + 2] = tmpP[2];
                    const edge = Math.min(1, Math.max(0, t / 0.06)) * Math.min(1, Math.max(0, (1 - t) / 0.08));
                    const fall = Math.pow(1 - j / TRAIL, 1.6);
                    pkAlpha[idx] = on * edge * fall * 0.95;
                    pkSize[idx] = 4.6 * (1 - (j / TRAIL) * 0.55);
                }
            });
            pkGeo.attributes.position.needsUpdate = true;
            pkGeo.attributes.aAlpha.needsUpdate = true;
            pkGeo.attributes.aSize.needsUpdate = true;
        };

        /* — Level labels, projected from 3D onto the sheet — */
        const tags = $$('.bp-tag').map((el) => ({ el, level: Number(el.dataset.level) }));
        const v3 = new THREE.Vector3();
        let stageW = 1, stageH = 1, viewH = 120;
        const updateTags = () => {
            if (!tags.length || tags[0].el.offsetParent === null) return;
            const ppu = (stageH / viewH) * camera.zoom; // pixels per world unit
            tags.forEach(({ el, level }) => {
                const pl = plates[LEVELS[level]];
                v3.set(0, pl.y + bandOf(pl.u) * shared.uExplode.value * BAND_GAP - 0.4, 0);
                v3.applyMatrix4(world.matrixWorld).project(camera);
                const x = (v3.x * 0.5 + 0.5) * stageW + pl.a * 1.18 * ppu + 10;
                const y = (-v3.y * 0.5 + 0.5) * stageH;
                const shown = Math.min(1, Math.max(0, (state.build - (pl.u * 0.9 + 0.1)) * 7));
                el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
                el.style.opacity = (shown * state.mix * (1 - state.exit * 1.6)).toFixed(3);
            });
        };

        /* — Camera: true axonometric (orthographic) —
           The stage is full-bleed, so placement is pure framing. Two
           framings are fitted per viewport — "loader" (centre stage,
           large) and "hero" (the free band beside the headline, between
           the top rule and the title block) — and blended by state.mix. */
        const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
        const EL = 0.4; // resting camera elevation (radians)
        const topRule = $('.hero-top');
        const block = $('.bp-titleblock');
        // Screen-space extent of the drawing (world units, relative to the
        // target): crown tip above, nearest footprint corner below.
        const yTop = (CROWN_Y + CROWN_SIZE + 1.5 - TARGET_Y) * Math.cos(EL);
        const yBot = (GROUND_Y - TARGET_Y) * Math.cos(EL) - 22 * Math.sin(EL);
        const F = { loader: null, hero: null };

        const fit = (bandTop, bandBot, cxFrac, availW, minVh) => {
            const band = Math.max(80, bandBot - bandTop);
            const vh = Math.max(
                stageH * (yTop - yBot) / band,
                44 * stageH / Math.max(1, availW), // tower stays inside its width
                minVh
            );
            return { vh, cx: cxFrac, mid: (bandTop + bandBot) / 2 };
        };
        const frame = () => {
            stageW = Math.max(1, stage.clientWidth);
            stageH = Math.max(1, stage.clientHeight);
            renderer.setSize(stageW, stageH, false);
            const W = stageW, H = stageH;
            const phone = window.innerWidth < 761;
            const tablet = !phone && window.innerWidth < 1024;
            const vh100 = window.innerHeight;

            if (phone) {
                const top = 152, h = vh100 * 0.54;
                F.hero = fit(top + h * 0.06, top + h * 0.94, 0.78, W * 0.92, 0);
                F.loader = fit(vh100 * 0.14, vh100 * 0.64, 0.5, W * 0.86, 0);
            } else {
                let bandTop = H * 0.06, bandBot = H * 0.94;
                if (topRule && block && block.offsetParent) {
                    bandTop = topRule.offsetTop + topRule.offsetHeight + 30;
                    bandBot = block.offsetTop - 26;
                }
                F.hero = fit(bandTop, bandBot, tablet ? 0.74 : 0.69, W * (tablet ? 0.56 : 0.54), 118);
                F.loader = fit(vh100 * 0.13, vh100 * 0.8, 0.5, W * 0.8, 0);
            }
        };
        const applyFrame = () => {
            const m = state.mix;
            const a = F.loader, b = F.hero;
            viewH = a.vh + (b.vh - a.vh) * m;
            const cx = a.cx + (b.cx - a.cx) * m;
            const mid = a.mid + (b.mid - a.mid) * m;
            const viewW = viewH * (stageW / stageH);
            camera.left = -cx * viewW;
            camera.right = camera.left + viewW;
            camera.top = (yTop + yBot) / 2 + (mid * viewH) / stageH;
            camera.bottom = camera.top - viewH;
        };
        // While the tower is the loader (mix < 1) the camera craned: it
        // starts low and close on the foundations and rises with the build.
        const aimCamera = () => {
            const az = Math.PI / 4;
            const b = Math.min(1, state.build);
            const crane = (1 - state.mix) * Math.pow(1 - b, 1.6);
            const el = EL - pointer.y * 0.08 + state.exit * 0.1 - crane * 0.22;
            // Aim so the ground stays put on screen while the zoom eases out:
            // close on the foundations first, the view widening as it rises.
            // (Ortho zoom scales about the frustum centre c, so solve
            //  (c − (G − ty)·cos el)·zoom = c − (G − T)·cos EL for ty.)
            const zoomIn = 1 + crane * 0.4;
            const c = (camera.top + camera.bottom) / 2;
            const ty = GROUND_Y - (c - (c - (GROUND_Y - TARGET_Y) * Math.cos(EL)) / zoomIn) / Math.cos(el);
            camera.position.set(
                CAM_D * Math.cos(el) * Math.sin(az),
                ty + CAM_D * Math.sin(el),
                CAM_D * Math.cos(el) * Math.cos(az)
            );
            camera.lookAt(0, ty, 0);
            camera.zoom = (1 - state.exit * 0.12) * zoomIn;
            camera.updateProjectionMatrix();
        };

        // Screen metrics of the build (stage px) for the loader's dimension line
        const metrics = { x: 0, ground: 0, top: 0 };
        const measure = () => {
            const ppu = (stageH / viewH) * camera.zoom;
            v3.set(0, GROUND_Y, 0).applyMatrix4(world.matrixWorld).project(camera);
            metrics.x = (v3.x * 0.5 + 0.5) * stageW + 21 * ppu;
            metrics.ground = (-v3.y * 0.5 + 0.5) * stageH;
            const built = Math.min(1, Math.max(0, (state.build - 0.05) / 0.9));
            v3.set(0, TOP_Y * built, 0).applyMatrix4(world.matrixWorld).project(camera);
            metrics.top = (-v3.y * 0.5 + 0.5) * stageH;
        };

        /* — Loop: only while the hero is on screen — */
        let running = false, raf = null, last = 0, time = 0, inView = true;
        const shadowMat = shadow.material;

        const draw = (dt) => {
            const live = !reduced;
            if (live) {
                time += dt;
                const k = 1 - Math.exp(-dt * 3.2); // frame-rate independent ease
                pointer.x += (pointer.tx - pointer.x) * k;
                pointer.y += (pointer.ty - pointer.y) * k;
            }
            shared.uBuild.value = state.build;
            shared.uExplode.value = state.exit;
            shared.uTwist.value = 1.5 + (live ? Math.sin(time * 0.35) * 0.14 : 0) + pointer.x * 0.4 + state.exit * 1.2;
            world.rotation.y = -0.35 + time * 0.07 + pointer.x * 0.3 + state.exit * 0.9 + state.spin;

            // Crown: keeps morphing through its knots; ignites (with a small
            // overshoot) as the last floors land.
            crown.update(dt, live);
            const ig = Math.min(1, Math.max(0, (state.build - 0.88) / 0.12));
            const back = ig === 0 ? 0 : 1 + 2.2 * Math.pow(ig - 1, 3) + 1.2 * Math.pow(ig - 1, 2);
            crown.mesh.scale.setScalar(Math.max(0.001, reduced ? 1 : back));
            crown.mesh.position.y = CROWN_Y + 2 * state.exit * BAND_GAP;
            // Emblem, not propeller: it faces the camera (undoing the tower's
            // turn), sways ±30° so it reads in 3D, and turns in its own plane.
            crown.mesh.rotation.order = 'YXZ';
            crown.mesh.rotation.y = Math.PI / 4 - world.rotation.y + Math.sin(time * 0.35) * 0.5;
            crown.mesh.rotation.x = -EL * 0.85 + Math.sin(time * 0.27) * 0.12;
            crown.mesh.rotation.z = time * 0.16;
            shadowMat.opacity = Math.min(1, state.build * 3);

            applyFrame();
            aimCamera();
            world.updateMatrixWorld();
            if (state.mix < 1) measure();
            updatePackets(dt, live);
            updateTags();
            renderer.render(scene, camera);
        };
        const tick = (now) => {
            raf = running ? requestAnimationFrame(tick) : null;
            const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
            last = now;
            draw(dt);
        };
        const setRunning = () => {
            const want = inView && !document.hidden && !reduced;
            if (want && !running) {
                running = true;
                last = 0;
                raf = requestAnimationFrame(tick);
            } else if (!want && running) {
                running = false;
                if (raf) cancelAnimationFrame(raf);
                raf = null;
            }
        };

        new IntersectionObserver((entries) => {
            inView = entries[0].isIntersecting;
            setRunning();
        }).observe(hero);
        document.addEventListener('visibilitychange', setRunning);

        let resizeT = null;
        const onResize = () => {
            clearTimeout(resizeT);
            resizeT = setTimeout(() => { frame(); if (!running) draw(0); }, 60);
        };
        if (window.ResizeObserver) new ResizeObserver(onResize).observe(stage);
        else window.addEventListener('resize', onResize);

        window.addEventListener('pointermove', (e) => {
            if (!running || e.pointerType !== 'mouse') return;
            pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
            pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
        }, { passive: true });

        frame();
        draw(0);
        setRunning();
        canvas.__bp = { state, draw, frame, pointer }; // debug handle

        return { stage, metrics, redraw: () => { if (!running) draw(0); } };
    })();

    /* ─────────────────────────────────────────────────────────
       3. Entrance — conducted by js/loader.js
       Easing grammar shared with the loader: entrances expo.out,
       transitions power4.inOut.
       ───────────────────────────────────────────────────────── */
    const compose = () => {
        if (reduced || !hasGsap) return;
        // Hold the loader's full-strength tower until the handoff fades
        // it to its resting opacity (phones and tablets draw it faintly).
        if (Tower) gsap.set(Tower.stage, { opacity: 1 });
        // (grid, frame and registration marks were drawn by the loader)
        gsap.set($$('.bp-edge, .hero-scroll > *'), { opacity: 0 });
        gsap.set($('.bp-kicker'), { opacity: 0, y: 14 });
        gsap.set($$('.cht-word'), { yPercent: 115, rotateZ: 2.5 });
        gsap.set($$('.cht-serif-line .cht-word'), { skewY: 4 });
        gsap.set($('.bp-dim-rule'), { scaleX: 0 });
        gsap.set($('.bp-dim-label'), { opacity: 0, y: 6 });
        gsap.set($$('.hero-top > *'), { y: -14, opacity: 0 });
        gsap.set($('.hero-lede'), { y: 18, opacity: 0 });
        gsap.set($$('.hero-cta-row > *'), { y: 16, opacity: 0 });
        gsap.set($('.bp-titleblock'), { clipPath: 'inset(0% 0% 100% 0%)' });
        gsap.set($$('.tb-head > *, .tb-cell'), { opacity: 0, y: 8 });
    };

    const enter = (tl, at = 0) => {
        if (reduced || !hasGsap) { state.build = 1; state.entered = true; return tl; }
        state.entered = true;
        tl.to($$('.cht-word'), { yPercent: 0, rotateZ: 0, skewY: 0, duration: 1.5, stagger: 0.11 }, at + 0.05);
        tl.to($('.bp-kicker'), { opacity: 1, y: 0, duration: 1 }, at + 0.1);
        if (state.build < 1) tl.to(state, { build: 1, duration: 2.6, ease: 'power1.inOut' }, at + 0.15);
        tl.to($$('.hero-top > *'), { y: 0, opacity: 1, duration: 0.9, stagger: 0.06 }, at + 0.7);
        tl.to($('.bp-dim-rule'), { scaleX: 1, duration: 1.1, ease: 'power4.inOut' }, at + 0.8);
        tl.to($('.bp-dim-label'), { opacity: 1, y: 0, duration: 0.8 }, at + 1.25);
        tl.to($('.hero-lede'), { y: 0, opacity: 1, duration: 1 }, at + 0.9);
        tl.to($$('.hero-cta-row > *'), { y: 0, opacity: 1, duration: 0.8, stagger: 0.08 }, at + 1);
        tl.to($('.bp-titleblock'), { clipPath: 'inset(0% 0% 0% 0%)', duration: 1, ease: 'power4.inOut' }, at + 1.05);
        tl.to($$('.tb-head > *, .tb-cell'), { opacity: 1, y: 0, duration: 0.7, stagger: 0.045 }, at + 1.3);
        tl.to($$('.bp-edge, .hero-scroll > *'), { opacity: 1, duration: 0.9, ease: 'power2.out' }, at + 1.5);
        return tl;
    };

    // The loader drives the build and turn, then hands the tower over:
    // the camera framing glides from centre stage to the hero band.
    const handoff = (tl, at = 0) => {
        if (reduced || !hasGsap) { state.mix = 1; return tl; }
        tl.to(state, { mix: 1, duration: 1.6, ease: 'power3.inOut' }, at);
        if (Tower) {
            const o = parseFloat(getComputedStyle(hero).getPropertyValue('--stage-o')) || 1;
            tl.to(Tower.stage, { opacity: o, duration: 1.4, ease: 'power2.inOut', clearProps: 'opacity' }, at + 0.1);
        }
        return tl;
    };

    window.HeroBlueprint = {
        compose,
        enter,
        handoff,
        setBuild: (v) => { state.build = Math.max(state.build, Math.min(1, v)); },
        setSpin: (v) => { state.spin = v; },
        metrics: () => (Tower ? Tower.metrics : null),
        hasTower: () => !!Tower
    };

    // Safety net: if the loader never conducts the entrance, finish anyway.
    setTimeout(() => {
        if (state.entered) return;
        state.entered = true;
        document.body.classList.remove('loading');
        if (hasGsap) gsap.to(state, { build: 1, mix: 1, spin: 0, duration: 1.6, ease: 'power2.inOut' });
        else { state.build = 1; state.mix = 1; state.spin = 0; }
    }, 14000);

    /* ─────────────────────────────────────────────────────────
       4. Exit — the sheet lifts off the drafting table
       ───────────────────────────────────────────────────────── */
    if (!hasGsap || reduced) return;

    const exitTl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
            trigger: hero,
            start: 'top top',
            end: 'bottom top',
            scrub: true,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
                state.exit = self.progress;
                window.__bgHold = self.progress < 0.002;
                if (Tower) Tower.redraw();
            }
        }
    });
    exitTl
        .fromTo(hero,
            { clipPath: 'inset(0px 0px 0px 0px round 0px)' },
            {
                clipPath: () => {
                    const sx = Math.round(window.innerWidth * 0.035);
                    const sb = Math.round(window.innerHeight * 0.16);
                    return 'inset(0px ' + sx + 'px ' + sb + 'px ' + sx + 'px round 28px)';
                },
                duration: 1
            }, 0)
        .to($('.hero-top'), { y: 70, opacity: 0, duration: 0.45 }, 0)
        .to($('.hero-content'), { yPercent: 14, opacity: 0, duration: 0.8 }, 0)
        .to($('.bp-titleblock'), { y: 60, opacity: 0, duration: 0.6 }, 0)
        .to($('.hero-scroll'), { opacity: 0, duration: 0.2 }, 0)
        .to($('.bp-stage'), { yPercent: 20, duration: 1 }, 0);
})();
