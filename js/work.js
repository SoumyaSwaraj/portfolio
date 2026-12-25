/* ============================================================
   Selected Work · Case Files — motion
   1. Index: the active file lights up as you read it; a gold
      filament fills dot to dot through the whole set; clicking
      an entry glides to that file.
   2. Files: each case unfolds once — the file lifts onto the
      desk, its tab rises, the headline sets, metrics count up
      and the problem → build → result rules draw themselves.
   3. Depth: the outlined case number drifts against the scroll.
   Reduced motion: everything is simply there.
   ============================================================ */
(() => {
    'use strict';

    const section = document.getElementById('projects');
    if (!section || !section.classList.contains('work')) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasGsap = !!(window.gsap && window.ScrollTrigger);
    const index = section.querySelector('.work-index');
    const list = section.querySelector('.wi-list');
    const track = section.querySelector('.wi-track');
    const fill = section.querySelector('.wi-fill');
    const casesWrap = section.querySelector('.work-cases');
    const cases = Array.from(section.querySelectorAll('.case'));
    const items = Array.from(section.querySelectorAll('.wi-item'));

    /* ─── 1. Index ─── */
    const setActive = (i) => {
        items.forEach((it, j) => {
            const on = i === j;
            it.classList.toggle('is-active', on);
            if (on) it.setAttribute('aria-current', 'step');
            else it.removeAttribute('aria-current');
        });
    };

    // Place the progress track from the first dot to the last
    const measureTrack = () => {
        if (!index || !track || !items.length) return;
        if (getComputedStyle(items[0], '::before').display === 'none') {
            index.classList.remove('is-measured');
            return;
        }
        const base = index.getBoundingClientRect().top;
        const dot = (it) => {
            const r = it.getBoundingClientRect();
            const top = parseFloat(getComputedStyle(it, '::before').top) || 0;
            return r.top - base + top + 4; // 8px dot → centre
        };
        const a = dot(items[0]);
        const b = dot(items[items.length - 1]);
        track.style.top = a + 'px';
        track.style.height = Math.max(0, b - a) + 'px';
        track.style.left = (list ? list.offsetLeft : 0) + 'px';
        index.classList.add('is-measured');
    };
    measureTrack();
    window.addEventListener('resize', measureTrack);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureTrack);

    items.forEach((it) => {
        it.addEventListener('click', (e) => {
            const target = document.querySelector(it.getAttribute('href'));
            if (!target) return;
            e.preventDefault();
            if (typeof lenis !== 'undefined') lenis.scrollTo(target, { offset: -110, duration: 1.4 });
            else target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
        });
    });

    if (!hasGsap) return;

    cases.forEach((c, i) => {
        ScrollTrigger.create({
            trigger: c,
            start: 'top 55%',
            end: 'bottom 55%',
            onToggle: (self) => { if (self.isActive) setActive(i); }
        });
    });
    if (fill && casesWrap) {
        ScrollTrigger.create({
            trigger: casesWrap,
            start: 'top 55%',
            end: 'bottom 55%',
            onUpdate: (self) => {
                fill.style.transform = 'scaleY(' + self.progress.toFixed(4) + ')';
            }
        });
    }

    if (reduced) return;

    /* ─── 2. Files unfold, once ─── */
    const countUp = (el) => {
        const raw = el.dataset.to || '0';
        const to = parseFloat(raw);
        const dec = (raw.split('.')[1] || '').length;
        const o = { v: 0 };
        el.textContent = (0).toFixed(dec);
        gsap.to(o, {
            v: to,
            duration: 1.6,
            ease: 'power3.out',
            onUpdate: () => { el.textContent = o.v.toFixed(dec); }
        });
    };

    cases.forEach((c) => {
        const q = (sel) => Array.from(c.querySelectorAll(sel));
        const tl = gsap.timeline({
            defaults: { ease: 'expo.out' },
            scrollTrigger: { trigger: c, start: 'top 84%', once: true }
        });

        tl.from(c, { y: 80, opacity: 0, duration: 1.2 }, 0)
          .from(q('.case-tab'), { yPercent: 100, duration: 0.7, ease: 'power3.out' }, 0.2)
          .from(q('.case-meta > *'), { opacity: 0, y: 8, duration: 0.6, stagger: 0.04 }, 0.3)
          .from(q('.case-title'), { opacity: 0, y: 26, duration: 1 }, 0.36)
          .from(q('.cmx'), { opacity: 0, y: 18, duration: 0.9, stagger: 0.09 }, 0.5)
          .add(() => q('.cmx-val').forEach(countUp), 0.5)
          .from(q('.cs-row'), {
              opacity: 0, y: 14, duration: 0.8, stagger: 0.08, ease: 'power3.out'
          }, 0.62)
          .from(q('.case-note, .case-engines, .case-stack li, .case-link, .aws-item'), {
              opacity: 0, y: 10, duration: 0.6, stagger: 0.035, ease: 'power2.out'
          }, 0.85);

        // Row rules draw left → right in step with the rows
        c.classList.add('rules-pending');
        tl.add(() => c.classList.replace('rules-pending', 'rules-drawn'), 0.6);

        /* ─── 3. Depth: case number drifts against the scroll ─── */
        const mark = c.querySelector('.case-mark');
        if (mark) {
            gsap.fromTo(mark, { yPercent: 35 }, {
                yPercent: -35,
                ease: 'none',
                scrollTrigger: { trigger: c, start: 'top bottom', end: 'bottom top', scrub: true }
            });
        }
    });
})();
