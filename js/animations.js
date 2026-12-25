/* ─── Premium Section Reveals ─── */
splitTitle('.section-title');
gsap.utils.toArray('.section-title').forEach(el => {
    gsap.from(el.querySelectorAll('.line-inner'), {
        scrollTrigger: { trigger: el, start: 'top 85%', toggleActions: 'play none none reverse' },
        yPercent: 120,
        duration: 1.2,
        stagger: 0.1,
        ease: 'power4.out'
    });
});

gsap.utils.toArray('.philosophy-label, .story-quote, .img-wrapper figcaption, .human-chips .chip, .social-link').forEach(el => {
    gsap.from(el, {
        scrollTrigger: { trigger: el, start: 'top 88%', toggleActions: 'play none none reverse' },
        y: 30, opacity: 0, duration: 1, ease: 'power3.out'
    });
});

gsap.utils.toArray('.hg-img').forEach(el => {
    gsap.fromTo(el,
        { clipPath: 'polygon(0% 100%, 100% 100%, 100% 100%, 0% 100%)' },
        {
            scrollTrigger: { trigger: el, start: 'top 80%', toggleActions: 'play none none reverse' },
            clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
            duration: 1.4,
            ease: 'expo.inOut'
        }
    );
    gsap.from(el.querySelector('img'), {
        scrollTrigger: { trigger: el, start: 'top 80%', toggleActions: 'play none none reverse' },
        scale: 1.3,
        duration: 1.4,
        ease: 'expo.inOut'
    });
    
    // Ongoing scroll parallax zoom
    gsap.to(el.querySelector('img'), {
        scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true },
        scale: 1.15,
        ease: 'none'
    });
});

/* ─── Premium Zooming Entry Timeline for Pillars ─── */
const pillarsTl = gsap.timeline({
    scrollTrigger: {
        trigger: '#pillars',
        start: 'top 75%',
        toggleActions: 'play none none reverse'
    }
});

// 1. Container deep zoom-in & settle
pillarsTl.fromTo('.pillars-inner', 
    { scale: 0.88, opacity: 0, filter: 'blur(15px)', y: 120, rotateX: 5 }, 
    { scale: 1, opacity: 1, filter: 'blur(0px)', y: 0, rotateX: 0, duration: 1.8, ease: 'expo.out' }
)
// 2. Header elements cascade in
.fromTo('.pillars-head',
    { y: 40, opacity: 0, scale: 0.98 },
    { y: 0, opacity: 1, scale: 1, duration: 1.2, ease: 'power4.out' },
    '-=1.4'
)
// 3. Grid container fades in
.fromTo('.pillars-grid',
    { y: 50, opacity: 0 },
    { y: 0, opacity: 1, duration: 1.2, ease: 'power4.out' },
    '-=1.2'
);

// 4. Staggered 3D reveal for individual pillar cards
const pillarCards = document.querySelectorAll('.pillar');
gsap.fromTo(pillarCards, 
    { y: 80, scale: 0.92, opacity: 0, rotateY: 10, rotateX: 5 },
    { 
        y: 0, scale: 1, opacity: 1, rotateY: 0, rotateX: 0, 
        duration: 1.4, 
        stagger: 0.15, 
        ease: 'power4.out',
        scrollTrigger: {
            trigger: '.pillars-grid',
            start: 'top 85%',
            toggleActions: 'play none none reverse'
        }
    }
);

// Also fade in internal card elements for a cohesive luxurious feel
pillarCards.forEach((card, i) => {
    gsap.fromTo(card.children, 
        { y: 30, opacity: 0 },
        { 
            y: 0, opacity: 1, 
            duration: 1, 
            stagger: 0.1, 
            ease: 'power3.out',
            delay: i * 0.15,
            scrollTrigger: {
                trigger: '.pillars-grid',
                start: 'top 85%',
                toggleActions: 'play none none reverse'
            }
        }
    );
});


