/* ─── Navbar scroll state ─── */
const heroSection = document.getElementById('hero');

if (heroSection) {
    ScrollTrigger.create({
        trigger: heroSection,
        start: 'bottom top', // when the bottom of hero hits the top of viewport
        onEnter: () => {
            // Hero is out of view, show pill, hide original
            document.querySelector('.navbar').style.opacity = '0';
            document.querySelector('.navbar').style.pointerEvents = 'none';
            document.querySelector('.navbar-pill').classList.add('visible');
        },
        onLeaveBack: () => {
            // Hero is back in view, show original, hide pill
            document.querySelector('.navbar').style.opacity = '1';
            document.querySelector('.navbar').style.pointerEvents = 'auto';
            document.querySelector('.navbar-pill').classList.remove('visible');
        }
    });
}

/* ─── Active nav link highlight ─── */
(() => {
    // Select both sets of links
    const originalLinks = [...document.querySelectorAll('.nav-link')];
    const pillLinks = [...document.querySelectorAll('.nav-pill-link')];
    const allLinks = [...originalLinks, ...pillLinks];

    allLinks.forEach(link => {
        const sel = link.getAttribute('href');
        if (!sel || !sel.startsWith('#')) return;
        const section = document.querySelector(sel);
        if (!section) return;
        ScrollTrigger.create({
            trigger: section,
            start: 'top 40%',
            end: 'bottom 40%',
            onToggle: (self) => link.classList.toggle('active', self.isActive),
        });
    });
})();
