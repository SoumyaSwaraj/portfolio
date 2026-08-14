/* ============================================================
   Mastery layer — depth tilt · cursor labels · ink underlines ·
   multi-pace scroll drift · hero + signature interactions.
   Loaded after every other system; nothing here is required for
   the page to function.

   Desktop-only sections register in `desktopInits` and run once
   the viewport is actually desktop-sized — whether that is at
   load or after a later resize — so a small first paint never
   permanently disables the interaction layer.
   ============================================================ */
(() => {
    'use strict';

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const desktopMq = window.matchMedia('(min-width: 961px)');
    const desktopInits = [];

    /* ─── 1. Depth tilt + glare on cards ───
       Pointer-tracked rotateX/rotateY with a lerped follow so the card
       has momentum, plus a soft-light glare that trails the pointer. */
    desktopInits.push(() => {
        if (reduced || !finePointer()) return;
        const TILT_X = 4.5;   // max degrees around X (from vertical pointer travel)
        const TILT_Y = 6.5;   // max degrees around Y (from horizontal pointer travel)

        document.querySelectorAll(
            '.gl-plate, .pillar, .aws-item, .hud-panel, .chron-card, .hg-img'
        ).forEach((el) => {
            el.dataset.tilt = '';
            const glare = document.createElement('span');
            glare.className = 'mtl-glare';
            glare.setAttribute('aria-hidden', 'true');
            el.appendChild(glare);

            let tx = 0, ty = 0;   // target (-1..1)
            let cx = 0, cy = 0;   // current, lerped
            let hovering = false;
            let raf = null;

            const render = () => {
                cx += (tx - cx) * 0.12;
                cy += (ty - cy) * 0.12;
                const settled = !hovering && Math.abs(cx) < 0.002 && Math.abs(cy) < 0.002;
                if (settled) {
                    el.style.transform = '';
                    el.style.willChange = '';
                    raf = null;
                    return;
                }
                const lift = hovering ? -4 : 0;
                const scale = hovering ? 1.015 : 1;
                el.style.transform =
                    'perspective(900px)' +
                    ' rotateX(' + (-cy * TILT_X).toFixed(2) + 'deg)' +
                    ' rotateY(' + (cx * TILT_Y).toFixed(2) + 'deg)' +
                    ' translateY(' + lift + 'px) scale(' + scale + ')';
                raf = requestAnimationFrame(render);
            };

            el.addEventListener('pointerenter', (e) => {
                if (e.pointerType !== 'mouse') return;
                hovering = true;
                el.style.willChange = 'transform';
                if (!raf) raf = requestAnimationFrame(render);
            });
            el.addEventListener('pointermove', (e) => {
                if (e.pointerType !== 'mouse') return;
                const r = el.getBoundingClientRect();
                const px = (e.clientX - r.left) / r.width;
                const py = (e.clientY - r.top) / r.height;
                tx = px * 2 - 1;
                ty = py * 2 - 1;
                glare.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
                glare.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
            });
            el.addEventListener('pointerleave', () => {
                hovering = false;
                tx = 0; ty = 0;
                if (!raf) raf = requestAnimationFrame(render);
            });
        });
    });

    /* ─── 2. Cursor micro-labels ───
       The follow ring grows into a small dark pill naming the action. */
    desktopInits.push(() => {
        const follow = document.getElementById('cursor-follow');
        if (!follow || follow.querySelector('.cf-label')) return;
        const label = document.createElement('span');
        label.className = 'cf-label';
        follow.appendChild(label);

        [
            ['.aws-item', 'PDF'],
            ['.hg-img', 'CANDID'],
            ['.gl-plate', 'PLATE'],
            ['.link-arrow', 'OPEN'],
            ['.brutal-block', 'SCROLL']
        ].forEach(([sel, text]) => {
            document.querySelectorAll(sel).forEach((el) => {
                el.dataset.cursor = text;
            });
        });

        document.addEventListener('pointerover', (e) => {
            const t = e.target.closest('[data-cursor]');
            if (t) {
                label.textContent = t.dataset.cursor;
                follow.classList.add('has-label');
            } else {
                follow.classList.remove('has-label');
            }
        });
    });

    /* ─── 3. Self-drawing ink underlines ───
       Every italic serif word in a section heading earns a hand-drawn
       gold stroke that inks itself in just after the title reveal. */
    if (window.gsap && window.ScrollTrigger) {
        const SVG_NS = 'http://www.w3.org/2000/svg';
        document.querySelectorAll('.section-title em, .pi-heading em, .gl-title em')
            .forEach((em) => {
                em.classList.add('ink-underline');
                const svg = document.createElementNS(SVG_NS, 'svg');
                svg.setAttribute('viewBox', '0 0 120 12');
                svg.setAttribute('preserveAspectRatio', 'none');
                svg.setAttribute('aria-hidden', 'true');
                const path = document.createElementNS(SVG_NS, 'path');
                path.setAttribute('d', 'M3 8.5 C 28 5.5, 52 10.5, 74 7.5 C 92 5.2, 106 7.8, 117 5.8');
                svg.appendChild(path);
                em.appendChild(svg);

                if (reduced) return; // CSS shows the stroke instantly
                const len = path.getTotalLength();
                path.style.strokeDasharray = len;
                path.style.strokeDashoffset = len;
                gsap.to(path, {
                    strokeDashoffset: 0,
                    duration: 1.1,
                    delay: 0.55,
                    ease: 'power2.out',
                    scrollTrigger: {
                        trigger: em,
                        start: 'top 85%',
                        toggleActions: 'play none none reverse'
                    }
                });
            });
    }

    /* ─── 4. Multi-pace scroll depth ─── */
    if (!reduced && window.gsap && window.ScrollTrigger) {
        // Hero recedes in layers as you leave it — each band at its own pace.
        gsap.to('.hero-top', {
            yPercent: -70, opacity: 0, ease: 'none',
            scrollTrigger: { trigger: '.hero', start: 'top top', end: '60% top', scrub: true }
        });
        gsap.to('.hero-content', {
            yPercent: -14, opacity: 0.25, ease: 'none',
            scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true }
        });
        gsap.to('.hero-cta-row', {
            y: 70, opacity: 0, ease: 'none',
            scrollTrigger: { trigger: '.hero', start: 'top top', end: '75% top', scrub: true }
        });

        // Decorative satellites drift against the scroll at differing speeds.
        const drift = (sel, y) => {
            gsap.utils.toArray(sel).forEach((el) => {
                gsap.to(el, {
                    y, ease: 'none',
                    scrollTrigger: {
                        trigger: el, start: 'top bottom', end: 'bottom top', scrub: 1
                    }
                });
            });
        };
        drift('.spinning-badge', -80);
        drift('.gl-lede-spark', -34);
        drift('.pi-stamp', -26);
        drift('.topo-contours svg', -60);
    }

    /* ─── 5. Hero headline: line depth parallax + Fraunces weight wave ───
       Each title line floats at its own depth against the pointer, and
       the italic serif glyphs swell in weight as the cursor passes —
       the variable font itself becomes the hover state. */
    desktopInits.push(() => {
        if (reduced || !finePointer() || !window.gsap) return;
        const hero = document.querySelector('.hero');
        const title = document.querySelector('.hero-title.cinematic');
        if (!hero || !title || title.querySelector('.cht-char')) return;

        // (a) split serif words into chars for the weight wave
        title.querySelectorAll('.cht-serif').forEach((word) => {
            Array.from(word.childNodes).forEach((node) => {
                if (node.nodeType === 3 && node.textContent.trim()) {
                    const frag = document.createDocumentFragment();
                    Array.from(node.textContent).forEach((ch) => {
                        if (ch.trim() === '') {
                            frag.appendChild(document.createTextNode(ch));
                            return;
                        }
                        const s = document.createElement('span');
                        s.className = 'cht-char';
                        s.textContent = ch;
                        frag.appendChild(s);
                    });
                    word.replaceChild(frag, node);
                }
            });
        });
        const chars = title.querySelectorAll('.cht-char');

        // (b) per-line depth setters (lerped by gsap for momentum)
        const lines = title.querySelectorAll('.cht-line');
        const depths = [0.55, 1.3, 0.85];
        const setters = Array.from(lines).map((line, i) => ({
            x: gsap.quickTo(line, 'x', { duration: 0.7, ease: 'power3.out' }),
            y: gsap.quickTo(line, 'y', { duration: 0.7, ease: 'power3.out' }),
            d: depths[i % depths.length]
        }));

        hero.addEventListener('pointermove', (e) => {
            const nx = (e.clientX / window.innerWidth) * 2 - 1;
            const ny = (e.clientY / window.innerHeight) * 2 - 1;
            setters.forEach((s) => {
                s.x(nx * 14 * s.d);
                s.y(ny * 8 * s.d);
            });
            chars.forEach((c) => {
                const r = c.getBoundingClientRect();
                const d = Math.hypot(
                    e.clientX - (r.left + r.width / 2),
                    e.clientY - (r.top + r.height / 2)
                );
                const w = 500 + Math.max(0, 1 - d / 190) * 170;
                c.style.fontVariationSettings = w > 502 ? "'wght' " + w.toFixed(0) : '';
            });
        });
        hero.addEventListener('pointerleave', () => {
            setters.forEach((s) => { s.x(0); s.y(0); });
            chars.forEach((c) => { c.style.fontVariationSettings = ''; });
        });
    });

    /* ─── 6. Giant Signature — dot-matrix constellation ───
       The name is rendered offscreen in the site's two typefaces,
       sampled into a grid of dots, and joined by a skeletal web of
       hairlines between neighbouring nodes. Scroll assembles the
       structure out of scatter; the cursor bends it and lights the
       web gold; a slow breath keeps it alive at rest. */
    (() => {
        const sig = document.querySelector('.giant-sig');
        const canvas = sig ? sig.querySelector('.gs-canvas') : null;
        if (!sig || !canvas || !window.gsap || !window.ScrollTrigger) return;
        const ctx = canvas.getContext('2d');

        let dots = [];
        let edges = [];
        let dotSize = 2;
        let dpr = 1;
        const state = { a: reduced ? 1 : 0 };      // assembly progress 0..1
        const mouse = { x: -9999, y: -9999 };
        const REPEL_R = 130;
        let rafId = null;
        let active = false;

        /* Color LUTs: 21 alpha buckets per ink, so fillStyle strings are
           never built per dot per frame. */
        const lut = (r, g, b) => Array.from({ length: 21 },
            (_, i) => 'rgba(' + r + ',' + g + ',' + b + ',' + (i / 20).toFixed(2) + ')');
        const CREAM = lut(244, 241, 234);
        const GOLD = lut(224, 190, 125);
        const bucket = (a) => Math.max(0, Math.min(20, Math.round(a * 20)));

        const drawStar = (c, cx, cy, r, fill) => {
            const u = r / 12;
            c.save();
            c.translate(cx - 12 * u, cy - 12 * u);
            c.scale(u, u);
            c.beginPath();
            c.moveTo(12, 0);
            c.bezierCurveTo(13.1, 7.9, 16.1, 10.9, 24, 12);
            c.bezierCurveTo(16.1, 13.1, 13.1, 16.1, 12, 24);
            c.bezierCurveTo(10.9, 16.1, 7.9, 13.1, 0, 12);
            c.bezierCurveTo(7.9, 10.9, 10.9, 7.9, 12, 0);
            c.closePath();
            c.fillStyle = fill;
            c.fill();
            c.restore();
        };

        const build = () => {
            const cw = sig.clientWidth;
            if (!cw) return;
            dpr = Math.min(2, window.devicePixelRatio || 1);
            const mobile = cw < 700;

            const off = document.createElement('canvas');
            const octx = off.getContext('2d', { willReadFrequently: true });
            const sansFont = (s) => '800 ' + s + 'px "Plus Jakarta Sans", sans-serif';
            const serifFont = (s) => 'italic 600 ' + s + 'px Fraunces, serif';

            octx.font = sansFont(100);
            const w1 = octx.measureText('SOUMYA').width;
            octx.font = serifFont(100);
            const w2 = octx.measureText('Swaraj').width;

            let fs, H;
            if (!mobile) {
                const total100 = w1 + w2 + 120; // star zone + breathing gaps
                fs = (100 * cw * 0.99) / total100;
                H = Math.round(fs * 1.3);
            } else {
                fs = (cw * 0.96 * 100) / Math.max(w1, w2);
                H = Math.round(fs * 2.6);
            }

            off.width = cw;
            off.height = H;
            octx.textBaseline = 'alphabetic';
            if (!mobile) {
                const y = Math.round(H * 0.76);
                let x = Math.round((cw - (w1 + w2 + 120) * fs / 100) / 2);
                octx.font = sansFont(fs);
                octx.fillStyle = '#f4f1ea';
                octx.fillText('SOUMYA', x, y);
                x += (w1 * fs) / 100 + fs * 0.34;
                drawStar(octx, x + fs * 0.26, y - fs * 0.3, fs * 0.24, '#c9a86b');
                x += fs * 0.86;
                octx.font = serifFont(fs);
                octx.fillStyle = '#c9a86b';
                octx.fillText('Swaraj', x, y);
            } else {
                octx.font = sansFont(fs);
                octx.fillStyle = '#f4f1ea';
                octx.fillText('SOUMYA', Math.round((cw - (w1 * fs) / 100) / 2), Math.round(fs * 0.95));
                drawStar(octx, cw / 2, Math.round(fs * 1.28), fs * 0.16, '#c9a86b');
                octx.font = serifFont(fs);
                octx.fillStyle = '#c9a86b';
                octx.fillText('Swaraj', Math.round((cw - (w2 * fs) / 100) / 2), Math.round(fs * 2.3));
            }

            /* Sample the composed type into dots on a grid */
            const gap = Math.max(3, Math.round(cw / (mobile ? 130 : 230)));
            const img = octx.getImageData(0, 0, cw, H).data;
            dots = [];
            for (let yy = 0; yy < H; yy += gap) {
                for (let xx = 0; xx < cw; xx += gap) {
                    const i = (yy * cw + xx) * 4;
                    if (img[i + 3] > 120) {
                        dots.push({
                            hx: xx, hy: yy,
                            sx: xx + (Math.random() - 0.5) * cw * 0.55,
                            sy: yy + (Math.random() - 0.7) * H * 2.2,
                            gold: img[i + 2] < 180,
                            ox: 0, oy: 0, gl: 0,
                            ph: Math.random() * Math.PI * 2,
                            cx: 0, cy: 0
                        });
                    }
                }
            }

            /* Skeletal web: every Nth dot becomes a node, linked to its
               two nearest peers. Precomputed once — cheap to draw. */
            edges = [];
            const nodes = dots.filter((_, i) => i % 9 === 0);
            const maxD2 = Math.pow(gap * 15, 2);
            for (let i = 0; i < nodes.length; i++) {
                const near = [];
                for (let j = 0; j < nodes.length; j++) {
                    if (j === i) continue;
                    const d2 = Math.pow(nodes[i].hx - nodes[j].hx, 2) +
                               Math.pow(nodes[i].hy - nodes[j].hy, 2);
                    if (d2 < maxD2) near.push([d2, j]);
                }
                near.sort((a, b) => a[0] - b[0]);
                for (let k = 0; k < 2 && k < near.length; k++) {
                    const j = near[k][1];
                    if (i < j) edges.push([nodes[i], nodes[j]]);
                }
            }

            canvas.width = Math.round(cw * dpr);
            canvas.height = Math.round(H * dpr);
            canvas.style.height = H + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            dotSize = gap * 0.48;
            renderFrame(performance.now());
        };

        const renderFrame = (t) => {
            const cw = canvas.width / dpr;
            const ch = canvas.height / dpr;
            ctx.clearRect(0, 0, cw, ch);
            const a = state.a;

            /* Pass 1 — physics + current positions */
            for (let i = 0; i < dots.length; i++) {
                const d = dots[i];
                /* per-dot assembly: lower rows land a beat later */
                let aa = Math.max(0, Math.min(1, a * 1.3 - (d.hy / ch) * 0.3));
                aa = 1 - Math.pow(1 - aa, 3);
                d.aa = aa;

                let x = d.sx + (d.hx - d.sx) * aa;
                let y = d.sy + (d.hy - d.sy) * aa;
                if (!reduced) {
                    y += Math.sin(t * 0.0011 + d.ph) * 1.2 * aa;
                }
                const mdx = x - mouse.x;
                const mdy = y - mouse.y;
                const md = Math.hypot(mdx, mdy);
                const f = Math.max(0, 1 - md / REPEL_R);
                const push = f * f * 42;
                const tx = md > 0.001 ? (mdx / md) * push : 0;
                const ty = md > 0.001 ? (mdy / md) * push : 0;
                d.ox += (tx - d.ox) * 0.16;
                d.oy += (ty - d.oy) * 0.16;
                d.gl += (f - d.gl) * 0.12;
                d.cx = x + d.ox;
                d.cy = y + d.oy;
            }

            /* Pass 2 — skeletal web (under the dots) */
            ctx.lineWidth = 1;
            for (let i = 0; i < edges.length; i++) {
                const p = edges[i][0];
                const q = edges[i][1];
                const vis = Math.min(p.aa, q.aa);
                if (vis < 0.05) continue;
                const glow = Math.max(p.gl, q.gl);
                const alpha = vis * (0.10 + glow * 0.5);
                ctx.strokeStyle = glow > 0.25 ? GOLD[bucket(alpha)] : CREAM[bucket(alpha)];
                ctx.beginPath();
                ctx.moveTo(p.cx, p.cy);
                ctx.lineTo(q.cx, q.cy);
                ctx.stroke();
            }

            /* Pass 3 — dots */
            for (let i = 0; i < dots.length; i++) {
                const d = dots[i];
                if (d.aa < 0.02) continue;
                const s = dotSize * (0.7 + 0.3 * d.aa) * (1 + d.gl * 1.1);
                const alpha = d.aa * (0.5 + 0.5 * d.gl) + (d.gold ? 0.12 : 0);
                ctx.fillStyle = (d.gold || d.gl > 0.45)
                    ? GOLD[bucket(alpha)]
                    : CREAM[bucket(alpha)];
                ctx.fillRect(d.cx - s / 2, d.cy - s / 2, s, s);
            }
        };

        const loop = (t) => {
            renderFrame(t);
            rafId = active ? requestAnimationFrame(loop) : null;
        };

        /* Build once fonts are truly ready, and on resize */
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(build);
        } else {
            build();
        }
        let resizeT = null;
        window.addEventListener('resize', () => {
            clearTimeout(resizeT);
            resizeT = setTimeout(build, 250);
        });

        if (!reduced) {
            /* Scroll assembles the constellation. The signature sits at
               the very end of the page, so the scrub must finish by the
               absolute bottom of the document — an element-relative end
               can be unreachable on tall viewports. */
            gsap.to(state, {
                a: 1,
                ease: 'none',
                scrollTrigger: {
                    trigger: sig,
                    start: 'top bottom',
                    end: () => ScrollTrigger.maxScroll(window) - 60,
                    scrub: 1,
                    invalidateOnRefresh: true
                }
            });
            /* Run the physics loop only while the footer is on screen */
            ScrollTrigger.create({
                trigger: '.footer',
                start: 'top bottom',
                end: 'bottom top',
                onToggle: (self) => {
                    active = self.isActive;
                    if (active && !rafId) rafId = requestAnimationFrame(loop);
                }
            });
        }

        /* Cursor field — bend the structure, light the web */
        sig.addEventListener('pointermove', (e) => {
            if (e.pointerType && e.pointerType !== 'mouse') return;
            const r = canvas.getBoundingClientRect();
            mouse.x = e.clientX - r.left;
            mouse.y = e.clientY - r.top;
        });
        sig.addEventListener('pointerleave', () => {
            mouse.x = -9999;
            mouse.y = -9999;
        });

        /* Debug/verification handle (no behavioural role) */
        canvas.__gs = {
            state, mouse, renderFrame,
            get dots() { return dots; },
            get edges() { return edges; }
        };

        /* Baseline: the rule still inks itself, captions still rise */
        const rulePath = sig.querySelector('.gs-rule-path');
        const caps = sig.querySelectorAll('.gs-cap');
        if (!reduced && rulePath) {
            const len = rulePath.getTotalLength();
            rulePath.style.strokeDasharray = len;
            const enter = gsap.timeline({
                scrollTrigger: {
                    trigger: sig,
                    start: 'top 88%',
                    toggleActions: 'play none none reverse'
                }
            });
            enter.fromTo(rulePath,
                { strokeDashoffset: len },
                { strokeDashoffset: 0, duration: 1.2, ease: 'power2.inOut' }, 0.3);
            enter.from(caps, {
                y: 10, opacity: 0, duration: 0.8, stagger: 0.12, ease: 'expo.out'
            }, 0.45);
        }
    })();

    /* ─── Run desktop sections when the viewport is actually desktop ─── */
    const runDesktopInits = () => desktopInits.forEach((fn) => fn());
    if (desktopMq.matches) {
        runDesktopInits();
    } else {
        const once = (e) => {
            if (e.matches) {
                desktopMq.removeEventListener('change', once);
                runDesktopInits();
            }
        };
        desktopMq.addEventListener('change', once);
    }
})();
