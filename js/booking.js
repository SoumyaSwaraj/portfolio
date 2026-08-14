/* ─── Cal.com Booking Modal ─── */
(() => {
    const modal = document.getElementById('booking-modal');
    if (!modal) return;

    const openTriggers  = document.querySelectorAll('[data-book-trigger]');
    const closeTriggers = document.querySelectorAll('[data-book-close]');

    let calLoaded = false;

    const loadCal = () => {
        if (calLoaded) return;
        calLoaded = true;
        (function (C, A, L) {
            let p = function (a, ar) { a.q.push(ar); };
            let d = C.document;
            C.Cal = C.Cal || function () {
                let cal = C.Cal; let ar = arguments;
                if (!cal.loaded) { cal.ns = {}; cal.q = cal.q || []; d.head.appendChild(d.createElement("script")).src = A; cal.loaded = true; }
                if (ar[0] === L) {
                    const api = function () { p(api, arguments); };
                    const namespace = ar[1];
                    api.q = api.q || [];
                    if (typeof namespace === "string") {
                        cal.ns[namespace] = cal.ns[namespace] || api;
                        p(cal.ns[namespace], ar);
                        p(cal, ["initNamespace", namespace]);
                    } else p(cal, ar);
                    return;
                }
                p(cal, ar);
            };
        })(window, "https://app.cal.com/embed/embed.js", "init");

        Cal("init", "soumya", { origin: "https://app.cal.com" });
        Cal.ns.soumya("inline", {
            elementOrSelector: "#my-cal-inline-soumya",
            config: { layout: "month_view", useSlotsViewOnSmallScreen: "true" },
            calLink: "evergrow/soumya",
        });
        Cal.ns.soumya("ui", {
            cssVarsPerTheme: {
                light: { "cal-brand": "#292929" },
                dark:  { "cal-brand": "#D5B473" }
            },
            hideEventTypeDetails: false,
            layout: "month_view"
        });
    };

    const openModal = () => {
        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('modal-open');
        lenis.stop();
        loadCal();
    };

    const closeModal = () => {
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');
        lenis.start();
    };

    openTriggers.forEach(btn => btn.addEventListener('click', openModal));
    closeTriggers.forEach(btn => btn.addEventListener('click', closeModal));

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
    });
})();

