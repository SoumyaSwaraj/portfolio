/* ─── Strategy Intro Zoom Parallax ─── */
gsap.to('.topo-grid', {
    scrollTrigger: {
        trigger: '.strategy-intro',
        start: 'top bottom',
        end: 'bottom top',
        scrub: true
    },
    scale: 1.4,
    transformOrigin: "center center",
    ease: 'none'
});


/* ─── Premium Strategy Intro Typography Reveal ─── */
const strategyTl = gsap.timeline({
    scrollTrigger: {
        trigger: '.strategy-intro',
        start: 'top 75%',
        toggleActions: 'play none none reverse'
    }
});

strategyTl.fromTo('.strategy-label',
    { y: 30, opacity: 0 },
    { y: 0, opacity: 1, duration: 1, ease: 'power3.out' }
)
.fromTo('.s-word',
    { yPercent: 120, rotateZ: 4, rotateX: -30, opacity: 0, scale: 0.9 },
    { 
        yPercent: 0, rotateZ: 0, rotateX: 0, opacity: 1, scale: 1,
        duration: 1.4, 
        stagger: 0.1, 
        ease: 'expo.out' 
    },
    "-=0.6"
)
.fromTo('.spinning-badge',
    { scale: 0, opacity: 0, rotateZ: -180 },
    { scale: 1, opacity: 1, rotateZ: 0, duration: 1.5, ease: 'elastic.out(1, 0.7)' },
    "-=1"
);


/* ─── Premium Section Reveals ─── */
splitTitle('.section-title:not(#philosophy .section-title)');
gsap.utils.toArray('.section-title:not(#philosophy .section-title)').forEach(el => {
    gsap.from(el.querySelectorAll('.line-inner'), {
        scrollTrigger: { trigger: el, start: 'top 85%', toggleActions: 'play none none reverse' },
        yPercent: 120,
        duration: 1.2,
        stagger: 0.1,
        ease: 'power4.out'
    });
});

// Custom 3D Volumetric Word Reveal for Philosophy Section Title
(() => {
    const philoTitle = document.querySelector('#philosophy .section-title');
    if (philoTitle) {
        const words = philoTitle.innerHTML.trim().split(/(\s+|<br\s*\/?>)/);
        philoTitle.innerHTML = '';
        words.forEach(word => {
            if (word.trim() === '') {
                philoTitle.appendChild(document.createTextNode(word));
            } else if (word.match(/<br\s*\/?>/i)) {
                const br = document.createElement('br');
                philoTitle.appendChild(br);
            } else {
                const wrapper = document.createElement('span');
                wrapper.style.overflow = 'hidden';
                wrapper.style.display = 'inline-block';
                wrapper.style.verticalAlign = 'top';

                const inner = document.createElement('span');
                inner.className = 'philo-word-inner';
                inner.style.display = 'inline-block';
                inner.style.willChange = 'transform, opacity';
                inner.innerHTML = word;

                wrapper.appendChild(inner);
                philoTitle.appendChild(wrapper);
            }
        });

        gsap.fromTo(philoTitle.querySelectorAll('.philo-word-inner'), 
            { yPercent: 110, rotateX: -30, rotateY: 12, opacity: 0, filter: 'blur(8px)', scale: 0.95 },
            { 
                scrollTrigger: {
                    trigger: philoTitle,
                    start: 'top 85%',
                    toggleActions: 'play none none reverse'
                },
                yPercent: 0, 
                rotateX: 0, 
                rotateY: 0, 
                opacity: 1, 
                filter: 'blur(0px)',
                scale: 1,
                duration: 1.1, 
                stagger: 0.04, 
                ease: 'power4.out' 
            }
        );
    }
})();

