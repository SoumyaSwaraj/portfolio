/* ============================================================
   04 · Track record — the massing model
   One white building per launch on a paper site plan, drawn with
   ink edges and floor lines, casting soft shadows onto the sheet.
   Height is audience on a log scale. As each entry in the list is
   read, every launch up to it rises in the order it happened; the
   one being read warms in colour, carries a metric tag, and the
   camera leans toward it. The gaming network rises to 15K members
   and then its top floors give way — the collapse in its story.

   Performance: built lazily, drawn only while on screen, and the
   shadow map re-renders only while something grows or falls.
   Reduced motion: the finished model, still.
   ============================================================ */
(() => {
    'use strict';

    const section = document.getElementById('record');
    if (!section || !section.classList.contains('record')) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasGsap = !!(window.gsap && window.ScrollTrigger);
    const stage = section.querySelector('.rec-stage');
    const canvas = section.querySelector('.rec-canvas');
    const items = Array.from(section.querySelectorAll('.rec-item'));
    const tag = section.querySelector('.rec-tag');
    const tagNum = tag && tag.querySelector('.rt-num');
    const tagUnit = tag && tag.querySelector('.rt-unit');
    if (!stage || !canvas || !items.length) return;

    if (reduced) section.classList.add('rec-static');

    // Launches in list order. Floors ≈ audience on a log scale.
    const DATA = [
        { x: -8.5, z: -5.2, w: 2.6, d: 2.2, floors: 12, num: '30K', unit: 'gamers' },
        { x: -3.0, z: -6.6, w: 2.8, d: 2.6, floors: 11, collapse: 4, num: '15K', unit: 'members' },
        { x: -9.2, z: 1.2, w: 2.3, d: 2.3, floors: 3, num: '~100', unit: 'sites' },
        { x: -3.2, z: 0.2, w: 3.0, d: 2.6, floors: 12, num: '30K', unit: 'students' },
        { x: 2.6, z: -5.6, w: 2.4, d: 2.4, floors: 10, num: '10K+', unit: 'users' },
        { x: 3.2, z: 1.2, w: 3.4, d: 3.2, floors: 24, num: '15M', unit: 'organic hits' },
        { x: 8.8, z: -4.2, w: 3.0, d: 2.8, floors: 18, num: '800K+', unit: 'users' },
        { x: 8.6, z: 2.8, w: 2.2, d: 2.2, floors: 6, twin: { dx: 2.7, dz: 1.5 }, num: '2', unit: 'universities' },
        { x: -6.2, z: 6.2, w: 2.6, d: 2.4, floors: 13, num: '50K', unit: 'reads' }
    ];
    const FH = 0.42; // floor height

    const build = () => {
        if (typeof THREE === 'undefined') return null;
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
        } catch (e) {
            return null;
        }
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.shadowMap.autoUpdate = false;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 300);

        /* Light: a soft sky and a low warm sun for long model shadows */
        scene.add(new THREE.HemisphereLight(0xfffdf7, 0xe4dac7, 0.95));
        const sun = new THREE.DirectionalLight(0xfff3df, 1.15);
        sun.position.set(-13, 22, 12);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 70 });
        sun.shadow.bias = -0.0004;
        sun.shadow.normalBias = 0.02;
        scene.add(sun);

        /* Site: shadows land on the paper itself */
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.16 }));
        ground.rotation.x = -Math.PI / 2;
        ground.receiveShadow = true;
        scene.add(ground);

        const inkLine = (opacity) => new THREE.LineBasicMaterial({ color: 0x141c1a, transparent: true, opacity, depthWrite: false });
        (() => {
            const g = [];
            for (let v = -16; v <= 16; v += 2) { g.push(-16, 0.005, v, 16, 0.005, v); g.push(v, 0.005, -16, v, 0.005, 16); }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(g, 3));
            scene.add(new THREE.LineSegments(geo, inkLine(0.05)));
        })();
        const plot = (x, z, w, d) => {
            const hw = w / 2 + 0.45, hd = d / 2 + 0.45, y = 0.012;
            const p = [x - hw, y, z - hd, x + hw, y, z - hd, x + hw, y, z - hd, x + hw, y, z + hd,
                x + hw, y, z + hd, x - hw, y, z + hd, x - hw, y, z + hd, x - hw, y, z - hd];
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
            scene.add(new THREE.LineSegments(geo, inkLine(0.26)));
        };

        /* Buildings: setback sections, each a clay box with ink edges and floor lines */
        const WHITE = new THREE.Color('#f7f3ea');
        const WARM = new THREE.Color('#ecd6a8');
        const INK = new THREE.Color('#141c1a');
        const RUST = new THREE.Color('#8a6a30');

        const makeSection = (w, d, floors, y0, mat, edgeMat, ringMat) => {
            const h = floors * FH;
            const geo = new THREE.BoxGeometry(w, h, d);
            geo.translate(0, h / 2, 0); // grow from the base
            const mesh = new THREE.Mesh(geo, mat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.position.y = y0;
            mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
            if (floors > 1) {
                const r = [], hw = w / 2 + 0.004, hd = d / 2 + 0.004;
                for (let f = 1; f < floors; f++) {
                    const y = f * FH;
                    r.push(-hw, y, -hd, hw, y, -hd, hw, y, -hd, hw, y, hd, hw, y, hd, -hw, y, hd, -hw, y, hd, -hw, y, -hd);
                }
                const rg = new THREE.BufferGeometry();
                rg.setAttribute('position', new THREE.Float32BufferAttribute(r, 3));
                mesh.add(new THREE.LineSegments(rg, ringMat));
            }
            mesh.scale.y = 0.0001;
            mesh.visible = false;
            return { mesh, h, floors, w, d };
        };
        const splitFloors = (f) => (f <= 6 ? [f] : f <= 14 ? [Math.ceil(f * 0.62), f - Math.ceil(f * 0.62)] : [Math.ceil(f * 0.48), Math.ceil(f * 0.3), f - Math.ceil(f * 0.48) - Math.ceil(f * 0.3)]);

        const buildings = DATA.map((b) => {
            const group = new THREE.Group();
            group.position.set(b.x, 0, b.z);
            scene.add(group);
            const mat = new THREE.MeshStandardMaterial({ color: WHITE.clone(), roughness: 0.92, metalness: 0 });
            const edgeMat = new THREE.LineBasicMaterial({ color: INK.clone(), transparent: true, opacity: 0.55 });
            const ringMat = new THREE.LineBasicMaterial({ color: INK.clone(), transparent: true, opacity: 0.16 });
            const plan = b.collapse ? [b.floors - b.collapse, b.collapse] : splitFloors(b.floors);
            const sections = [];
            let y = 0, w = b.w, d = b.d;
            plan.forEach((f, i) => {
                if (i > 0 && !b.collapse) { w *= 0.78; d *= 0.78; }
                if (i > 0 && b.collapse) { w *= 0.92; d *= 0.92; }
                const s = makeSection(w, d, f, y, mat, edgeMat, ringMat);
                group.add(s.mesh);
                sections.push(s);
                y += s.h;
            });
            if (b.twin) {
                const s = makeSection(b.w, b.d, b.floors, 0, mat, edgeMat, ringMat);
                s.mesh.position.x = b.twin.dx;
                s.mesh.position.z = b.twin.dz;
                s.twin = true;
                group.add(s.mesh);
                sections.push(s);
                plot(b.x + b.twin.dx, b.z + b.twin.dz, b.w, b.d);
            }
            plot(b.x, b.z, b.w, b.d);
            return {
                ...b, group, mat, edgeMat, sections,
                height: y,
                grow: 0, heat: 0, queued: false, collapsed: false, debris: null
            };
        });

        const applyGrowth = (b) => {
            const stack = b.sections.filter((s) => !s.twin);
            const n = stack.length;
            stack.forEach((s, i) => {
                if (s.gone) return;
                const k = Math.min(1, Math.max(0, b.grow * n - i));
                const e = 1 - Math.pow(1 - k, 3);
                s.mesh.scale.y = Math.max(0.0001, e);
                s.mesh.visible = e > 0.001;
            });
            b.sections.filter((s) => s.twin).forEach((s) => {
                const e = 1 - Math.pow(1 - b.grow, 3);
                s.mesh.scale.y = Math.max(0.0001, e);
                s.mesh.visible = e > 0.001;
            });
        };

        /* The collapse: the top floors shake, then fall apart */
        const G = -26;
        const breakApart = (b) => {
            const top = b.sections[b.sections.length - 1];
            top.gone = true;
            top.mesh.visible = false;
            const pieces = [];
            const cols = 3, rows = 2, lay = 2;
            const pw = top.w / cols, pd = top.d / rows, ph = top.h / lay;
            for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) for (let k = 0; k < lay; k++) {
                const geo = new THREE.BoxGeometry(pw * 0.94, ph * 0.94, pd * 0.94);
                const m = new THREE.Mesh(geo, b.mat);
                m.castShadow = true;
                m.receiveShadow = true;
                m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), b.edgeMat));
                const lx = -top.w / 2 + pw * (i + 0.5);
                const lz = -top.d / 2 + pd * (j + 0.5);
                m.position.set(b.x + lx, top.mesh.position.y + ph * (k + 0.5), b.z + lz);
                scene.add(m);
                pieces.push({
                    m, hh: ph * 0.47,
                    v: new THREE.Vector3(lx * 2.2 + (Math.random() - 0.5) * 2.4, 1.5 + Math.random() * 2.5, lz * 2.2 + (Math.random() - 0.5) * 2.4),
                    w: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6),
                    rest: false
                });
            }
            b.debris = pieces;
            b.collapsed = true;
        };
        const stepDebris = (b, dt) => {
            let moving = false;
            b.debris.forEach((p) => {
                if (p.rest) return;
                p.v.y += G * dt;
                p.m.position.addScaledVector(p.v, dt);
                p.m.rotation.x += p.w.x * dt;
                p.m.rotation.y += p.w.y * dt;
                p.m.rotation.z += p.w.z * dt;
                if (p.m.position.y < p.hh) {
                    p.m.position.y = p.hh;
                    p.v.y *= -0.28;
                    p.v.x *= 0.55; p.v.z *= 0.55;
                    p.w.multiplyScalar(0.5);
                    if (Math.abs(p.v.y) < 0.6) {
                        p.v.set(0, 0, 0);
                        // settle flat-ish on the paper
                        p.m.rotation.x = Math.round(p.m.rotation.x / (Math.PI / 2)) * (Math.PI / 2);
                        p.m.rotation.z = Math.round(p.m.rotation.z / (Math.PI / 2)) * (Math.PI / 2);
                        p.rest = true;
                    }
                }
                moving = moving || !p.rest;
            });
            return moving;
        };

        /* Camera: orbits slowly, leans toward the launch being read */
        const CITY = new THREE.Vector3(1, 2.2, -0.5);
        const look = CITY.clone(), lookT = CITY.clone();
        const cam = { dist: 48, distT: 48 };
        const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
        let W = 1, H = 1, time = 0, baseDist = 48;
        const resize = () => {
            W = stage.clientWidth || 1;
            H = stage.clientHeight || 1;
            renderer.setSize(W, H, false);
            camera.aspect = W / H;
            camera.updateProjectionMatrix();
            const half = Math.tan((camera.fov * Math.PI / 180) / 2);
            baseDist = 16 / (half * Math.min(1, camera.aspect));
            cam.distT = baseDist * (active >= 0 ? 0.94 : 1);
        };

        let active = -1;
        let shake = 0;
        const v = new THREE.Vector3();
        let tagX = 0, tagY = 0, tagInit = false;

        const render = (dt) => {
            time += dt;
            const k = 1 - Math.exp(-dt * 2.4);
            pointer.x += (pointer.tx - pointer.x) * k;
            pointer.y += (pointer.ty - pointer.y) * k;
            look.lerp(lookT, reduced ? 1 : k);
            cam.dist += (cam.distT - cam.dist) * (reduced ? 1 : k);

            const az = -0.62 + (reduced ? 0 : time * 0.035) + pointer.x * 0.14;
            const el = 0.6 + pointer.y * 0.05;
            camera.position.set(
                look.x + Math.sin(az) * Math.cos(el) * cam.dist,
                look.y + Math.sin(el) * cam.dist,
                look.z + Math.cos(az) * Math.cos(el) * cam.dist
            );
            camera.lookAt(look);

            let dirty = false;
            buildings.forEach((b, i) => {
                const heatT = i === active ? 1 : 0;
                b.heat += (heatT - b.heat) * (reduced ? 1 : Math.min(1, dt * 5));
                b.mat.color.copy(WHITE).lerp(WARM, b.heat);
                b.edgeMat.color.copy(INK).lerp(RUST, b.heat);
                if (b.grow > 0 && b.grow < 1) dirty = true;
                applyGrowth(b);
                if (b.debris && stepDebris(b, dt)) dirty = true;
            });
            // the shaking top before the collapse
            const cb = buildings.find((b) => b.collapse);
            if (cb && shake > 0) {
                const top = cb.sections[cb.sections.length - 1];
                top.mesh.position.x = Math.sin(time * 70) * 0.06 * shake;
                top.mesh.rotation.z = Math.sin(time * 55) * 0.03 * shake;
                dirty = true;
            }
            if (dirty) renderer.shadowMap.needsUpdate = true;

            // metric tag rides the top corner of the active building
            if (tag) {
                const b = buildings[active];
                const on = !!b && b.grow > 0.6;
                tag.classList.toggle('is-on', on);
                if (b) {
                    const topY = (b.collapsed ? b.height - b.sections[b.sections.length - 1].h : b.height) * Math.min(1, b.grow);
                    v.set(b.x + b.w * 0.5, topY + 0.3, b.z).project(camera);
                    // keep the whole tag on the board
                    const tw = tag.offsetWidth || 160, th = tag.offsetHeight || 36;
                    const x = Math.min((v.x * 0.5 + 0.5) * W + 8, W - tw - 12);
                    const y = Math.max(12, Math.min((-v.y * 0.5 + 0.5) * H - 12, H - th - 44));
                    if (!tagInit || reduced) { tagX = x; tagY = y; tagInit = true; }
                    tagX += (x - tagX) * Math.min(1, dt * 8);
                    tagY += (y - tagY) * Math.min(1, dt * 8);
                    tag.style.transform = 'translate3d(' + tagX.toFixed(1) + 'px,' + tagY.toFixed(1) + 'px,0)';
                }
            }
            renderer.render(scene, camera);
        };

        const setActive = (i) => {
            if (i === active) return;
            active = i;
            items.forEach((it, j) => it.classList.toggle('is-active', j === i));
            if (i < 0) {
                lookT.copy(CITY);
                cam.distT = baseDist;
                return;
            }
            const b = buildings[i];
            if (tagNum) tagNum.textContent = b.num;
            if (tagUnit) tagUnit.textContent = b.unit;
            lookT.set(b.x, Math.min(b.height, 6) * 0.5, b.z).lerp(CITY, 0.55);
            cam.distT = baseDist * 0.94;

            // every launch up to this one rises, in the order it happened
            let delay = 0;
            buildings.forEach((bb, j) => {
                if (j > i || bb.queued) return;
                bb.queued = true;
                if (reduced || !hasGsap) {
                    bb.grow = 1;
                    if (bb.collapse) settleCollapse(bb);
                    return;
                }
                gsap.to(bb, {
                    grow: 1, duration: 1.1 + bb.floors * 0.03, delay, ease: 'power2.out',
                    onComplete: () => { if (bb.collapse) collapseLater(bb); }
                });
                delay += 0.22;
            });
        };

        const collapseLater = (b) => {
            gsap.to({}, { duration: 0.55, onComplete: () => {
                gsap.to({ s: 0 }, {
                    s: 1, duration: 0.5, ease: 'power1.in',
                    onUpdate() { shake = this.targets()[0].s; },
                    onComplete: () => { shake = 0; breakApart(b); }
                });
            } });
        };
        const settleCollapse = (b) => {
            breakApart(b);
            for (let i = 0; i < 400; i++) stepDebris(b, 1 / 60);
            renderer.shadowMap.needsUpdate = true;
        };

        stage.addEventListener('pointermove', (e) => {
            const r = stage.getBoundingClientRect();
            pointer.tx = (e.clientX - r.left) / r.width * 2 - 1;
            pointer.ty = (e.clientY - r.top) / r.height * 2 - 1;
        });
        stage.addEventListener('pointerleave', () => { pointer.tx = 0; pointer.ty = 0; });

        resize();
        if (window.ResizeObserver) new ResizeObserver(() => { resize(); if (reduced) render(0); }).observe(stage);
        else window.addEventListener('resize', resize);
        renderer.shadowMap.needsUpdate = true;

        return { render, setActive, get active() { return active; } };
    };

    /* ─── Wiring: lazy build, visible-only loop, list-driven state ─── */
    let model = null;
    let running = false, inView = false, raf = null, last = 0, pending = -1;
    const tick = (now) => {
        raf = running ? requestAnimationFrame(tick) : null;
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
        last = now;
        if (model) model.render(dt);
    };
    const setRunning = () => {
        const want = inView && !document.hidden && !!model && !reduced;
        if (want && !running) { running = true; last = 0; raf = requestAnimationFrame(tick); }
        else if (!want && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = null; }
    };
    const activate = (i) => {
        pending = i;
        if (!model) return;
        model.setActive(i);
        if (reduced) model.render(0);
    };

    new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !model) {
            model = build();
            if (!model) { section.classList.add('rec-no3d'); return; }
            canvas.__rec = model; // debug handle
            if (reduced) activate(items.length - 1);
            else if (pending >= 0) model.setActive(pending);
            model.render(0.016);
            setRunning();
        }
    }, { rootMargin: '500px 0px' }).observe(section);
    new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        setRunning();
    }).observe(section);
    document.addEventListener('visibilitychange', setRunning);

    if (!hasGsap) { items.forEach((it) => it.classList.add('is-active')); return; }

    if (reduced) {
        items.forEach((it) => it.classList.add('is-active'));
    } else {
        items.forEach((it, i) => {
            ScrollTrigger.create({
                trigger: it,
                start: 'top 62%',
                end: 'bottom 62%',
                onToggle: (self) => { if (self.isActive) activate(i); }
            });
        });
        // Before the first entry: the empty site, waiting
        ScrollTrigger.create({
            trigger: items[0],
            start: 'top 62%',
            onLeaveBack: () => activate(-1)
        });
    }
})();
