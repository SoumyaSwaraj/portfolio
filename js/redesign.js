/* ============================================================
   Redesigned chapter — Signal Band · Growth Ledger ·
   Build Index · The Chronicle
   Relies on globals from core.js: gsap, ScrollTrigger, lenis,
   prefersReducedMotion
   ============================================================ */

/* ─── 1. Signal Band — velocity-coupled dual marquee ─── */
(() => {
    const band = document.getElementById('signal-band');
    if (!band || prefersReducedMotion) return;

    const tilt = document.getElementById('sb-tilt');
    let vel = 0;
    let lastY = window.scrollY;
    let skew = 0;

    lenis.on('scroll', ({ scroll }) => {
        vel = scroll - lastY;
        lastY = scroll;
    });

    const tracks = Array.from(band.querySelectorAll('.sb-track')).map(el => {
        const clone = el.innerHTML;
        el.innerHTML += clone + clone; // 3 copies for a seamless wrap window
        return {
            el,
            dir: parseFloat(el.dataset.sbDir || '1'),
            speed: parseFloat(el.dataset.sbSpeed || '0.6'),
            x: 0
        };
    });

    let last = performance.now();
    const render = (now) => {
        const dt = Math.min(now - last, 40);
        last = now;

        const boost = gsap.utils.clamp(-90, 90, vel);
        tracks.forEach(t => {
            t.x -= (t.speed * t.dir + boost * 0.45 * t.dir) * (dt / 16);
            const max = t.el.scrollWidth / 3;
            if (max > 0) t.x = gsap.utils.wrap(-max, 0, t.x);
            t.el.style.transform = `translate3d(${t.x.toFixed(2)}px, 0, 0)`;
        });

        // scroll-velocity shear on the whole band
        const target = gsap.utils.clamp(-6, 6, boost * 0.12);
        skew += (target - skew) * 0.12;
        if (tilt) tilt.style.transform = `skewX(${skew.toFixed(3)}deg)`;

        vel *= 0.9;
        requestAnimationFrame(render);
    };
    requestAnimationFrame(render);
})();

/* ─── shared helper: prep a stroke for self-drawing ─── */
const prepStroke = (el) => {
    const len = el.getTotalLength ? el.getTotalLength() : 0;
    if (!len) return 0;
    el.style.strokeDasharray = len;
    el.style.strokeDashoffset = len;
    return len;
};

