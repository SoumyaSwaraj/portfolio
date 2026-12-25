/* ============================================================
   Soumya Swaraj — Motion System
   GSAP + ScrollTrigger + Lenis smooth scroll + Cal.com modal
   ============================================================ */

gsap.registerPlugin(ScrollTrigger);

/* The cinematic loader replays on every visit, so always begin at the top —
   restored deep-scroll positions leave entrance ScrollTriggers stranded. */
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.scrollTo(0, 0);

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ─── Lenis smooth scroll ─── */
const lenis = new Lenis({
    duration: 1.15,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    smoothTouch: false,
});

// Sync Lenis scroll position to GSAP ScrollTrigger every frame
gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
});
gsap.ticker.lagSmoothing(0);

// Keep ScrollTrigger in sync with Lenis virtual scroll
lenis.on('scroll', () => ScrollTrigger.update());

/* ─── Scroll progress bar ─── */
(() => {
    const bar = document.getElementById('scroll-progress-bar');
    if (!bar) return;
    lenis.on('scroll', ({ scroll, limit }) => {
        const p = limit > 0 ? Math.min(1, Math.max(0, scroll / limit)) : 0;
        bar.style.width = (p * 100) + '%';
    });
})();

