/* ============================================================
   01 · Philosophy — motion
   The headline sets word by word; the story inks itself in as it
   is read (reading reveal in js/redesign.js); the principles
   arrive on rules that draw across; the signature writes itself.
   All once. Reduced motion: everything is simply there.
   ============================================================ */
(() => {
    'use strict';

    const section = document.getElementById('philosophy');
    if (!section || !section.querySelector('.philo-inner')) return;
    if (!window.gsap || !window.ScrollTrigger) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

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

    /* Headline */
    const title = section.querySelector('.philo-title');
    if (title) {
        const words = splitWords(title, 'pw');
        gsap.set(words, { yPercent: 115, rotate: 3 });
        gsap.to(words, {
            yPercent: 0, rotate: 0, duration: 1.3, stagger: 0.06, ease: 'expo.out',
            scrollTrigger: { trigger: title, start: 'top 82%', once: true }
        });
    }

    /* Principles */
    const list = section.querySelector('.philo-principles');
    if (list) {
        const items = list.querySelectorAll('.pr-n, .pr-title, .pr-body');
        list.classList.add('rules-pending');
        gsap.set(items, { opacity: 0, y: 18 });
        gsap.timeline({ scrollTrigger: { trigger: list, start: 'top 82%', once: true } })
            .add(() => list.classList.replace('rules-pending', 'rules-drawn'), 0)
            .to(items, { opacity: 1, y: 0, duration: 0.9, stagger: 0.05, ease: 'expo.out' }, 0.25);
    }

    /* Signature writes itself left → right */
    const sig = section.querySelector('.signature-handwritten');
    if (sig) {
        gsap.fromTo(sig,
            { clipPath: 'inset(0% 100% 0% 0%)', y: 6 },
            {
                clipPath: 'inset(0% 0% 0% 0%)', y: 0, duration: 1.9, ease: 'power2.inOut',
                scrollTrigger: { trigger: sig, start: 'top 90%', once: true }
            });
    }
})();