/* ─── 2. Growth Ledger ─── */
(() => {
    const section = document.getElementById('record');
    if (!section) return;

    // Head sparkline draws itself when the head arrives
    const spark = section.querySelector('.gl-spark-path');
    if (spark) {
        prepStroke(spark);
        gsap.set('.gl-spark-dot, .gl-spark-caption', { opacity: 0 });
        gsap.timeline({
            scrollTrigger: { trigger: '.gl-head', start: 'top 70%', once: true }
        })
        .to(spark, { strokeDashoffset: 0, duration: 1.6, ease: 'power2.inOut' })
        .to('.gl-spark-dot', { opacity: 1, duration: 0.4, ease: 'power2.out' }, '-=0.2')
        .to('.gl-spark-caption', { opacity: 1, duration: 0.8, ease: 'power2.out' }, '<');
    }

    section.querySelectorAll('.gl-plate').forEach((plate) => {
        // Entrance — plate unmasks upward, content cascades
        const inner = plate.querySelector('.gl-plate-inner');
        gsap.timeline({
            scrollTrigger: { trigger: plate, start: 'top 82%', once: true }
        })
        .fromTo(plate,
            { clipPath: 'inset(6% 2% 40% 2% round 10px)', y: 70, opacity: 0 },
            { clipPath: 'inset(0% 0% 0% 0% round 10px)', y: 0, opacity: 1, duration: 1.3, ease: 'expo.out', clearProps: 'transform,clipPath,opacity' }
        )
        .from(inner.children,
            { y: 26, opacity: 0, duration: 0.9, stagger: 0.09, ease: 'power3.out', clearProps: 'all' },
            '-=0.9'
        );

        // Growth curve draws with scroll (scrubbed)
        const line = plate.querySelector('.gl-chart-line');
        const area = plate.querySelector('.gl-chart-area');
        const grid = plate.querySelectorAll('.gl-chart-grid path');
        const end = plate.querySelector('.gl-chart-end:not(.gl-chart-end-crash)');
        if (line) {
            prepStroke(line);
            if (end) gsap.set(end, { opacity: 0 });
            gsap.timeline({
                scrollTrigger: { trigger: plate, start: 'top 80%', end: 'top 25%', scrub: 1 }
            })
            .from(grid, { opacity: 0, stagger: 0.04, duration: 0.3 }, 0)
            .to(line, { strokeDashoffset: 0, duration: 1, ease: 'none' }, 0)
            .to(area, { opacity: 1, duration: 0.45 }, 0.55);
            if (end) {
                ScrollTrigger.create({
                    trigger: plate, start: 'top 30%', once: true,
                    onEnter: () => gsap.to(end, { opacity: 1, duration: 0.3 })
                });
            }
        }

        // The collapse — dashed cliff drops in, annotations follow
        const crash = plate.querySelector('.gl-chart-crash');
        if (crash) {
            const crashEnd = plate.querySelector('.gl-chart-end-crash');
            const notes = plate.querySelectorAll('.gl-crash-note span');
            gsap.set(crash, { clipPath: 'inset(0% 0% 100% 0%)' });
            gsap.set(crashEnd, { opacity: 0 });
            gsap.set(notes, { opacity: 0, x: 14 });
            gsap.timeline({
                scrollTrigger: { trigger: plate, start: 'top 32%', once: true }
            })
            .to(crash, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.55, ease: 'power2.in' })
            .to(crashEnd, { opacity: 1, duration: 0.25 })
            .to(notes, { opacity: 1, x: 0, duration: 0.6, stagger: 0.15, ease: 'power2.out' }, '-=0.1');
        }

        // Pointer-tracked aurora
        plate.addEventListener('mousemove', (e) => {
            const r = plate.getBoundingClientRect();
            plate.style.setProperty('--mx', `${e.clientX - r.left}px`);
            plate.style.setProperty('--my', `${e.clientY - r.top}px`);
        });
    });
})();

/* ─── 3. The Print Index (Also built) — paper sheet prints itself ─── */
(() => {
    const wrap = document.getElementById('print-index');
    if (!wrap) return;
    const sheet = wrap.querySelector('.pi-sheet');
    const printhead = wrap.querySelector('.pi-printhead');
    const masthead = wrap.querySelector('.pi-masthead');
    const stamp = wrap.querySelector('.pi-stamp');
    const rows = gsap.utils.toArray(wrap.querySelectorAll('.pi-row'));
    const colophon = wrap.querySelector('.pi-colophon');

    // initial states
    gsap.set(rows, { clipPath: 'inset(0% 100% 0% 0%)', opacity: 0 });
    gsap.set([masthead, colophon], { opacity: 0, y: 18 });
    gsap.set(stamp, { opacity: 0, scale: 1.8, rotate: -14 });

    const tl = gsap.timeline({
        scrollTrigger: { trigger: wrap, start: 'top 78%', once: true }
    });

    // 1. the sheet lands on the desk
    tl.fromTo(sheet,
        { y: 110, rotateX: 12, rotateZ: -1.4, opacity: 0, transformOrigin: 'top center' },
        { y: 0, rotateX: 0, rotateZ: 0, opacity: 1, duration: 1.25, ease: 'expo.out' }
    )
    // 2. masthead settles, stamp gets pressed
    .to(masthead, { opacity: 1, y: 0, duration: 0.7, ease: 'power3.out' }, '-=0.7')
    .to(stamp, { opacity: 1, scale: 1, rotate: 8, duration: 0.55, ease: 'back.out(2.5)' }, '-=0.35')
    // 3. print head sweeps down while rows print in left-to-right
    .set(printhead, { opacity: 1, top: () => masthead.offsetTop + masthead.offsetHeight }, '-=0.2')
    .to(printhead, {
        top: () => colophon.offsetTop,
        duration: rows.length * 0.16 + 0.3,
        ease: 'none'
    })
    .to(rows, {
        clipPath: 'inset(0% 0% 0% 0%)',
        opacity: 1,
        duration: 0.55,
        stagger: 0.16,
        ease: 'power2.out',
        clearProps: 'clipPath,opacity'
    }, '<')
    .to(printhead, { opacity: 0, duration: 0.35 }, '-=0.2')
    // 4. colophon signs off
    .to(colophon, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }, '-=0.4');

    // slot-machine scramble on the printed numerals
    if (!prefersReducedMotion) {
        ScrollTrigger.create({
            trigger: wrap,
            start: 'top 70%',
            once: true,
            onEnter: () => rows.forEach((row, i) => {
                const num = row.querySelector('.pi-num');
                if (!num) return;
                const final = num.dataset.idx || num.textContent;
                let ticks = 0;
                const timer = setInterval(() => {
                    ticks += 1;
                    if (ticks > 8 + i * 2) {
                        num.textContent = final;
                        clearInterval(timer);
                    } else {
                        num.textContent = String(Math.floor(Math.random() * 90) + 10);
                    }
                }, 48);
            })
        });
    }
})();

