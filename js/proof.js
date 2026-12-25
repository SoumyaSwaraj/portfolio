/* ============================================================
   Platform engineering — motion
   1. Flow: a live architecture drawn in gold line on the dark.
      Requests stream from ingress through a load balancer into
      three availability zones (three instances each), merge into a
      data stream that buffers bursts, and land in storage.
      Instances glow as work passes over them. Built lazily, drawn
      only while on screen, no per-frame allocations.
   2. Two scenarios, each how a well-built event-driven platform
      actually behaves:
      · Traffic spike — ingress surges 5×; every zone scales out
        (new instances rise), the stream absorbs the burst while
        consumers drain it, storage adds capacity; when it passes,
        everything scales back in. Nothing is dropped.
      · Zone outage — one zone goes dark; traffic already bound for
        it reroutes to the healthy zones, which scale out to cover;
        the failed zone is replaced and rejoins. Nothing is dropped.
      A four-step status narrates each phase.
   3. The self-healing data-pipeline panel cycles on its own.
   4. Entrance (once): headline rises, panels open, numbers count.
   ============================================================ */
(() => {
    'use strict';

    const section = document.getElementById('hero-cover-section');
    if (!section || !section.classList.contains('proof')) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasGsap = !!(window.gsap && window.ScrollTrigger);
    const canvas = section.querySelector('.proof-canvas');
    const sim = section.querySelector('.proof-sim');
    const simBtns = Array.from(section.querySelectorAll('.ps-btn'));
    const simBars = Array.from(section.querySelectorAll('.ps-bar span'));
    const simText = section.querySelector('.ps-text');
    const steps = Array.from(section.querySelectorAll('.pf-loop li'));
    const marks = Array.from(section.querySelectorAll('.pf-mark'));

    /* ─── 1. Flow scene ─── */
    const buildFlow = () => {
        if (typeof THREE === 'undefined' || !canvas) return null;
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
        } catch (e) {
            return null;
        }
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));

        const BG = 0x060908;
        const GOLD = new THREE.Color(0xc9a86b);
        const GOLD_HI = new THREE.Color(0xf0d49a);
        const CREAM = new THREE.Color(0xf6ead0);
        const RED = new THREE.Color(0xe0795a);
        const AMBER = new THREE.Color(0xe8b04a);
        const GREEN = new THREE.Color(0x6acb8f);
        const INK = 0x0b100f;
        const V = (x, y, z) => new THREE.Vector3(x, y, z);
        const clamp01 = (v) => Math.min(1, Math.max(0, v));
        const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

        const scene = new THREE.Scene();
        scene.fog = new THREE.Fog(BG, 34, 78);
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
        const root = new THREE.Group();
        scene.add(root);

        const lineMat = (color, opacity) => new THREE.LineBasicMaterial({
            color: color.clone ? color.clone() : color, transparent: true, opacity, depthWrite: false
        });

        /* Ground grid */
        (() => {
            const g = [];
            for (let x = -40; x <= 40; x += 2) g.push(x, 0, -24, x, 0, 24);
            for (let z = -24; z <= 24; z += 2) g.push(-40, 0, z, 40, 0, z);
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(g, 3));
            root.add(new THREE.LineSegments(geo, lineMat(GOLD, 0.07)));
        })();

        // A dark solid with gold edges; geometry sits on y = 0 so it can grow
        const solid = (geo, x, z, edgeOpacity) => {
            geo.computeBoundingBox();
            geo.translate(0, -geo.boundingBox.min.y, 0);
            const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: INK }));
            mesh.position.set(x, 0, z);
            const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat(GOLD, edgeOpacity));
            mesh.add(edges);
            root.add(mesh);
            return { mesh, edges };
        };
        const dashedRect = (x0, z0, x1, z1, opacity) => {
            const p = [];
            const dash = (ax, az, bx, bz) => {
                const n = Math.floor(Math.hypot(bx - ax, bz - az) / 0.8);
                for (let i = 0; i < n; i += 2) {
                    const t0 = i / n, t1 = Math.min(1, (i + 1) / n);
                    p.push(ax + (bx - ax) * t0, 0.02, az + (bz - az) * t0, ax + (bx - ax) * t1, 0.02, az + (bz - az) * t1);
                }
            };
            dash(x0, z0, x1, z0); dash(x1, z0, x1, z1); dash(x1, z1, x0, z1); dash(x0, z1, x0, z0);
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
            const obj = new THREE.LineSegments(geo, lineMat(GOLD, opacity));
            root.add(obj);
            return obj;
        };

        /* Ingress rings */
        const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.045, 8, 72),
            new THREE.MeshBasicMaterial({ color: GOLD_HI.clone(), transparent: true, opacity: 0.85 }));
        ringA.position.set(-19, 1.3, 0);
        ringA.rotation.y = Math.PI / 2;
        root.add(ringA);
        const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.02, 6, 72),
            new THREE.MeshBasicMaterial({ color: GOLD.clone(), transparent: true, opacity: 0.45 }));
        ringB.position.copy(ringA.position);
        ringB.rotation.y = Math.PI / 2;
        root.add(ringB);

        /* Load balancer */
        solid(new THREE.CylinderGeometry(1.5, 1.5, 1.2, 6), -11, 0, 0.7);

        /* Zones: two rows of three instances — row A always on, row B is
           the autoscaling capacity that rises on demand */
        const LANES = [-6, 0, 6];
        const SERVICE_X = [-1, 2, 5];
        const ROW_Z = [-0.62, 0.62];
        const zones = LANES.map((z) => {
            const outline = dashedRect(-2.8, z - 1.7, 6.8, z + 1.7, 0.32);
            const rows = ROW_Z.map((dz) => SERVICE_X.map((x) => {
                const s = solid(new THREE.BoxGeometry(1.4, 1, 0.95), x, z + dz, 0.55);
                const plate = new THREE.Mesh(
                    new THREE.PlaneGeometry(1.2, 0.8),
                    new THREE.MeshBasicMaterial({ color: GOLD.clone(), transparent: true, opacity: 0.08, depthWrite: false })
                );
                plate.rotation.x = -Math.PI / 2;
                plate.position.y = 1.02;
                s.mesh.add(plate);
                return { ...s, plate, glow: 0 };
            }));
            return {
                z, outline, rows,
                healthy: true,
                state: 'ok',     // ok | fail | replace | healed
                scale: 0,        // 0 → 1: autoscaled row B present
                alive: 1,        // 0 → 1: instances standing (outage / replacement)
                color: GOLD.clone(),
                target: GOLD.clone()
            };
        });

        /* Stream: lanes merge into one buffered conduit */
        const tube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.6, 0.6, 5, 18, 3, true),
            new THREE.MeshBasicMaterial({ color: GOLD.clone(), wireframe: true, transparent: true, opacity: 0.2, depthWrite: false })
        );
        tube.rotation.z = Math.PI / 2;
        tube.position.set(11.8, 1.15, 0);
        root.add(tube);

        /* Storage: three discs, plus two that add capacity on demand */
        const discs = [];
        for (let i = 0; i < 5; i++) {
            const d = solid(new THREE.CylinderGeometry(1.7, 1.7, 0.42, 36), 17.5, 0, 0.6);
            d.mesh.position.y = 0.04 + i * 0.56;
            d.extra = i >= 3;
            discs.push(d);
        }

        /* Lane paths, sampled into lookup tables */
        const LUT_N = 320;
        const lanes = LANES.map((z) => {
            const curve = new THREE.CatmullRomCurve3([
                V(-26, 1.3, 0), V(-19, 1.3, 0), V(-11, 1.3, 0), V(-6.5, 1.25, z * 0.55),
                V(-3, 1.3, z), V(-1, 1.35, z), V(2, 1.35, z), V(5, 1.35, z), V(7.5, 1.3, z * 0.6),
                V(9.4, 1.15, 0), V(14.2, 1.15, 0), V(17.5, 1.45, 0), V(18.2, 1.2, 0)
            ], false, 'centripetal');
            const pts = curve.getSpacedPoints(LUT_N - 1);
            const lut = new Float32Array(LUT_N * 3);
            pts.forEach((p, i) => { lut[i * 3] = p.x; lut[i * 3 + 1] = p.y; lut[i * 3 + 2] = p.z; });
            const tAtX = (x) => {
                for (let i = 1; i < LUT_N; i++) if (lut[i * 3] >= x) return i / (LUT_N - 1);
                return 1;
            };
            return {
                lut,
                serviceT: SERVICE_X.map(tAtX),
                inT: tAtX(-2.4), outT: tAtX(6.4),
                streamIn: tAtX(9.2), streamOut: tAtX(14.4)
            };
        });
        const sample = (lane, t, out, o) => {
            const f = Math.min(0.99999, Math.max(0, t)) * (LUT_N - 1);
            const i = Math.floor(f), fr = f - i;
            const L = lanes[lane].lut;
            out[o] = L[i * 3] + (L[i * 3 + 3] - L[i * 3]) * fr;
            out[o + 1] = L[i * 3 + 1] + (L[i * 3 + 4] - L[i * 3 + 1]) * fr;
            out[o + 2] = L[i * 3 + 2] + (L[i * 3 + 5] - L[i * 3 + 2]) * fr;
        };

        /* Requests: pooled glowing points */
        const MAX = window.innerWidth < 768 ? 420 : 900;
        const pos = new Float32Array(MAX * 3);
        const col = new Float32Array(MAX * 3);
        const alpha = new Float32Array(MAX);
        const req = [];
        for (let i = 0; i < MAX; i++) req.push({ alive: false, lane: 0, from: -1, blend: 1, t: 0, speed: 0, warm: 0, row: 0, fromRow: 0 });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
        geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
        const glowTex = (() => {
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const ctx = c.getContext('2d');
            const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            g.addColorStop(0, 'rgba(255,255,255,1)');
            g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 64, 64);
            return new THREE.CanvasTexture(c);
        })();
        const points = new THREE.Points(geo, new THREE.ShaderMaterial({
            uniforms: { uTex: { value: glowTex }, uSize: { value: 420 }, uPx: { value: renderer.getPixelRatio() } },
            vertexShader: `
                attribute vec3 aColor;
                attribute float aAlpha;
                uniform float uSize;
                uniform float uPx;
                varying vec3 vColor;
                varying float vA;
                void main() {
                    vColor = aColor;
                    vA = aAlpha;
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    gl_PointSize = uSize * uPx / -mv.z;
                    gl_Position = projectionMatrix * mv;
                }
            `,
            fragmentShader: `
                uniform sampler2D uTex;
                varying vec3 vColor;
                varying float vA;
                void main() {
                    vec4 t = texture2D(uTex, gl_PointCoord);
                    gl_FragColor = vec4(vColor, t.a * vA);
                }
            `,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        }));
        points.frustumCulled = false;
        root.add(points);

        /* Platform state the scenarios drive */
        const P = {
            baseRate: window.innerWidth < 768 ? 9 : 16, // requests / second
            load: 1,       // traffic multiple (1 → 5 on a spike)
            flow: 1,       // stream drain speed (drops while it buffers a burst)
            storeExtra: 0  // storage capacity added on demand (0 → 1)
        };
        let spawnAcc = 0;
        const healthyLanes = () => zones.map((z, i) => (z.healthy ? i : -1)).filter((i) => i >= 0);
        const pickRow = (lane) => (zones[lane].scale > 0.5 && Math.random() < 0.5 ? 1 : 0);
        const spawn = () => {
            const open = healthyLanes();
            if (!open.length) return;
            for (let i = 0; i < MAX; i++) {
                const r = req[i];
                if (r.alive) continue;
                r.alive = true;
                r.lane = open[Math.floor(Math.random() * open.length)];
                r.row = pickRow(r.lane);
                r.from = -1;
                r.blend = 1;
                r.t = 0;
                r.speed = 0.1 + Math.random() * 0.045;
                r.warm = clamp01((P.load - 1) / 4);
                return;
            }
        };
        const nearestHealthy = (lane) => {
            const open = healthyLanes().filter((l) => l !== lane);
            if (!open.length) return lane;
            return open[Math.floor(Math.random() * open.length)];
        };

        const tmp = new Float32Array(3), tmp2 = new Float32Array(3);
        const c1 = new THREE.Color();
        let backlog = 0;
        const step = (dt) => {
            spawnAcc += P.baseRate * P.load * dt;
            while (spawnAcc >= 1) { spawn(); spawnAcc -= 1; }

            // zones: colour, autoscaled row, standing instances, glow decay
            const ck = 1 - Math.exp(-dt * 6);
            zones.forEach((z) => {
                z.color.lerp(z.target, ck);
                z.outline.material.color.copy(z.color);
                const failPulse = z.state === 'fail' ? 0.22 + 0.18 * Math.sin(performance.now() / 90) : 0;
                z.rows.forEach((row, ri) => {
                    const h = (ri === 0 ? 1 : z.scale) * z.alive;
                    const e = 1 - Math.pow(1 - clamp01(h), 3);
                    row.forEach((s) => {
                        s.mesh.scale.y = Math.max(0.0001, e);
                        s.mesh.visible = e > 0.01;
                        s.glow *= Math.exp(-dt * 3.2);
                        s.edges.material.color.copy(z.color);
                        // freshly scaled-out instances read cream as they arrive
                        if (ri === 1 && z.scale < 0.98 && z.scale > 0.02) s.edges.material.color.lerp(CREAM, 0.6);
                        s.plate.material.color.copy(z.color);
                        s.plate.material.opacity = 0.07 + Math.min(1, s.glow) * 0.5 + failPulse;
                    });
                });
            });
            discs.forEach((d) => {
                const e = d.extra ? 1 - Math.pow(1 - P.storeExtra, 3) : 1;
                d.mesh.scale.y = Math.max(0.0001, e);
                d.mesh.visible = e > 0.01;
            });

            // requests
            backlog = 0;
            for (let i = 0; i < MAX; i++) {
                const r = req[i];
                const o = i * 3;
                if (!r.alive) { alpha[i] = 0; continue; }
                const L = lanes[r.lane];
                const prevT = r.t;
                const inStream = r.t > L.streamIn && r.t < L.streamOut;
                if (inStream) backlog++;
                r.t += r.speed * dt * (inStream ? P.flow : 1);
                if (r.t >= 1) { r.alive = false; alpha[i] = 0; continue; }

                if (r.from >= 0) {
                    r.blend = Math.min(1, r.blend + dt / 0.55);
                    const b = r.blend * r.blend * (3 - 2 * r.blend);
                    sample(r.from, r.t, tmp, 0);
                    sample(r.lane, r.t, tmp2, 0);
                    pos[o] = tmp[0] + (tmp2[0] - tmp[0]) * b;
                    pos[o + 1] = tmp[1] + (tmp2[1] - tmp[1]) * b + Math.sin(Math.PI * b) * 0.7;
                    pos[o + 2] = tmp[2] + (tmp2[2] - tmp[2]) * b;
                    if (r.blend >= 1) r.from = -1;
                } else {
                    sample(r.lane, r.t, pos, o);
                }
                // inside a zone, work runs over an instance in its row
                const w = smooth(L.inT, L.inT + 0.025, r.t) * (1 - smooth(L.outT - 0.025, L.outT, r.t));
                pos[o + 2] += ROW_Z[r.row] * w;

                for (let s = 0; s < 3; s++) {
                    if (prevT < L.serviceT[s] && r.t >= L.serviceT[s]) zones[r.lane].rows[r.row][s].glow += 0.35;
                }
                const edge = Math.min(1, r.t / 0.04) * Math.min(1, (1 - r.t) / 0.05);
                alpha[i] = edge * 0.95;
                c1.copy(GOLD_HI).lerp(AMBER, r.warm * 0.85);
                if (r.from >= 0) c1.lerp(CREAM, 0.6 * (1 - r.blend));
                col[o] = c1.r; col[o + 1] = c1.g; col[o + 2] = c1.b;
            }
            geo.attributes.position.needsUpdate = true;
            geo.attributes.aColor.needsUpdate = true;
            geo.attributes.aAlpha.needsUpdate = true;

            // the conduit brightens as it holds a backlog
            const fill = clamp01(backlog / 120);
            tube.material.opacity = 0.18 + fill * 0.5;
            tube.material.color.copy(GOLD).lerp(CREAM, fill);

            const spin = 0.6 + (P.load - 1) * 0.5;
            ringA.rotation.x += dt * spin;
            ringB.rotation.x -= dt * spin * 0.6;
            ringA.material.color.copy(GOLD_HI).lerp(AMBER, clamp01((P.load - 1) / 4));
        };

        /* Camera */
        const cam = { el: 0.42, dist: 38, zoomIn: 0 };
        const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
        let W = 1, H = 1, time = 0;
        const resize = () => {
            const stacked = window.innerWidth < 961;
            W = section.clientWidth || 1;
            H = stacked ? Math.min(section.clientHeight || 1, window.innerHeight) : (section.clientHeight || 1);
            renderer.setSize(W, H, false);
            canvas.style.height = H + 'px';
            camera.aspect = W / H;
            const half = Math.tan((camera.fov * Math.PI / 180) / 2);
            cam.dist = Math.min(52, Math.max(24, 20 / (half * Math.max(camera.aspect, 1.2))));
            camera.setViewOffset(W, H, 0, -H * (stacked ? 0.16 : 0.27), W, H);
            camera.updateProjectionMatrix();
        };
        const aim = (dt) => {
            time += dt;
            const k = 1 - Math.exp(-dt * 2.5);
            pointer.x += (pointer.tx - pointer.x) * k;
            pointer.y += (pointer.ty - pointer.y) * k;
            const az = Math.sin(time * 0.07) * 0.14 + pointer.x * 0.16;
            const el = cam.el + pointer.y * 0.05;
            const d = cam.dist * (1 - cam.zoomIn * 0.18);
            camera.position.set(Math.sin(az) * Math.cos(el) * d, 1.2 + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
            camera.lookAt(0.5, 1.2, 0);
        };

        /* Location marks */
        const anchors = {
            ingress: V(-19, 3.3, 0), lb: V(-11, 2.1, 0),
            z0: V(2, 2.3, -6), z1: V(2, 2.3, 0), z2: V(2, 2.3, 6),
            stream: V(11.8, 2.3, 0), store: V(17.5, 3.4, 0)
        };
        const pv = new THREE.Vector3();
        const placeMarks = () => {
            marks.forEach((m) => {
                const a = anchors[m.dataset.at];
                if (!a) return;
                pv.copy(a).project(camera);
                const x = (pv.x * 0.5 + 0.5) * W;
                const y = (-pv.y * 0.5 + 0.5) * H;
                const on = pv.z < 1 && x > 8 && x < W - 8 && y > 8 && y < H - 8;
                m.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
                m.style.opacity = on ? '' : '0';
                const zi = m.dataset.at.charAt(0) === 'z' ? Number(m.dataset.at.slice(1)) : -1;
                if (zi >= 0) {
                    const z = zones[zi];
                    m.classList.toggle('is-fail', z.state === 'fail');
                    m.classList.toggle('is-diag', z.state === 'replace');
                    m.classList.toggle('is-ok', z.state === 'healed');
                    m.classList.toggle('is-scale', z.state === 'ok' && z.scale > 0.1);
                }
                if (m.dataset.at === 'stream') m.classList.toggle('is-scale', backlog > 40);
                if (m.dataset.at === 'store') m.classList.toggle('is-scale', P.storeExtra > 0.1);
            });
        };

        const render = (dt) => {
            step(dt);
            aim(dt);
            placeMarks();
            renderer.render(scene, camera);
        };

        section.addEventListener('pointermove', (e) => {
            const r = section.getBoundingClientRect();
            pointer.tx = (e.clientX - r.left) / r.width * 2 - 1;
            pointer.ty = (e.clientY - r.top) / r.height * 2 - 1;
        });
        section.addEventListener('pointerleave', () => { pointer.tx = 0; pointer.ty = 0; });

        resize();
        if (window.ResizeObserver) new ResizeObserver(resize).observe(section);
        else window.addEventListener('resize', resize);

        if (hasGsap && !reduced) {
            gsap.fromTo(cam, { zoomIn: 0, el: 0.5 }, {
                zoomIn: 1, el: 0.36, ease: 'none',
                scrollTrigger: { trigger: section, start: 'top bottom', end: 'bottom top', scrub: 1.2 }
            });
        }

        const still = () => {
            for (let i = 0; i < 360; i++) step(1 / 60);
            aim(0);
            placeMarks();
            renderer.render(scene, camera);
        };
        if (reduced) still();

        /* Scenario controls */
        const failZone = (i) => {
            const z = zones[i];
            z.healthy = false;
            z.state = 'fail';
            z.target.copy(RED);
            req.forEach((r) => {
                if (r.alive && r.lane === i && r.t < lanes[i].outT) {
                    r.from = i;
                    r.fromRow = r.row;
                    r.lane = nearestHealthy(i);
                    r.row = pickRow(r.lane);
                    r.blend = 0;
                }
            });
        };
        const replacing = (i) => { zones[i].state = 'replace'; zones[i].target.copy(AMBER); };
        const rejoin = (i) => {
            const z = zones[i];
            z.healthy = true;
            z.state = 'healed';
            z.target.copy(GREEN);
            setTimeout(() => { if (z.state === 'healed') { z.state = 'ok'; z.target.copy(GOLD); } }, 1600);
        };

        return { render, still, P, zones, failZone, replacing, rejoin };
    };

    let flow = null;
    let running = false, inView = false, raf = null, last = 0;
    const tick = (now) => {
        raf = running ? requestAnimationFrame(tick) : null;
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
        last = now;
        if (flow) flow.render(dt);
    };
    const setRunning = () => {
        const want = inView && !document.hidden && !!flow && !reduced;
        if (want && !running) { running = true; last = 0; raf = requestAnimationFrame(tick); }
        else if (!want && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = null; }
    };

    new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !flow) {
            flow = buildFlow();
            if (!flow) section.classList.add('pf-no3d');
            else canvas.__flow = flow; // debug handle
            setRunning();
        }
    }, { rootMargin: '400px 0px' }).observe(section);
    new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        setRunning();
        setIdle();
    }).observe(section);
    document.addEventListener('visibilitychange', () => { setRunning(); setIdle(); });

    /* ─── 2. Scenarios ─── */
    const SCENARIOS = {
        spike: {
            steps: [
                'Traffic surges to 5× normal',
                'Every zone scales out',
                'The stream buffers the burst',
                'Capacity scales back in'
            ],
            play: (tl, f) => {
                const zs = f.zones;
                tl.to(f.P, { load: 5, duration: 0.6, ease: 'power2.out' }, 0)
                  .to(zs, { scale: 1, duration: 1, stagger: 0.15, ease: 'power3.out' }, 0.9)
                  .to(f.P, { flow: 0.35, duration: 0.5, ease: 'power2.out' }, 1.9)
                  .to(f.P, { storeExtra: 1, duration: 0.9, ease: 'power3.out' }, 2.1)
                  .to(f.P, { load: 1, duration: 1.3, ease: 'power2.inOut' }, 3.7)
                  .to(f.P, { flow: 1, duration: 1.1, ease: 'power2.inOut' }, 4.3)
                  .to(zs, { scale: 0, duration: 1, stagger: 0.12, ease: 'power2.inOut' }, 5)
                  .to(f.P, { storeExtra: 0, duration: 1, ease: 'power2.inOut' }, 5.2);
            },
            marks: [0, 0.9, 1.9, 5]
        },
        outage: {
            steps: [
                'Zone B goes offline',
                'Traffic reroutes to zones A and C',
                'A and C scale out to cover',
                'Zone B is replaced and rejoins'
            ],
            play: (tl, f) => {
                const zs = f.zones;
                tl.call(() => f.failZone(1), null, 0)
                  .to(zs[1], { alive: 0.3, duration: 0.5, ease: 'power2.in' }, 0)
                  .to([zs[0], zs[2]], { scale: 1, duration: 1, stagger: 0.12, ease: 'power3.out' }, 1.3)
                  .call(() => f.replacing(1), null, 3)
                  .to(zs[1], { alive: 0, duration: 0.4, ease: 'power2.in' }, 3)
                  .to(zs[1], { alive: 1, duration: 1, ease: 'power3.out' }, 3.5)
                  .call(() => f.rejoin(1), null, 4.4)
                  .to([zs[0], zs[2]], { scale: 0, duration: 1, stagger: 0.1, ease: 'power2.inOut' }, 4.9);
            },
            marks: [0, 0.5, 1.3, 3]
        }
    };

    let simRunning = false;
    const idleText = simText ? simText.textContent : '';
    const setBars = (n) => simBars.forEach((b, i) => b.classList.toggle('is-on', i < n));
    const runScenario = (key, btn) => {
        const sc = SCENARIOS[key];
        if (!sc || simRunning) return;
        simRunning = true;
        simBtns.forEach((b) => { b.disabled = b !== btn; });
        btn.classList.add('is-running');
        sim.classList.remove('is-done');
        sim.classList.add('is-running');

        const show = (i) => {
            setBars(i + 1);
            if (simText) simText.textContent = String(i + 1).padStart(2, '0') + ' / 04 — ' + sc.steps[i];
        };
        const finish = () => {
            sim.classList.remove('is-running');
            sim.classList.add('is-done');
            if (simText) simText.textContent = 'Handled — 0 requests dropped';
            btn.classList.remove('is-running');
            simBtns.forEach((b) => { b.disabled = false; });
            simRunning = false;
            setTimeout(() => {
                if (simRunning) return;
                sim.classList.remove('is-done');
                setBars(0);
                if (simText) simText.textContent = idleText;
            }, 3200);
        };

        if (!hasGsap) { show(3); finish(); return; }
        const tl = gsap.timeline({ onComplete: finish });
        sc.marks.forEach((t, i) => tl.call(() => show(i), null, t));
        if (flow && !reduced) sc.play(tl, flow);
        else tl.to({}, { duration: 2 }, 0);
        if (flow && reduced) tl.eventCallback('onUpdate', () => flow.still());
        tl.to({}, { duration: 0.6 }); // let the last phase settle before "handled"
    };
    simBtns.forEach((b) => b.addEventListener('click', () => runScenario(b.dataset.sim, b)));

    /* ─── 3. Self-healing data pipelines (independent loop) ─── */
    const light = (on) => {
        steps.forEach((s, j) => {
            s.classList.toggle('is-on', j === on);
            s.classList.toggle('is-done', j < on || on === steps.length);
        });
    };
    let idleTimer = null, idleAt = 0;
    const idleStep = () => {
        light(idleAt);
        idleAt = idleAt >= steps.length ? 0 : idleAt + 1;
        idleTimer = setTimeout(idleStep, idleAt === 0 ? 2200 : 1500);
    };
    function setIdle() {
        const want = inView && !document.hidden && !reduced;
        if (want && !idleTimer) idleStep();
        else if (!want && idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    }
    if (reduced) light(steps.length);

    /* ─── 4. Entrance ─── */
    if (!hasGsap || reduced) return;

    const countUp = (el) => {
        const raw = el.dataset.to || '0';
        const to = parseFloat(raw);
        const dec = (raw.split('.')[1] || '').length;
        const o = { v: 0 };
        el.textContent = (0).toFixed(dec);
        gsap.to(o, { v: to, duration: 1.8, ease: 'power3.out', onUpdate: () => { el.textContent = o.v.toFixed(dec); } });
    };

    const lines = section.querySelectorAll('.pt-in');
    const panels = section.querySelectorAll('.pf-panel');
    gsap.set(lines, { yPercent: 110 });
    gsap.set(section.querySelectorAll('.proof-eyebrow, .proof-desc, .proof-sim'), { opacity: 0, y: 14 });
    gsap.set(panels, { clipPath: 'inset(50% 0% 50% 0% round 12px)', opacity: 0 });

    gsap.timeline({
        defaults: { ease: 'expo.out' },
        scrollTrigger: { trigger: section, start: 'top 65%', once: true }
    })
        .to(section.querySelector('.proof-eyebrow'), { opacity: 1, y: 0, duration: 0.9 }, 0)
        .to(lines, { yPercent: 0, duration: 1.3, stagger: 0.1 }, 0.1)
        .to(section.querySelectorAll('.proof-desc, .proof-sim'), { opacity: 1, y: 0, duration: 1, stagger: 0.1 }, 0.5)
        .to(panels, {
            clipPath: 'inset(0% 0% 0% 0% round 12px)', opacity: 1,
            duration: 1.2, stagger: 0.12, ease: 'expo.inOut'
        }, 0.35)
        .add(() => section.querySelectorAll('.pf-num').forEach(countUp), 0.8);
})();