gsap.utils.toArray('.philosophy-label, .story-quote, .aws-item, .img-wrapper figcaption, .human-chips .chip, .social-link').forEach(el => {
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


/* ─── Solid Block Card Entrance (excluding projects for specific horizontal logic) ─── */
gsap.utils.toArray('.solid-block:not(#projects)').forEach(block => {
    gsap.from(block, {
        scrollTrigger: { trigger: block, start: 'top 90%', toggleActions: 'play none none reverse' },
        y: 100,
        opacity: 0,
        scale: 0.98,
        duration: 1.4,
        ease: 'power4.out'
    });
});

/* ─── Projects Horizontal Scroll & Kinematic Typography ─── */
const mm = gsap.matchMedia();

mm.add("(min-width: 769px)", () => {
    const blocksContainer = document.querySelector('.blocks-container');
    const blocksTrack = document.querySelector('.blocks-track');
    const blocks = gsap.utils.toArray('.brutal-block');
    // Horizontal Stacked Folders Setup
    const totalScroll = blocks.length * window.innerWidth;
    
    // Master Pin Timeline
    const tl = gsap.timeline({
        scrollTrigger: {
            trigger: blocksContainer,
            pin: true,
            pinType: "transform",
            anticipatePin: 1,
            start: "top top",
            end: () => `+=${totalScroll}`,
            scrub: 1.2,
            invalidateOnRefresh: true,
            onEnter:     () => document.body.classList.add('hide-nav'),
            onLeave:     () => document.body.classList.remove('hide-nav'),
            onEnterBack: () => document.body.classList.add('hide-nav'),
            onLeaveBack: () => document.body.classList.remove('hide-nav')
        }
    });

    // Set up Folder Tabs Layout (clip-path)
    const totalTabs = blocks.length;
    const tabW = 100 / totalTabs;

    blocks.forEach((block, i) => {
        // Set CSS variables for side-by-side tabs
        block.style.setProperty('--tab-idx', i);
        block.style.setProperty('--total-tabs', totalTabs);
        
        const S = i * tabW;
        const E = (i + 1) * tabW;
        const slant = 1.5; // vw
        
        const leftSlant = i === 0 ? 0 : S + slant;
        const rightSlant = i === totalTabs - 1 ? 100 : E - slant;
        
        // Physical file folder cutout shape
        const clip = `polygon(0% 8vh, ${S}vw 8vh, ${leftSlant}vw 0%, ${rightSlant}vw 0%, ${E}vw 8vh, 100% 8vh, 100% 100%, 0% 100%)`;
        block.style.setProperty('--folder-clip', clip);
    });

    // Initial Positions for the arc entry
    gsap.set(blocks, { x: "80vw", y: "100vh", rotateZ: 8 });
    gsap.set(blocks[0], { x: 0, y: 0, rotateZ: 0 });

    blocks.forEach((block, i) => {
        // Click to navigate logic
        const tab = block.querySelector('.card-tab');
        if (tab) {
            tab.addEventListener('click', () => {
                const st = tl.scrollTrigger;
                const progress = i / (totalTabs - 1); // 0, 0.25, 0.5, 0.75, 1.0
                const targetScroll = st.start + (progress * (st.end - st.start));
                lenis.scrollTo(targetScroll, { duration: 1.2, ease: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)) });
            });
        }

        if (i === 0) return; // Block 0 is already visible

        // 1. Curved Arc Entry (decoupled X and Y for a real arc)
        // X moves steadily
        tl.to(block, {
            x: 0,
            ease: "power1.out",
            duration: 1
        });
        
        // Y moves quickly then slows down (creating the upward then left curve)
        tl.to(block, {
            y: 0, // all blocks end at y:0
            rotateZ: 0,
            ease: "power3.out",
            duration: 1
        }, "<"); // start at the same time as X

        // 2. Parallax sink the previous block's inner content
        const prevContent = blocks[i-1].querySelector('.block-content');
        if (prevContent) {
            tl.to(prevContent, {
                scale: 0.95,
                opacity: 0, // Fade out completely so it doesn't bleed through
                y: -40,
                ease: "power2.inOut",
                duration: 1
            }, "<"); // sync with slide-in
        }
        
        // Hide previous block's watermark
        const prevNum = blocks[i-1].querySelector('.block-number');
        if (prevNum) {
            tl.to(prevNum, { opacity: 0, duration: 0.5, ease: "power2.inOut" }, "<");
        }

        // 3. Entrance animations for CURRENT block's content (FIXED missing text)
        const title = block.querySelector('.block-title');
        const tag = block.querySelector('.block-tag');
        const textEls = block.querySelectorAll('.block-text > p, .block-text > ul, .impact-pill, .ai-logos-strip, .link-arrow');
        const number = block.querySelector('.block-number');
        const logosGrid = block.querySelectorAll('.aws-certs-grid .aws-item');

        const startLabel = `<0.2`; 

        if (title) tl.fromTo(title, { opacity: 0, y: 50 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out", immediateRender: false }, startLabel);
        if (tag) tl.fromTo(tag, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out", immediateRender: false }, "<0.1");
        if (textEls.length) tl.fromTo(textEls, { opacity: 0, y: 30 }, { opacity: 1, y: 0, stagger: 0.05, duration: 0.6, ease: "power2.out", immediateRender: false }, "<0.1");
        if (number) tl.fromTo(number, { opacity: 0, scale: 0.8, x: 100 }, { opacity: 1, scale: 1, x: 0, duration: 0.8, ease: "power2.out", immediateRender: false }, startLabel);
        if (logosGrid.length) tl.fromTo(logosGrid, { opacity: 0, y: 30 }, { opacity: 1, y: 0, stagger: 0.05, duration: 0.5, immediateRender: false }, startLabel);
    });

    // Cleanup on matchMedia exit
    return () => { 
        document.body.classList.remove('hide-nav'); 
        // Reset properties in case of resize to mobile
        gsap.set(blocks, { clearProps: "x" });
        gsap.set('.block-content, .block-number, .block-title, .block-tag, .block-text > *, .aws-item', { clearProps: "all" });
    };
});

mm.add("(max-width: 768px)", () => {
    /*  Stacking project blocks (Mobile Only)  */
    gsap.utils.toArray('.brutal-block').forEach((block, i, arr) => {
        const tag = block.querySelector('.block-tag');
        const title = block.querySelector('.block-title');
        const text  = block.querySelector('.block-text, .aws-certs-grid');

        if (tag)   gsap.from(tag,   { scrollTrigger: { trigger: block, start: 'top 70%', toggleActions: 'play none none reverse' }, y: 20, opacity: 0, duration: 0.7, ease: 'power3.out' });
        if (title) gsap.from(title, { scrollTrigger: { trigger: block, start: 'top 70%', toggleActions: 'play none none reverse' }, y: 30, opacity: 0, duration: 1, delay: 0.1, ease: 'power4.out' });
        if (text)  gsap.from(text,  { scrollTrigger: { trigger: block, start: 'top 70%', toggleActions: 'play none none reverse' }, y: 30, opacity: 0, duration: 1, delay: 0.2, ease: 'power4.out' });

        // 3D Stacking Effect
        if (i < arr.length - 1) {
            const nextBlock = arr[i + 1];
            gsap.to(block, {
                scrollTrigger: {
                    trigger: nextBlock,
                    start: 'top bottom', // when next block enters the bottom of viewport
                    end: 'top top',      // when next block hits the top
                    scrub: true
                },
                scale: 0.94,
                opacity: 0.3,
                ease: 'none'
            });
        }
    });
});


/* ─── Philosophy body reveal + signature draw ─── */
ScrollTrigger.create({
    trigger: '.philosophy .glass',
    start: 'top 75%',
    onEnter: () => {
        gsap.from('.philosophy-body > *', { y: 30, opacity: 0, duration: 1.2, stagger: 0.15, ease: 'power4.out' });
        
        // Cursive signature self-drawing ink reveal
        gsap.fromTo('.signature-handwritten', 
            { clipPath: 'polygon(0% 0%, 0% 0%, 0% 100%, 0% 100%)', opacity: 0, y: 8 },
            { clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)', opacity: 1, y: 0, duration: 1.8, ease: 'power2.inOut', delay: 0.4 }
        );

        document.querySelector('.signature')?.classList.add('in-view');
    }
});

// Philosophy background marquee parallax & loop
(() => {
    const philoMarquee = document.querySelector('.philo-marquee');
    if (philoMarquee) {
        const text = philoMarquee.innerHTML;
        philoMarquee.innerHTML = `${text} · ${text} · ${text} · ${text}`;
        
        // Continuous slow slide
        gsap.to(philoMarquee, {
            xPercent: -50,
            ease: 'none',
            duration: 40,
            repeat: -1
        });

        // Parallax translation on scroll
        gsap.to(philoMarquee, {
            scrollTrigger: {
                trigger: '.philosophy',
                start: 'top bottom',
                end: 'bottom top',
                scrub: true
            },
            x: -250,
            ease: 'none'
        });
    }
})();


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
        { id: '#hero', base: '#0D0D10', high: '#C9A86B', theme: 'dark' },
        { id: '#architect-profile', base: '#070A09', high: '#C9A86B', theme: 'dark' },
        { id: '#philosophy', base: '#121A18', high: '#29473C', theme: 'dark' },
        { id: '#pillars', base: '#EFECE4', high: '#8A6A30', theme: 'light' },
        { id: '#projects', base: '#1F2D27', high: '#6ACB8F', theme: 'dark' },
        { id: '#record', base: '#0E1513', high: '#29473C', theme: 'dark' },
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


/* ─── Glass card mouse tracking ─── */
document.addEventListener('mousemove', (e) => {
    document.querySelectorAll('.glass-panel').forEach(card => {
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        card.style.setProperty('--mouse-x', `${x}px`);
        card.style.setProperty('--mouse-y', `${y}px`);
    });
});




/* ─── Architectural Mastery Profile Animations (Premium Telemetry) ─── */
(() => {
    const profileSection = document.querySelector('.architect-profile');
    if (!profileSection) return;

    // Split text into characters for premium typography animations
    document.querySelectorAll('.split-chars').forEach(el => {
        const text = el.textContent || '';
        el.innerHTML = '';
        text.split('').forEach((char, index) => {
            const span = document.createElement('span');
            span.className = 'char';
            span.style.display = 'inline-block';
            span.style.willChange = 'transform, opacity, filter';
            span.style.setProperty('--char-index', index);
            span.textContent = char === ' ' ? '\u00A0' : char;
            el.appendChild(span);
        });
    });

    const tl = gsap.timeline({
        scrollTrigger: {
            trigger: profileSection,
            start: 'top 85%',
            toggleActions: 'play none none reverse'
        },
        onComplete: () => {
            profileSection.classList.add('entry-complete');
        },
        onReverseComplete: () => {
            profileSection.classList.remove('entry-complete');
        }
    });

    // 1. Philosophy Label Reveal
    tl.fromTo('.philosophy-label .sep',
        { scaleX: 0, transformOrigin: 'left center' },
        { scaleX: 1, duration: 0.4, ease: 'power3.out' }
    )
    .fromTo('.philosophy-label span:not(.sep)',
        { x: -15, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.4, stagger: 0.05, ease: 'power3.out' },
        '-=0.3'
    )
    // 2. Premium Typography Reveal (Snappy 3D reveal)
    .fromTo('.intro-heading .char', 
        { yPercent: 120, opacity: 0, rotationX: -80, rotationY: 15, scale: 0.7, filter: 'blur(4px)' },
        { yPercent: 0, opacity: 1, rotationX: 0, rotationY: 0, scale: 1, filter: 'blur(0px)', duration: 0.6, stagger: 0.01, ease: 'power4.out' },
        '-=0.3'
    )
    .fromTo('.profile-title .char', 
        { yPercent: 120, opacity: 0, rotationX: -70, z: -100, filter: 'blur(8px)' },
        { yPercent: 0, opacity: 1, rotationX: 0, z: 0, filter: 'blur(0px)', duration: 0.8, stagger: 0.01, ease: 'power4.out' },
        '-=0.5'
    )
    // 2. Image Reveal (start much earlier)
    .fromTo('.profile-image-wrapper',
        { y: 80, scale: 0.9, opacity: 0, filter: 'blur(15px)' },
        { y: 0, scale: 1, opacity: 1, filter: 'blur(0px)', duration: 1.0, ease: 'power4.out' },
        '-=0.7'
    )
    // 3. Telemetry Rings fade in
    .fromTo('.orbit-ring', 
        { scale: 0.6, opacity: 0 }, 
        { scale: 1, opacity: 1, duration: 0.8, stagger: 0.1, ease: 'back.out(1.2)' },
        "-=0.8"
    );

    // ─── Creative Orbit Nodes & Telemetry Setup ───
    const nodes = document.querySelectorAll('.orbit-node');
    const telemetries = document.querySelectorAll('.orbit-telemetry');
    const system = document.querySelector('.orbit-system');
    
    // Config for 2 Rings
    const rings = [
        { radiusX: window.innerWidth < 768 ? 130 : 260, radiusY: window.innerWidth < 768 ? 90 : 180, speed: 0.0018 },
        { radiusX: window.innerWidth < 768 ? 200 : 400, radiusY: window.innerWidth < 768 ? 140 : 280, speed: -0.0012 }
    ];

    nodes.forEach((node, i) => {
        const ringIdx = i % 2;
        const ring = rings[ringIdx];
        node._ring = ring;
        node._angle = (i / nodes.length) * Math.PI * 2;
        node._repelX = 0;
        node._repelY = 0;

        // Custom properties for straight-line entry
        node._entryProgress = 0; // Animates from 0 to 1
        node._baseScale = 0.2;
        node._opacity = 0;
        node._rotation = -90; // Spin in on entry

        gsap.set(node, { opacity: 0 });

        // Dynamic brand glow color assignment and JS-based scale-up hover
        const glowColor = node.getAttribute('data-glow') || 'rgba(201, 168, 107, 0.5)';
        node.addEventListener('mouseenter', () => {
            node.style.setProperty('--glow-color', glowColor);
            gsap.to(node, {
                _baseScale: 1.25,
                duration: 0.4,
                ease: 'power2.out',
                overwrite: 'auto'
            });
        });
        
        node.addEventListener('mouseleave', () => {
            gsap.to(node, {
                _baseScale: 1.0,
                duration: 0.6,
                ease: 'power2.out',
                overwrite: 'auto'
            });
        });
    });

    telemetries.forEach((el, i) => {
        el._angle = (i / telemetries.length) * Math.PI * 2;
        el._radiusX = window.innerWidth < 768 ? 240 : 450;
        el._radiusY = window.innerWidth < 768 ? 160 : 310;
        el._speed = (i % 2 === 0) ? -0.0008 : 0.0005; // Alternating drift speeds
    });

    // Scrubbed timeline for straight-line horizontal entry from left
    const flyInTl = gsap.timeline({
        scrollTrigger: {
            trigger: profileSection,
            start: 'top 85%',
            end: 'top 20%', // Completes when the profile section is fully visible
            scrub: 1.2
        }
    });

    nodes.forEach((node) => {
        flyInTl.to(node, {
            _entryProgress: 1,
            _baseScale: 1.0,
            _opacity: 1,
            _rotation: 0,
            ease: 'power1.out'
        }, 0);
    });

    let mouseX = 0, mouseY = 0;
    document.addEventListener('mousemove', (e) => {
        if (!system) return;
        const rect = system.getBoundingClientRect();
        mouseX = e.clientX - (rect.left + rect.width / 2);
        mouseY = e.clientY - (rect.top + rect.height / 2);
    });

    // Continuous ticker for updating orbit positions and interpolation
    gsap.ticker.add(() => {
        nodes.forEach((node, i) => {
            // Update orbit angle
            node._angle += node._ring.speed;

            // Calculate base orbit target position (elliptical orbit)
            const targetX = Math.cos(node._angle) * node._ring.radiusX;
            const targetY = Math.sin(node._angle) * node._ring.radiusY;

            // Calculate entry line position (all nodes in a horizontal queue coming from off-screen left)
            const startX = -(window.innerWidth / 2 + 150) - (i * 120);
            const startY = 0; // Straight line through the center of the orbit

            // Smoothly interpolate between entry line and circular orbit based on ScrollTrigger progress
            const basePosScaleX = gsap.utils.interpolate(startX, targetX, node._entryProgress);
            const basePosScaleY = gsap.utils.interpolate(startY, targetY, node._entryProgress);

            // Cursor Repulsion logic (liquid flow out)
            const dx = basePosScaleX - mouseX;
            const dy = basePosScaleY - mouseY;
            const dist = Math.sqrt(dx * dx + dy * dy);
            
            const maxDist = 200; // Repel radius
            if (dist < maxDist) {
                const force = Math.pow((maxDist - dist) / maxDist, 2); // Exponential dropoff
                node._repelX += (dx / dist) * force * 15;
                node._repelY += (dy / dist) * force * 15;
            }

            // Spring back friction
            node._repelX *= 0.88;
            node._repelY *= 0.88;

            // Final position is interpolated orbit/line plus repel offset
            const finalX = basePosScaleX + node._repelX;
            const finalY = basePosScaleY + node._repelY;

            // 3D tilt based on horizontal position to create a sense of depth
            const tiltY = (finalX / node._ring.radiusX) * 20;

            // Apply hover scale and repulsion drift
            const speed = Math.sqrt(node._repelX * node._repelX + node._repelY * node._repelY);
            const finalScale = node._baseScale + (speed * 0.02);

            // Set final transforms
            gsap.set(node, { 
                x: finalX, 
                y: finalY, 
                rotateY: tiltY,
                rotationZ: node._rotation,
                scale: finalScale,
                opacity: node._opacity
            });
        });

        // Telemetry floating animations
        telemetries.forEach((el) => {
            el._angle += el._speed;
            const x = Math.cos(el._angle) * el._radiusX;
            const y = Math.sin(el._angle) * el._radiusY;
            gsap.set(el, { x, y, xPercent: -50, yPercent: -50 });
        });
    });
})();