/* ─── 3b. Reading reveal — copy inks itself in as you read ─── */
(() => {
    if (prefersReducedMotion) return;

    // wrap words in spans without disturbing nested <strong>/<em> markup
    const wrapWords = (root) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(node => {
            if (!node.textContent.trim()) return;
            const frag = document.createDocumentFragment();
            node.textContent.split(/(\s+)/).forEach(part => {
                if (!part) return;
                if (/^\s+$/.test(part)) {
                    frag.appendChild(document.createTextNode(part));
                } else {
                    const s = document.createElement('span');
                    s.className = 'rr-word';
                    s.textContent = part;
                    frag.appendChild(s);
                }
            });
            node.parentNode.replaceChild(frag, node);
        });
        return root.querySelectorAll('.rr-word');
    };

    document.querySelectorAll('.philosophy-body p, .gl-lede').forEach(el => {
        const words = wrapWords(el);
        if (!words.length) return;
        gsap.fromTo(words,
            { opacity: 0.16 },
            {
                opacity: 1,
                stagger: 0.02,
                ease: 'none',
                scrollTrigger: {
                    trigger: el,
                    start: 'top 82%',
                    end: 'bottom 45%',
                    scrub: 0.4
                }
            }
        );
    });
})();

/* ─── 4. The Chronicle ─── */
(() => {
    const chron = document.getElementById('chron');
    if (!chron) return;

    // Quote marks ink themselves in
    const quotePaths = document.querySelectorAll('.story-quote .sq-draw');
    if (quotePaths.length) {
        quotePaths.forEach(prepStroke);
        ScrollTrigger.create({
            trigger: '.story-quote', start: 'top 85%', once: true,
            onEnter: () => gsap.to(quotePaths, { strokeDashoffset: 0, duration: 1.2, stagger: 0.2, ease: 'power2.inOut' })
        });
    }

    // Rail fill + runner travel, pinned to scroll
    const fill = document.getElementById('chron-rail-fill');
    const runner = document.getElementById('chron-runner');
    const railScrub = {
        trigger: chron,
        start: 'top 60%',
        end: 'bottom 70%',
        scrub: 0.6
    };
    if (fill) gsap.to(fill, { scaleY: 1, ease: 'none', scrollTrigger: railScrub });
    if (runner) {
        gsap.to(runner, {
            y: () => chron.offsetHeight,
            ease: 'none',
            scrollTrigger: { ...railScrub, invalidateOnRefresh: true }
        });
    }

    // Chapter entrances
    chron.querySelectorAll('.chron-era').forEach((era) => {
        const side = era.dataset.side || 'left';
        const card = era.querySelector('.chron-card');
        const node = era.querySelector('.chron-node');
        const ghost = era.querySelector('.chron-ghost');
        const icon = era.querySelector('.chron-icon');
        const strokes = icon ? Array.from(icon.querySelectorAll('path, circle, ellipse')).filter(p => !p.classList.contains('chron-icon-fill')) : [];
        const dots = icon ? icon.querySelectorAll('.chron-icon-fill') : [];
        const copy = era.querySelectorAll('.chron-meta, .chron-year, .chron-title, .chron-body');

        strokes.forEach(prepStroke);
        if (dots.length) gsap.set(dots, { opacity: 0 });

        const clipFrom = side === 'right'
            ? 'inset(0% 96% 0% 0% round 10px)'   // reveal away from the rail
            : side === 'left'
                ? 'inset(0% 0% 0% 96% round 10px)'
                : 'inset(48% 0% 48% 0% round 10px)';

        const tl = gsap.timeline({
            scrollTrigger: { trigger: era, start: 'top 78%', once: true }
        });

        if (node) tl.from(node, { scale: 0.3, opacity: 0, duration: 0.5, ease: 'back.out(2.2)' });
        tl.fromTo(card,
            { clipPath: clipFrom, opacity: 0 },
            { clipPath: 'inset(0% 0% 0% 0% round 10px)', opacity: 1, duration: 1.1, ease: 'power4.inOut', clearProps: 'clipPath,opacity' },
            '-=0.25'
        );
        if (ghost) tl.from(ghost, { opacity: 0, scale: 1.08, filter: 'blur(6px)', duration: 1.2, ease: 'power2.out' }, '-=0.9');
        tl.from(copy, { y: 22, opacity: 0, duration: 0.8, stagger: 0.09, ease: 'power3.out', clearProps: 'all' }, '-=0.8');
        if (strokes.length) tl.to(strokes, { strokeDashoffset: 0, duration: 1.1, stagger: 0.07, ease: 'power2.inOut' }, '-=0.9');
        if (dots.length) tl.to(dots, { opacity: 1, duration: 0.4, stagger: 0.08 }, '-=0.3');

        // Ghost year drifts at its own pace
        if (ghost && !prefersReducedMotion) {
            gsap.fromTo(ghost,
                { yPercent: 16 },
                {
                    yPercent: -16,
                    ease: 'none',
                    scrollTrigger: { trigger: era, start: 'top bottom', end: 'bottom top', scrub: true }
                }
            );
        }
    });
})();

