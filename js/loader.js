/* ============================================================
   Signal Aperture entry sequence
   Loader and hero are one conducted scene: the name composes in
   the hero's own type grammar, the counter loads in believable
   steps, then the veil parts while the WebGL camera falls into
   the world and the headline rises out of the landing.

   Easing grammar (shared with the hero entrance):
     entrances  → expo.out
     transitions→ power4.inOut
     exits      → power3.in
   ============================================================ */

const LOADER_REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const LOADER_RETURNING = (() => {
    try { return sessionStorage.getItem('ss-entered') === '1'; } catch (e) { return false; }
})();

const simulateLoading = () => {
    const loader = document.getElementById('loader');
    const progressText = document.getElementById('progress-text');
    const sysStatus = document.getElementById('sys-status');
    document.body.style.overflow = 'hidden';

    // Initialize the WebGL world behind the veil
    let bgInstance = null;
    try {
        bgInstance = window.WebGLJourney.initWebGLBackground();
        window.bgNetwork = bgInstance;
    } catch (e) {
        console.error('WebGL Init failed', e);
        document.body.classList.add('no-webgl');
    }

    const setStatus = (msg) => { if (sysStatus) sysStatus.innerText = msg; };
    const setCount = (v) => {
        if (progressText) progressText.innerText = Math.floor(v).toString().padStart(2, '0');
    };
    const finishLoader = () => {
        loader.style.display = 'none';
        document.body.style.overflow = '';
        try { sessionStorage.setItem('ss-entered', '1'); } catch (e) { /* private mode */ }
    };

    /* — Reduced motion: no theatrics, straight to the composed page — */
    if (LOADER_REDUCED) {
        setCount(100);
        setStatus('ENTRANCE GRANTED');
        if (bgInstance) bgInstance.state.cameraZ = bgInstance.getHeroCameraZ();
        document.body.classList.remove('loading');
        document.querySelector('.hero-title')?.classList.add('sparks-live');
        gsap.to(loader, {
            autoAlpha: 0, duration: 0.5, delay: 0.3, onComplete: () => {
                finishLoader();
                initInteractiveCover();
            }
        });
        return;
    }

    /* — Time scale: returning visitors get the short cut of the same film — */
    const T = LOADER_RETURNING ? 0.55 : 1;

    const tl = gsap.timeline();

    /* Phase 1 — Composition: frame, signal line, name, tag */
    tl.to('.lf-corner', {
        opacity: 1, duration: 0.5 * T, stagger: 0.07 * T, ease: 'power2.out'
    }, 0);

    tl.to('.sig-line', {
        scaleX: 1, duration: 0.9 * T, ease: 'power4.inOut'
    }, 0.1 * T);

    tl.to('.ln-char', {
        y: 0, duration: 1.15 * T, stagger: 0.045 * T, ease: 'expo.out'
    }, 0.4 * T);

    tl.to('.ltag-rule', { scaleX: 1, duration: 0.7 * T, ease: 'power4.inOut' }, 1.0 * T)
      .fromTo('.ltag',
          { opacity: 0, letterSpacing: '0.52em' },
          { opacity: 1, letterSpacing: '0.34em', duration: 0.9 * T, ease: 'expo.out' },
          1.05 * T);

    /* Phase 2 — Believable load: three-step counter with status beats */
    const progress = { value: 0 };
    tl.call(() => setStatus('ACQUIRING SIGNAL...'), null, 0);
    tl.to(progress, {
        value: 38, duration: 0.55 * T, ease: 'power3.out', onUpdate: () => setCount(progress.value)
    }, 0.45 * T);
    tl.call(() => setStatus('CALIBRATING WORLD GEOMETRY...'), null, 1.05 * T);
    tl.to(progress, {
        value: 66, duration: 0.6 * T, ease: 'power2.inOut', onUpdate: () => setCount(progress.value)
    }, 1.25 * T);
    tl.call(() => setStatus('LINKING PARTICLE FIELD...'), null, 1.95 * T);
    tl.to(progress, {
        value: 100, duration: 0.55 * T, ease: 'power4.in', onUpdate: () => setCount(progress.value)
    }, 2.15 * T);
    tl.call(() => setStatus('ENTRANCE GRANTED'), null, 2.75 * T);

    /* Phase 3 — Fly-through: the name comes to the lens and dissolves */
    const OUT = 2.95 * T;
    tl.to('.loader-stage', {
        scale: 1.45,
        filter: 'blur(14px)',
        opacity: 0,
        duration: 0.9 * T,
        ease: 'power3.in'
    }, OUT);
    tl.to('.loader-cinematic-bottom, .lf-corner', {
        opacity: 0, duration: 0.45 * T, ease: 'power3.in'
    }, OUT + 0.1 * T);

    /* Phase 4 — Aperture: the veil parts on the horizon seam while the
       camera falls from deep space to the hero's orbit. The page wakes
       mid-part so the headline rises out of the same motion. */
    const PART = OUT + 0.75 * T;
    tl.to('.veil-top', {
        yPercent: -101, duration: 1.15 * T, ease: 'power4.inOut'
    }, PART);
    tl.to('.veil-bottom', {
        yPercent: 101, duration: 1.15 * T, ease: 'power4.inOut'
    }, PART);

    if (bgInstance) {
        tl.to(bgInstance.state, {
            cameraZ: bgInstance.getHeroCameraZ(),
            duration: 2.2 * T,
            ease: 'power4.inOut'
        }, PART - 0.15 * T);
    }

    tl.call(() => { initHero(); }, null, PART + 0.25 * T);

    tl.to(loader, {
        autoAlpha: 0,
        duration: 0.2,
        onComplete: () => {
            finishLoader();
            initInteractiveCover();
        }
    }, PART + 1.2 * T);
};

