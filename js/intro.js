/* ============================================================
   00 · Introduction — motion
   1. Orbits: two tilted rings wrap the portrait. Tools travel
      them in true depth — shrinking and passing behind the
      portrait on the far side, swelling in front on the near
      side. The cursor nudges them aside; hovering one slows the
      whole system so its name can be read.
   2. Entrance (once): headline words rise, copy settles, the
      rings open out like a compass, the portrait develops from
      the bottom up and the tools spiral out into orbit.
   3. Depth: the portrait drifts against the scroll.
   Reduced motion: a composed, still arrangement.
   ============================================================ */
(() => {
    'use strict';

    const section = document.getElementById('architect-profile');
    if (!section || !section.classList.contains('intro')) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasGsap = !!(window.gsap && window.ScrollTrigger);
    const stage = section.querySelector('.ip-stage');
    const nodes = Array.from(section.querySelectorAll('.ip-node'));
    const backRings = section.querySelectorAll('.ip-rings-back ellipse');
    const frontRings = section.querySelectorAll('.ip-rings-front path');
    if (!stage || !nodes.length) return;

    /* ─── 1. Orbit geometry (fractions of the stage size) ─── */
    const RINGS = [
        { cx: 0.5, cy: 0.6, rx: 0.42, ry: 0.1, tilt: -6, speed: 0.2 },   // AI tools
        { cx: 0.5, cy: 0.71, rx: 0.49, ry: 0.13, tilt: 5, speed: -0.13 } // AWS
    ];
    const TICKS = { cx: 0.5, cy: 0.47, r: 0.47 };

    let S = 1;
    const deg = Math.PI / 180;

    const bodies = nodes.map((el, i) => {
        const ring = i < 4 ? 0 : 1;
        const slot = i % 4;
        return {
            el,
            ring,
            angle: (slot / 4) * Math.PI * 2 + ring * 0.6,
            enter: reduced || !hasGsap ? 1 : 0,
            px: 0, py: 0,   // repel offset
            vx: 0, vy: 0
        };
    });

    const layoutRings = () => {
        S = stage.clientWidth || 1;
        const set = (el, attrs) => Object.keys(attrs).forEach((k) => el.setAttribute(k, attrs[k]));
        // back: [ticks, ring A, ring B] — full ellipses behind the portrait
        if (backRings[0]) set(backRings[0], { cx: TICKS.cx * S, cy: TICKS.cy * S, rx: TICKS.r * S, ry: TICKS.r * S });
        RINGS.forEach((r, i) => {
            const cx = r.cx * S, cy = r.cy * S, rx = r.rx * S, ry = r.ry * S;
            const rot = 'rotate(' + r.tilt + ' ' + cx + ' ' + cy + ')';
            if (backRings[i + 1]) set(backRings[i + 1], { cx, cy, rx, ry, transform: rot });
            // front: only the near (lower) half, drawn over the portrait
            if (frontRings[i]) set(frontRings[i], {
                d: 'M ' + (cx + rx) + ' ' + cy + ' A ' + rx + ' ' + ry + ' 0 0 1 ' + (cx - rx) + ' ' + cy,
                transform: rot
            });
        });
    };

    const place = (b) => {
        const r = RINGS[b.ring];
        const e = b.enter;
        const spread = 0.15 + 0.85 * (1 - Math.pow(1 - e, 3));
        const a = b.angle + (1 - e) * 1.4; // spiral in on entrance
        const lx = Math.cos(a) * r.rx * S * spread;
        const ly = Math.sin(a) * r.ry * S * spread;
        const t = r.tilt * deg;
        const x = r.cx * S + lx * Math.cos(t) - ly * Math.sin(t) + b.px;
        const y = r.cy * S + lx * Math.sin(t) + ly * Math.cos(t) + b.py;
        const z = Math.sin(a); // -1 far … +1 near
        const near = (z + 1) / 2;
        const scale = 0.78 + 0.27 * near;
        b.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) scale(' + scale.toFixed(3) + ')';
        b.el.style.opacity = ((0.5 + 0.5 * near) * e).toFixed(3);
        b.el.style.zIndex = z > 0 ? 4 : 1;
        b.cx = x; b.cy = y;
    };

    layoutRings();
    bodies.forEach(place);
    if (reduced || !hasGsap) section.classList.add('is-static');

    let resizeT = null;
    const onResize = () => {
        clearTimeout(resizeT);
        resizeT = setTimeout(() => { layoutRings(); bodies.forEach(place); }, 80);
    };
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(stage);
    else window.addEventListener('resize', onResize);

    if (reduced || !hasGsap) return;

    /* ─── Live orbit: runs only while the section is on screen ─── */
    let running = false, inView = false, raf = null, last = 0;
    let speedK = 1, hovering = false;
    let mx = -9999, my = -9999;

    stage.addEventListener('pointermove', (e) => {
        const r = stage.getBoundingClientRect();
        mx = e.clientX - r.left;
        my = e.clientY - r.top;
    });
    stage.addEventListener('pointerleave', () => { mx = -9999; my = -9999; });
    nodes.forEach((n) => {
        n.addEventListener('pointerenter', () => { hovering = true; });
        n.addEventListener('pointerleave', () => { hovering = false; });
    });

    const tick = (now) => {
        raf = running ? requestAnimationFrame(tick) : null;
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
        last = now;
        speedK += ((hovering ? 0.12 : 1) - speedK) * (1 - Math.exp(-dt * 6));
        bodies.forEach((b) => {
            b.angle += RINGS[b.ring].speed * speedK * dt;
            // Cursor nudge (px/s²) inside 110px, spring home otherwise.
            const dx = b.cx - mx, dy = b.cy - my;
            const d = Math.hypot(dx, dy);
            if (d < 110 && d > 0.1) {
                const push = Math.pow(1 - d / 110, 2) * 5200;
                b.vx += (dx / d) * push * dt;
                b.vy += (dy / d) * push * dt;
            }
            b.vx -= b.px * 70 * dt;
            b.vy -= b.py * 70 * dt;
            const damp = Math.exp(-dt * 9);
            b.vx *= damp;
            b.vy *= damp;
            b.px += b.vx * dt;
            b.py += b.vy * dt;
            place(b);
        });
    };
    const setRunning = () => {
        const want = inView && !document.hidden;
        if (want && !running) { running = true; last = 0; raf = requestAnimationFrame(tick); }
        else if (!want && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = null; }
    };
    new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        setRunning();
    }, { rootMargin: '80px' }).observe(section);
    document.addEventListener('visibilitychange', setRunning);

    /* ─── 2. Entrance ─── */
    const splitWords = (el, cls) => {
        const walk = (node) => {
            Array.from(node.childNodes).forEach((n) => {
                if (n.nodeType === 3) {
                    if (!n.textContent.trim()) return;
                    const frag = document.createDocumentFragment();
                    n.textContent.split(/(\s+)/).forEach((p) => {
                        if (!p) return;
                        if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
                        const w = document.createElement('span');
                        w.className = cls;
                        const i = document.createElement('span');
                        i.className = cls + '-in';
                        i.textContent = p;
                        w.appendChild(i);
                        frag.appendChild(w);
                    });
                    n.replaceWith(frag);
                } else if (n.nodeType === 1) {
                    walk(n);
                }
            });
        };
        walk(el);
        return Array.from(el.querySelectorAll('.' + cls + '-in'));
    };

    const title = section.querySelector('.intro-title');
    const words = title ? splitWords(title, 'iw') : [];
    const photo = section.querySelector('.ip-photo');
    const img = photo && photo.querySelector('img');
    const rings = section.querySelectorAll('.ip-rings');

    gsap.set(words, { yPercent: 115 });
    gsap.set(section.querySelectorAll('.intro-lede, .intro-body, .if-row, .intro-cta'), { opacity: 0, y: 16 });
    gsap.set(rings, { clipPath: 'circle(0% at 50% 60%)' });
    if (photo) gsap.set(photo, { clipPath: 'inset(100% 0% 0% 0%)' });
    if (img) gsap.set(img, { scale: 1.12 });

    const tl = gsap.timeline({
        defaults: { ease: 'expo.out' },
        scrollTrigger: { trigger: section, start: 'top 68%', once: true }
    });
    tl.to(words, { yPercent: 0, duration: 1.3, stagger: 0.08 }, 0)
      .to(section.querySelectorAll('.intro-lede, .intro-body'), { opacity: 1, y: 0, duration: 1, stagger: 0.1 }, 0.3)
      .to(section.querySelectorAll('.if-row'), { opacity: 1, y: 0, duration: 0.8, stagger: 0.06 }, 0.55)
      .to(rings, { clipPath: 'circle(80% at 50% 60%)', duration: 1.8, ease: 'power3.inOut' }, 0.1)
      .to(photo, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.4, ease: 'expo.inOut' }, 0.2)
      .to(img, { scale: 1, duration: 1.8, ease: 'expo.out' }, 0.35)
      .to(bodies, {
          enter: 1, duration: 1.6, stagger: 0.07, ease: 'power3.out',
          onUpdate: () => { if (!running) bodies.forEach(place); }
      }, 0.7)
      .to(section.querySelector('.intro-cta'), { opacity: 1, y: 0, duration: 0.8 }, 0.8);

    /* ─── 3. Depth: portrait drifts against the scroll ─── */
    if (img) {
        gsap.fromTo(img, { yPercent: -3 }, {
            yPercent: 4,
            ease: 'none',
            scrollTrigger: { trigger: section, start: 'top bottom', end: 'bottom top', scrub: true }
        });
    }
})();