/* ==== MASTERPIECE LAYER — global feel ==== */

/* --- Chapter rail: fixed act navigation --- */
(() => {
    if (window.innerWidth <= 1220) return;
    const chapters = [
        ['#hero', 'Intro'],
        ['#architect-profile', 'Architect'],
        ['#philosophy', 'Philosophy'],
        ['#projects', 'Work'],
        ['#record', 'Record'],
        ['#about', 'Story'],
        ['#human', 'Human'],
        ['#contact', 'Contact']
    ].filter(([sel]) => document.querySelector(sel));
    if (!chapters.length) return;

    const rail = document.createElement('nav');
    rail.className = 'chapter-rail';
    rail.setAttribute('aria-label', 'Chapters');

    chapters.forEach(([sel, name], i) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'cr-item hover-target';
        item.innerHTML =
            '<span class="cr-label"><span class="cr-num">' + String(i + 1).padStart(2, '0') + '</span>' + name + '</span>' +
            '<span class="cr-tick"></span>';
        item.addEventListener('click', () => {
            lenis.scrollTo(sel, { offset: -20, duration: 1.6 });
        });
        rail.appendChild(item);

        ScrollTrigger.create({
            trigger: sel,
            start: 'top 55%',
            end: 'bottom 55%',
            onToggle: (self) => item.classList.toggle('is-active', self.isActive)
        });
    });

    document.body.appendChild(rail);
    if (window.__attachCursorHover) window.__attachCursorHover(rail);
})();

/* --- Magnetic CTAs with press feedback --- */
(() => {
    if (window.innerWidth <= 960 || prefersReducedMotion) return;
    document.querySelectorAll('.btn, .nav-cta').forEach(el => {
        const strength = 0.32;
        el.addEventListener('mousemove', (e) => {
            const r = el.getBoundingClientRect();
            gsap.to(el, {
                x: (e.clientX - r.left - r.width / 2) * strength,
                y: (e.clientY - r.top - r.height / 2) * strength,
                duration: 0.45,
                ease: 'power2.out'
            });
        });
        el.addEventListener('mouseleave', () => {
            gsap.to(el, { x: 0, y: 0, duration: 0.8, ease: 'elastic.out(1, 0.45)' });
        });
        el.addEventListener('pointerdown', () => {
            gsap.to(el, { scale: 0.96, duration: 0.15, ease: 'power2.out' });
        });
        el.addEventListener('pointerup', () => {
            gsap.to(el, { scale: 1, duration: 0.35, ease: 'power2.out' });
        });
    });
})();