/* ─── Solid Block Card Entrance ─── */
gsap.utils.toArray('.solid-block').forEach(block => {
    gsap.from(block, {
        scrollTrigger: { trigger: block, start: 'top 90%', toggleActions: 'play none none reverse' },
        y: 100,
        opacity: 0,
        scale: 0.98,
        duration: 1.4,
        ease: 'power4.out'
    });
});

/* ─── Count-up numbers (stats + record card metrics) ─── */
const countUp = (el) => {
    const target = parseFloat(el.dataset.count);
    const isDecimal = target % 1 !== 0;
    const obj = { val: 0 };
    gsap.to(obj, {
        val: target,
        duration: 2,
        ease: 'power3.out',
        onUpdate: () => {
            el.textContent = isDecimal ? obj.val.toFixed(1) : Math.floor(obj.val);
        }
    });
};
gsap.utils.toArray('.stat-num, .rc-num').forEach(el => {
    ScrollTrigger.create({
        trigger: el,
        start: 'top 90%',
        once: true,
        onEnter: () => countUp(el),
    });
});



/* ─── Gallery parallax (human section) ─── */
gsap.utils.toArray('.hg-img img').forEach((img) => {
    gsap.to(img, {
        scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true },
        yPercent: 10, ease: 'none'
    });
});


/* ─── Pillar magnetic icon ─── */
if (window.innerWidth > 960 && !prefersReducedMotion) {
    document.querySelectorAll('.pillar').forEach(pillar => {
        const icon = pillar.querySelector('.pillar-icon');
        pillar.addEventListener('mousemove', (e) => {
            const rect = pillar.getBoundingClientRect();
            const x = e.clientX - rect.left - rect.width / 2;
            const y = e.clientY - rect.top - rect.height / 2;
            if (icon) gsap.to(icon, { x: x * 0.12, y: y * 0.12, duration: 0.6, ease: 'power2.out' });
        });
        pillar.addEventListener('mouseleave', () => {
            if (icon) gsap.to(icon, { x: 0, y: 0, duration: 0.8, ease: 'elastic.out(1, 0.5)' });
        });
    });
}


/* ─── Smooth anchor scrolling via Lenis ─── */
document.querySelectorAll('a[href^="#"]').forEach(a => {
    a.addEventListener('click', (e) => {
        const id = a.getAttribute('href');
        if (id.length > 1 && document.querySelector(id)) {
            e.preventDefault();
            lenis.scrollTo(id, { offset: -40, duration: 1.4 });
        }
    });
});


/* ─── Dynamic Background Colors via ScrollTrigger ─── */
(() => {
    const sections = [
        { id: '#hero', base: '#F3EFE6', high: '#8A6A30', theme: 'light' },
        { id: '#architect-profile', base: '#070A09', high: '#C9A86B', theme: 'dark' },
        { id: '#philosophy', base: '#121A18', high: '#29473C', theme: 'dark' },
        { id: '#pillars', base: '#EFECE4', high: '#8A6A30', theme: 'light' },
        { id: '#projects', base: '#1F2D27', high: '#6ACB8F', theme: 'dark' },
        { id: '#record', base: '#F3EFE6', high: '#8A6A30', theme: 'light' },
        { id: '#about', base: '#121A18', high: '#C9A86B', theme: 'dark' },
        { id: '#human', base: '#F5F2EA', high: '#8A6A30', theme: 'light' },
        { id: '#contact', base: '#0D0D10', high: '#C9A86B', theme: 'dark' }
    ];

    sections.forEach((sec) => {
        const el = document.querySelector(sec.id);
        if (!el) return;
        ScrollTrigger.create({
            trigger: el,
            start: 'top 50%',
            end: 'bottom 50%',
            onEnter: () => {
                if (window.bgNetwork) window.bgNetwork.updateColors(sec.base, sec.high);
                document.body.setAttribute('data-theme', sec.theme);
            },
            onEnterBack: () => {
                if (window.bgNetwork) window.bgNetwork.updateColors(sec.base, sec.high);
                document.body.setAttribute('data-theme', sec.theme);
            }
        });
    });
})();


/* ─── Refresh on load ─── */
window.addEventListener('load', () => ScrollTrigger.refresh());