/* ─── Split hero title lines for masked reveal (used by animations.js) ─── */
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

/* ─── Hero entrance — same easing grammar as the loader ─── */
const initHero = () => {
    // Pre-compose every layer BEFORE the page becomes visible,
    // so nothing flashes in its final position.
    gsap.set('.cht-word-wrap', { yPercent: 118, rotateZ: 2.5 });
    gsap.set('.cht-serif-line .cht-word-wrap', { skewY: 4 });
    gsap.set('.hero-top', { y: -18, opacity: 0 });
    gsap.set('.hero-glass-box', { rotationX: -38, transformOrigin: 'top center', opacity: 0 });
    gsap.set('.hero-role', { y: 16, opacity: 0 });
    gsap.set('.hero-cta-row > *', { y: 16, opacity: 0 });
    gsap.set('.nav-brand', { x: -16, opacity: 0 });
    gsap.set('.nav-links .nav-link', { y: -12, opacity: 0 });
    gsap.set('.nav-actions > *', { x: 16, opacity: 0 });

    document.body.classList.remove('loading');

    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });

    // 1. The headline rises out of the camera landing, line by line.
    tl.to('.cht-word-wrap', {
        yPercent: 0, rotateZ: 0, skewY: 0,
        duration: 1.5,
        stagger: 0.11
    }, 0.05);

    // 2. Sparks ignite once their words have landed.
    tl.call(() => {
        document.querySelector('.hero-title')?.classList.add('sparks-live');
    }, null, 1.05);

    // 3. Chrome composes around the headline — deferential, layered.
    tl.to('.hero-top', { y: 0, opacity: 1, duration: 0.9 }, 0.75);
    tl.to('.hero-glass-box', {
        rotationX: 0, opacity: 1, duration: 1.1, ease: 'back.out(1.4)'
    }, 0.85);
    tl.to('.hero-role', { y: 0, opacity: 1, duration: 0.8 }, 0.95);
    tl.to('.hero-cta-row > *', { y: 0, opacity: 1, duration: 0.8, stagger: 0.08 }, 1.05);

    // 4. Navigation cascades in last — the room is lit, the door opens.
    tl.to('.nav-brand', { x: 0, opacity: 1, duration: 0.9 }, 1.15);
    tl.to('.nav-links .nav-link', { y: 0, opacity: 1, duration: 0.7, stagger: 0.06 }, 1.25);
    tl.to('.nav-actions > *', { x: 0, opacity: 1, duration: 0.7, stagger: 0.08 }, 1.35);
};

window.addEventListener('load', simulateLoading);
