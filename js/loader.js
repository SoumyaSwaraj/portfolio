/* ============================================================
   Loader — the tower is the loader
   The hero's paper sheet is on screen from the first paint. As the
   page really loads (scripts running → fonts ready → window load),
   the Scale Tower builds floor by floor at centre stage, turning
   into place; the count and the progress rule follow it. At 100%
   the name sinks away, the camera framing glides the tower to its
   spot beside the headline, and the hero draws itself around it.
   One scene, no curtain.

   Pacing: progress never runs ahead of real loading, never runs
   faster than MIN (so the build reads), and never holds the page
   longer than MAX. Returning visitors get a shorter cut.
   ============================================================ */

const LOADER_REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const LOADER_RETURNING = (() => {
    try { return sessionStorage.getItem('ss-entered') === '1'; } catch (e) { return false; }
})();

/* ─── Split section titles for masked reveal (used by animations.js) ─── */
const splitTitle = (selector) => {
    document.querySelectorAll(selector).forEach(line => {
        const inner = document.createElement('span');
        inner.className = 'line-inner';
        inner.style.display = 'inline-block';
        inner.style.willChange = 'transform';
        while (line.firstChild) inner.appendChild(line.firstChild);
        line.appendChild(inner);
    });
};

(() => {
    const loader = document.getElementById('loader');
    let real = 0.15; // this script is running
    const bump = (v) => { real = Math.max(real, v); };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => bump(0.6));
    if (document.readyState === 'complete') bump(1);
    else window.addEventListener('load', () => bump(1));

    const markEntered = () => {
        try { sessionStorage.setItem('ss-entered', '1'); } catch (e) { /* private mode */ }
    };

    // The loader is the hero, so every visit starts at the top. Browsers
    // may restore a previous scroll position after scripts run (and some
    // libraries reset scrollRestoration), so pin the top when the loader
    // starts and leave position 0 behind when the page unloads.
    const toTop = () => {
        if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
        window.scrollTo(0, 0);
        if (typeof lenis !== 'undefined') lenis.scrollTo(0, { immediate: true, force: true });
    };
    window.addEventListener('beforeunload', toTop);
    // Restoration can land late (after DOMContentLoaded), so while the
    // loader runs, any scroll away from the top is undone.
    const holdTop = () => { if (document.body.classList.contains('loading') && window.scrollY !== 0) toTop(); };
    window.addEventListener('scroll', holdTop, { passive: true });

    // Everything below needs every script on the page (HeroBlueprint loads last)
    document.addEventListener('DOMContentLoaded', () => {
        const HB = window.HeroBlueprint || null;
        toTop();

        // Global particle world: create it now and park its camera at the
        // hero orbit; it stays unrendered until the hero sheet lifts.
        try {
            const bg = window.WebGLJourney.initWebGLBackground();
            window.bgNetwork = bg;
            if (bg) bg.state.cameraZ = bg.getHeroCameraZ();
        } catch (e) {
            document.body.classList.add('no-webgl');
        }

        /* — Reduced motion: straight to the composed page — */
        if (LOADER_REDUCED || !window.gsap) {
            if (HB) HB.setBuild(1);
            document.body.classList.remove('loading');
            if (loader) loader.style.display = 'none';
            markEntered();
            return;
        }

        if (typeof lenis !== 'undefined') lenis.stop();

        const numEl = loader && loader.querySelector('.ld-num');
        const dimEl = loader && loader.querySelector('.ld-dim');
        const MIN = LOADER_RETURNING ? 1.3 : 3.0; // seconds for the build to read
        const MAX = 9;                              // never hold the page longer
        const start = performance.now();
        const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        const out = (t) => 1 - Math.pow(1 - t, 3);
        let shown = 0;
        let done = false;

        const finish = () => {
            markEntered();
            if (HB) HB.compose();
            gsap.set('.nav-brand', { x: -16, opacity: 0 });
            gsap.set('.nav-links .nav-link', { y: -12, opacity: 0 });
            gsap.set('.nav-actions > *', { x: 16, opacity: 0 });

            toTop();
            window.removeEventListener('scroll', holdTop);
            document.body.classList.remove('loading');
            if (typeof lenis !== 'undefined') lenis.start();

            const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });

            // Loader chrome sinks away (CSS intro animation released first,
            // so the inline transforms take over from its fill state)
            if (loader) {
                const lines = loader.querySelectorAll('.ld-line');
                loader.querySelectorAll('.ld-line, .ld-ch').forEach((l) => { l.style.animation = 'none'; });
                tl.to(lines, { yPercent: 112, duration: 0.75, stagger: 0.05, ease: 'power3.in' }, 0);
                if (dimEl) {
                    // the dimension line retracts to the ground as the count fades
                    tl.to(dimEl.querySelector('.ld-count'), { opacity: 0, y: -10, duration: 0.45, ease: 'power2.in' }, 0)
                      .to(dimEl.querySelector('.ld-dim-rule'), { scaleY: 0, transformOrigin: '50% 100%', duration: 0.7, ease: 'power3.inOut' }, 0.05);
                }
                tl.set(loader, { display: 'none' }, 1.3);
            }

            // The tower glides to its place; the sheet draws around it
            if (HB) {
                HB.handoff(tl, 0.15);
                HB.enter(tl, 0.55);
            }

            // Navigation last — the room is lit, the door opens
            tl.to('.nav-brand', { x: 0, opacity: 1, duration: 0.9 }, 1.6);
            tl.to('.nav-links .nav-link', { y: 0, opacity: 1, duration: 0.7, stagger: 0.06 }, 1.7);
            tl.to('.nav-actions > *', { x: 0, opacity: 1, duration: 0.7, stagger: 0.08 }, 1.8);
        };

        const tick = () => {
            const t = (performance.now() - start) / 1000;
            let target = Math.min(real, inOut(Math.min(1, t / MIN)));
            if (t > MAX) target = 1;
            const k = 1 - Math.pow(0.86, gsap.ticker.deltaRatio());
            shown += (target - shown) * k;
            if (target >= 1 && shown > 0.996) shown = 1;

            if (HB) {
                HB.setBuild(shown);
                HB.setSpin(-1.8 * (1 - out(shown))); // turns into its resting angle
            }
            if (numEl) numEl.textContent = String(Math.round(shown * 100));
            // the dimension line measures the build: ground to the newest floor
            const mt = HB && HB.metrics ? HB.metrics() : null;
            if (dimEl && mt && mt.ground > mt.top) {
                const x = Math.min(mt.x, window.innerWidth - (window.innerWidth < 761 ? 84 : 120));
                dimEl.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + mt.top.toFixed(1) + 'px,0)';
                dimEl.style.height = Math.max(0, mt.ground - mt.top).toFixed(1) + 'px';
                if (shown > 0.02) dimEl.classList.add('is-live');
            }

            if (shown >= 1 && !done) {
                done = true;
                gsap.ticker.remove(tick);
                gsap.delayedCall(0.25, finish);
            }
        };
        gsap.ticker.add(tick);
    });
})();
