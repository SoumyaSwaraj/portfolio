/* ============================================================
   Cursor
   A dot that sits exactly on the pointer and a ring that follows
   on a spring, stretching slightly along its direction of travel.
   Over anything clickable the ring becomes an inverting lens and
   leans toward the element's centre; primary buttons drift a
   little toward the pointer. The loop sleeps when nothing moves.
   Mouse only — touch and reduced motion keep the native pointer.
   ============================================================ */
(() => {
    'use strict';

    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const el = document.querySelector('.cur');
    if (!el) return;
    const dot = el.querySelector('.cur-dot');
    const ring = el.querySelector('.cur-ring');
    const root = document.documentElement;

    const INTERACTIVE = 'a, button, [role="button"], label, summary, .hover-target';
    const MAGNETIC = '.btn, .nav-cta';

    let px = -100, py = -100;            // pointer
    let rx = -100, ry = -100;            // ring position
    let vx = 0, vy = 0;                  // ring velocity (px/s)
    let target = null;                   // hovered interactive element
    let raf = null, last = 0, enabled = false;

    const enable = () => {
        if (enabled || !fine.matches) return;
        enabled = true;
        root.classList.add('has-cursor');
    };
    const disable = () => {
        if (!enabled) return;
        enabled = false;
        root.classList.remove('has-cursor');
        el.classList.remove('is-live');
    };
    if (fine.addEventListener) {
        fine.addEventListener('change', () => (fine.matches ? enable() : disable()));
    }

    const step = (now) => {
        const dt = last ? Math.min(0.033, (now - last) / 1000) : 0.016;
        last = now;

        // Ring target: the pointer, pulled 30% toward a hovered element's centre
        let tx = px, ty = py;
        if (target) {
            const r = target.getBoundingClientRect();
            tx += ((r.left + r.width / 2) - px) * 0.3;
            ty += ((r.top + r.height / 2) - py) * 0.3;
        }
        // Slightly under-damped spring: responsive, with a hint of life
        const k = 420, c = 2 * Math.sqrt(k) * 0.82;
        vx += ((tx - rx) * k - vx * c) * dt;
        vy += ((ty - ry) * k - vy * c) * dt;
        rx += vx * dt;
        ry += vy * dt;

        const speed = Math.hypot(vx, vy);
        const stretch = target ? 0 : Math.min(speed / 2600, 0.32);
        const angle = Math.atan2(vy, vx);
        ring.style.transform =
            'translate3d(' + rx.toFixed(2) + 'px,' + ry.toFixed(2) + 'px,0)' +
            ' rotate(' + angle.toFixed(3) + 'rad)' +
            ' scale(' + (1 + stretch).toFixed(3) + ',' + (1 - stretch * 0.55).toFixed(3) + ')';

        const settled = Math.abs(tx - rx) < 0.05 && Math.abs(ty - ry) < 0.05 && speed < 1;
        raf = settled ? null : requestAnimationFrame(step);
        if (settled) last = 0;
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(step); };

    window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        enable();
        if (!enabled) return;
        px = e.clientX;
        py = e.clientY;
        if (!el.classList.contains('is-live')) {
            rx = px; ry = py; vx = 0; vy = 0;
            el.classList.add('is-live');
        }
        dot.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0)';
        wake();
    }, { passive: true });

    document.addEventListener('pointerover', (e) => {
        const t = e.target.closest ? e.target.closest(INTERACTIVE) : null;
        target = t;
        el.classList.toggle('is-hover', !!t);
        wake();
    });
    // Leaving the window, or entering an iframe (the booking embed)
    document.addEventListener('pointerout', (e) => {
        if (!e.relatedTarget) el.classList.add('is-hidden');
    });
    document.addEventListener('pointerover', () => el.classList.remove('is-hidden'));
    window.addEventListener('pointerdown', () => el.classList.add('is-down'));
    window.addEventListener('pointerup', () => el.classList.remove('is-down'));

    /* Primary buttons drift gently toward the pointer */
    if (window.gsap) {
        document.querySelectorAll(MAGNETIC).forEach((b) => {
            const xTo = gsap.quickTo(b, 'x', { duration: 0.5, ease: 'power3.out' });
            const yTo = gsap.quickTo(b, 'y', { duration: 0.5, ease: 'power3.out' });
            b.addEventListener('pointermove', (e) => {
                if (!enabled) return;
                const r = b.getBoundingClientRect();
                xTo((e.clientX - r.left - r.width / 2) * 0.22);
                yTo((e.clientY - r.top - r.height / 2) * 0.22);
            });
            b.addEventListener('pointerleave', () => {
                gsap.to(b, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.5)', overwrite: 'auto' });
            });
        });
    }
})();
