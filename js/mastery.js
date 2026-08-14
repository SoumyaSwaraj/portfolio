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

    /* ─── 6. Giant Signature — the colophon closes the page ───
       Chars rise through masks as the footer arrives, the star spins
       with scroll, the baseline rule inks itself, and on desktop a
       lift-and-weight wave follows the pointer through the name. */
    (() => {
        const sig = document.querySelector('.giant-sig');
        if (!sig || !window.gsap || !window.ScrollTrigger) return;
        const chars = sig.querySelectorAll('.gs-char');
        const star = sig.querySelector('.gs-star');
        const rulePath = sig.querySelector('.gs-rule-path');
        const caps = sig.querySelectorAll('.gs-cap');

        if (!reduced) {
            /* Entrance — same masked-rise grammar as the loader name */
            const enter = gsap.timeline({
                scrollTrigger: {
                    trigger: sig,
                    start: 'top 90%',
                    toggleActions: 'play none none reverse'
                }
            });
            enter.from(chars, {
                yPercent: 112,
                duration: 1.25,
                stagger: 0.045,
                ease: 'expo.out'
            }, 0);
            enter.from(star, {
                scale: 0.3,
                opacity: 0,
                duration: 1.3,
                ease: 'elastic.out(1, 0.55)'
            }, 0.35);
            if (rulePath) {
                const len = rulePath.getTotalLength();
                rulePath.style.strokeDasharray = len;
                enter.fromTo(rulePath,
                    { strokeDashoffset: len },
                    { strokeDashoffset: 0, duration: 1.2, ease: 'power2.inOut' },
                    0.45);
            }
            enter.from(caps, {
                y: 10, opacity: 0, duration: 0.8, stagger: 0.12, ease: 'expo.out'
            }, 0.6);

            /* The star turns with the scroll through the footer */
            gsap.to(star, {
                rotation: 160,
                ease: 'none',
                scrollTrigger: {
                    trigger: '.footer',
                    start: 'top bottom',
                    end: 'bottom bottom',
                    scrub: 1
                }
            });
        }

        /* Pointer wave — chars lift and the serif glyphs swell */
        desktopInits.push(() => {
            if (reduced || !finePointer()) return;
            const lifts = Array.from(chars).map((c) => ({
                el: c,
                serif: !!c.closest('.gs-w2'),
                to: gsap.quickTo(c, 'y', { duration: 0.45, ease: 'power3.out' })
            }));
            sig.addEventListener('pointermove', (e) => {
                lifts.forEach((l) => {
                    const r = l.el.getBoundingClientRect();
                    const d = Math.abs(e.clientX - (r.left + r.width / 2));
                    const f = Math.max(0, 1 - d / 260);
                    l.to(-f * r.height * 0.12);
                    if (l.serif) {
                        l.el.style.fontVariationSettings =
                            f > 0.02 ? "'wght' " + (560 + f * 140).toFixed(0) : '';
                    } else {
                        l.el.style.color = f > 0.4 ? 'var(--accent-cream)' : '';
                    }
                });
            });
            sig.addEventListener('pointerleave', () => {
                lifts.forEach((l) => {
                    l.to(0);
                    l.el.style.fontVariationSettings = '';
                    l.el.style.color = '';
                });
            });
        });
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
