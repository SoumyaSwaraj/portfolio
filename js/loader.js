/* ─── Loader & Hero 3D Journey ─── */
// Note: initWebGLBackground logic has been moved to js/webgl-journey.js

const simulateLoading = () => {
    const progressText = document.getElementById('progress-text');
    const loader = document.getElementById('loader');
    const sysStatus = document.getElementById('sys-status');
    const overlay = document.querySelector('.loader-bg-overlay');
    document.body.style.overflow = 'hidden';

    // Initialize WebGL
    let bgInstance;
    try {
        bgInstance = window.WebGLJourney.initWebGLBackground();
        window.bgNetwork = bgInstance;
    } catch (e) {
        console.error("WebGL Init failed", e);
    }

    const loaderMessages = [
        "INITIALIZING WORLD GEOMETRY...",
        "STREAMING TEXTURES...",
        "CALIBRATING LIGHTING...",
        "MOUNTING EXPERIENCE..."
    ];

    let messageIndex = 0;
    const textInterval = setInterval(() => {
        if (sysStatus && messageIndex < loaderMessages.length) {
            sysStatus.innerText = loaderMessages[messageIndex++];
        }
    }, 800);

    // Initial Ultra-Premium Loader Animations
    const loaderTl = gsap.timeline();

    // 1. Reveal Background Panels
    loaderTl.to('.loader-panel.panel-left', { scaleX: 0, duration: 1.2, ease: "power4.inOut" }, 0)
            .to('.loader-panel.panel-right', { scaleX: 0, duration: 1.2, ease: "power4.inOut" }, 0);

    // 2. Peripheral Crosses Spin In
    loaderTl.to('.loader-cross', {
        opacity: 1, rotation: 180, scale: 1, duration: 1.5, ease: "back.out(1.5)", stagger: 0.1
    }, 0.5);

    // 3. Typographic Blur & Scale Reveal
    loaderTl.set('.lt-char', { color: 'var(--text-light)', webkitTextStroke: '0px' }, 0.8)
            .fromTo('.lt-char', 
                { filter: 'blur(20px)', scale: 1.5, y: 40, opacity: 0 },
                { filter: 'blur(0px)', scale: 1, y: 0, opacity: 1, duration: 1.2, stagger: 0.08, ease: "power4.out" }, 
                0.8)
            .to('.loader-mask-block', { scaleY: 0, duration: 0 }, 0);

    // 4. Subtitle Fade Up
    loaderTl.to('.ls-char', {
        y: 0, opacity: 1, duration: 0.8, ease: "back.out(2)", stagger: 0.05
    }, 1.8);

    const progressObj = { value: 0 };
    gsap.to(progressObj, {
        value: 100,
        duration: 4.5, // Extended for more dramatic loader
        ease: 'power2.inOut',
        onUpdate: () => {
            if (progressText) progressText.innerText = Math.floor(progressObj.value).toString().padStart(2, '0');
        },
        onComplete: () => {
            clearInterval(textInterval);
            if (sysStatus) sysStatus.innerText = "SYSTEM SECURE // ENTRANCE GRANTED";

            const outTl = gsap.timeline();
            
            // Text exits upwards
            outTl.to(".lt-char", {
                y: -150, opacity: 0, stagger: 0.02, duration: 0.8, ease: "power3.in"
            })
            .to(".ls-char, .loader-cross", {
                y: -50, opacity: 0, duration: 0.5, ease: "power3.in"
            }, "-=0.6")
            .to(".loader-cinematic-bottom", {
                y: 50, opacity: 0, duration: 0.6, ease: "power4.inOut"
            }, "-=0.4")
            .to(overlay, {
                opacity: 0, duration: 1.0, ease: "power3.inOut"
            }, "-=0.2")
            // CAMERA SWOOP: Fall into the hero section
            .to(bgInstance.state, {
                cameraZ: bgInstance.getHeroCameraZ(), // Target distance for hero section
                duration: 2.5,
                ease: "power4.inOut"
            }, "-=1.0")
            .to(loader, {
                autoAlpha: 0,
                duration: 0.1,
                onComplete: () => {
                    loader.style.display = 'none';
                    document.body.style.overflow = '';
                    initHero();
                    initInteractiveCover();
                }
            });
        }
    });
};

/* ─── Split hero title lines for masked reveal ─── */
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

/* ─── Hero entrance ─── */
const initHero = () => {
    document.body.classList.remove('loading');

    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });

    // Headline wins. Everything else is deferential.
    // Airy, cinematic horizontal sweep entrance
    tl.from('.cht-word-wrap', { 
        x: -80,
        opacity: 0,
        filter: 'blur(20px)',
        duration: 2.2,
        stagger: 0.15,
        ease: "power3.out"
    })
      .from('.hero-eyebrow, .hero-meta', { y: 15, opacity: 0, duration: 0.8, stagger: 0.1 }, '-=0.9')
      .from('.hero-glass-box', { rotationX: -90, transformOrigin: "top center", opacity: 0, duration: 1.2, ease: "back.out(1.7)" }, '-=0.7')
      .from('.hero-role, .hero-lede, .hg-micro', { y: 15, opacity: 0, duration: 1.0, stagger: 0.15 }, '-=0.9')
      .from('.nav-brand', { x: -20, opacity: 0, duration: 1, ease: 'power3.out' }, '-=1.0')
      .from('.nav-links .nav-link', { y: -10, opacity: 0, duration: 0.8, stagger: 0.1, ease: 'power3.out' }, '-=0.8')
      .from('.nav-actions > *', { x: 20, opacity: 0, duration: 0.8, stagger: 0.1, ease: 'power3.out' }, '-=0.8');
      
    const ctaRows = document.querySelectorAll('.hero-cta-row > *');
    if (ctaRows.length) {
        tl.from(ctaRows, { y: 10, opacity: 0, duration: 0.8, stagger: 0.1 }, '-=0.8');
    }
};

window.addEventListener('load', simulateLoading);

