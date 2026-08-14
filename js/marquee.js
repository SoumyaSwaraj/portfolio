/* ─── Scroll-driven marquees & Kinetic Velocity ─── */
const marqueeSection = document.getElementById('marquee-section');
let isMarqueeHovered = false;

if (marqueeSection) {
    const light = document.getElementById('sm-light');
    marqueeSection.addEventListener('mousemove', (e) => {
        const rect = marqueeSection.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (light) {
            light.style.left = `${x}px`;
            light.style.top = `${y}px`;
        }
    });
    marqueeSection.addEventListener('mouseenter', () => {
        isMarqueeHovered = true;
        marqueeSection.classList.add('is-hovered');
    });
    marqueeSection.addEventListener('mouseleave', () => {
        isMarqueeHovered = false;
        marqueeSection.classList.remove('is-hovered');
    });
}

const setupMarquee = (track, direction = 1, baseSpeed = 0.6, isKinetic = false) => {
    if (!track) return;
    const clone = track.innerHTML;
    track.innerHTML += clone + clone;

    let offset = 0;
    let last = performance.now();
    let scrollVel = 0;
    let lastScroll = window.scrollY;

    const wrapper = isKinetic ? document.getElementById('sm-3d-wrapper') : null;
    const spans = isKinetic ? Array.from(track.querySelectorAll('.sm-solid, .sm-outline')) : [];
    const windowCenter = window.innerWidth / 2;

    lenis.on('scroll', ({ scroll }) => {
        scrollVel = (scroll - lastScroll);
        lastScroll = scroll;
    });

    const render = (now) => {
        const dt = Math.min(now - last, 40);
        last = now;
        
        // Slow down if hovered
        const currentSpeed = (isKinetic && isMarqueeHovered) ? baseSpeed * 0.15 : baseSpeed;
        const delta = (currentSpeed * direction + scrollVel * 0.6 * direction) * (dt / 16);
        
        offset -= delta;
        const maxShift = track.scrollWidth / 3;
        if (offset <= -maxShift) offset += maxShift;
        if (offset > 0) offset -= maxShift;
        
        track.style.transform = `translate3d(${offset}px, 0, 0)`;
        
        // Apply 3D velocity skewing & Overall Zoom In/Out on the wrapper
        if (wrapper && direction === 1) { 
            const mRect = marqueeSection.getBoundingClientRect();
            const centerDist = Math.abs(mRect.top + mRect.height / 2 - window.innerHeight / 2);
            const progress = Math.max(0, 1 - (centerDist / window.innerHeight));
            
            // Zoom in when centered, zoom out when leaving
            const overallScale = gsap.utils.clamp(0.75, 1.05, 0.75 + progress * 0.3);

            const skewX = gsap.utils.clamp(-12, 12, scrollVel * 0.1);
            const scaleY = gsap.utils.clamp(0.95, 1.05, 1 + Math.abs(scrollVel) * 0.0005);
            
            wrapper.style.transform = `scale(${overallScale}) rotateX(8deg) rotateZ(-2deg) skewX(${skewX}deg) scaleY(${scaleY})`;
        }

        // Typography Focus Shifting (Enlarge in center, shrink on edges)
        if (isKinetic && spans.length > 0) {
            spans.forEach(span => {
                const rect = span.getBoundingClientRect();
                const center = rect.left + rect.width / 2;
                const dist = Math.abs(windowCenter - center);
                
                // Scale peaks at 1.15 in the center, drops to 0.75 on the edges
                const scale = gsap.utils.clamp(0.75, 1.15, 1.15 - (dist / windowCenter) * 0.4);
                // Opacity peaks at 1 in the center, drops to 0.25 on the edges
                const opacity = gsap.utils.clamp(0.25, 1, 1 - (dist / windowCenter) * 0.75);
                
                span.style.transform = `scale(${scale})`;
                span.style.opacity = opacity;
                span.style.display = 'inline-block';
                span.style.transformOrigin = 'center center';
            });
        }

        scrollVel *= 0.9;
        requestAnimationFrame(render);
    };
    requestAnimationFrame(render);
};

document.querySelectorAll('[data-marquee]').forEach(t => setupMarquee(t, 1, 0.55, true));
document.querySelectorAll('[data-marquee-reverse]').forEach(t => setupMarquee(t, -1, 0.55, true));

