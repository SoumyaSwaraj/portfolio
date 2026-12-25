(() => {
  const root = document.documentElement;
  // Keep deep links and keyboard navigation instant. Pointer-activated
  // chapter links still use the browser's own smooth scrolling.
  document.addEventListener('click', event => {
    if (event.target.closest('a[href^="#"]')) root.classList.toggle('smooth', event.detail > 0);
  });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const curtain = document.querySelector('.curtain');
  const replay = document.querySelector('#replay');
  const finishIntro = () => root.classList.remove('entering');
  replay.hidden = false;
  replay.addEventListener('click', () => {
    if (!reduced.matches) root.classList.add('entering');
  });
  // A click belongs to the curtain, never to a link underneath the wipe.
  curtain.addEventListener('click', finishIntro);
  curtain.addEventListener('animationend', event => {
    if (event.animationName === 'sweep') finishIntro();
  });
  for (const event of ['keydown', 'wheel', 'touchmove', 'pagehide', 'hashchange']) {
    window.addEventListener(event, finishIntro, { passive: true });
  }
  reduced.addEventListener('change', finishIntro);
  const clocks = document.querySelectorAll('time');
  const localTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit'
  });
  function setTime() {
    const text = localTime.format(new Date()) + ' IST';
    for (const clock of clocks) clock.textContent = text;
  }
  setTime();
  setInterval(setTime, 30000);

  const motion = document.querySelector('#motion');
  motion.hidden = false;
  motion.addEventListener('click', () => {
    const paused = document.body.classList.toggle('paused');
    motion.title = paused ? 'Resume motion' : 'Pause motion';
    motion.setAttribute('aria-label', motion.title);
  });

  const svgNS = 'http://www.w3.org/2000/svg';
  for (const graphic of document.querySelectorAll('.contours')) {
    const portrait = graphic.closest('.portrait');
    for (let i = 0; i < 34; i++) {
      const ellipse = document.createElementNS(svgNS, 'ellipse');
      ellipse.setAttribute('rx', 96 - i * .63);
      ellipse.setAttribute('ry', portrait ? 46 + i*.63 : 25 + i*.9);
      ellipse.setAttribute('transform', `rotate(${i * (portrait ? 3.2 : 5.3) - 38})`);
      graphic.append(ellipse);
    }
  }

  // Keep a native disclosure for tap, Enter, Space and no-script visitors.
  // Mouse and keyboard previews can be pinned by activating the summary.
  const launches = [...document.querySelectorAll('.archive details')];
  const press = document.querySelector('.press');
  const proof = press.querySelector('.proof');
  const detail = press.querySelector('#project-detail');
  press.hidden = false;
  let preview, pinned, illustrated;
  function illustrate(row) {
    if (row === illustrated) return;
    illustrated = row;
    const index = launches.indexOf(row);
    const summary = row.querySelector('summary');
    press.querySelector('b').textContent = String(index + 1).padStart(2, '0');
    press.querySelector('#project-name').textContent = summary.querySelector('b').textContent;
    detail.textContent = row.querySelector('p').textContent;
    const layers = [];
    for (let i = 12; i >= 0; i--) {
      const copy = document.createElementNS(svgNS, 'use');
      copy.setAttribute('href', `#${row.dataset.icon}`);
      copy.setAttribute('width', '80');
      copy.setAttribute('height', '80');
      copy.setAttribute('transform', `translate(${i - 6} ${6 - i})`);
      copy.style.animationDelay = `${i * 14}ms`;
      layers.push(copy);
    }
    proof.replaceChildren(...layers);
  }
  illustrate(launches[0]);
  function expand(row, reveal = false) {
    if (preview && preview !== row) {
      preview.querySelector('p').getAnimations().forEach(animation => animation.cancel());
      preview.open = false;
    }
    preview = row;
    if (row) {
      row.open = true;
      illustrate(row);
      // A tapped row may sit at the bottom of a short screen. Keep the
      // expanded text in view, without moving a mouse hover target.
      if (reveal) row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  }
  for (const row of launches) {
    const summary = row.querySelector('summary');
    const spot = document.createElementNS(svgNS, 'svg');
    const symbol = document.createElementNS(svgNS, 'use');
    symbol.setAttribute('href', `#${row.dataset.icon}`);
    spot.setAttribute('viewBox', '0 0 80 80');
    spot.setAttribute('aria-hidden', 'true');
    spot.append(symbol);
    row.querySelector('p').prepend(spot);
    row.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') expand(row);
    });
    row.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse' || preview !== row) return;
      if (!summary.matches(':focus-visible')) expand(pinned);
    });
    summary.addEventListener('focus', () => {
      if (summary.matches(':focus-visible')) expand(row, true);
    });
    summary.addEventListener('blur', () => {
      if (preview === row) expand(pinned);
    });
    summary.addEventListener('click', event => {
      event.preventDefault();
      pinned = pinned === row ? null : row;
      expand(pinned, true);
    });
    summary.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        pinned = null;
        expand(null);
      }
    });
  }

  const plate = document.querySelector('.plate');
  if ('IntersectionObserver' in window) {
    const visibility = new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) target.classList.toggle('rest', !isIntersecting);
    }, {rootMargin: '48px'});
    for (const node of document.querySelectorAll('.sun, .plate, .portrait, .press, footer')) visibility.observe(node);
  }
  const canvas = plate.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  plate.dataset.index = 0;
  const slider = plate.querySelector('input');
  const name = plate.querySelector('#form');
  const number = plate.querySelector('b');
  const equation = plate.querySelector('.equation');
  const portrait = document.querySelector('.portrait figure');
  const story = document.querySelector('.story');
  const spread = document.querySelector('.interlude');
  const mast = document.querySelector('header');
  const pages = [...document.querySelectorAll('[data-form]')];
  const links = [...document.querySelectorAll('nav a')].map(link => ({
    link, section: document.getElementById(link.hash.slice(1))
  }));
  const mobile = matchMedia('(max-width: 800px)');
  const short = matchMedia('(max-height: 540px)');
  const { PI, cos, sin, sqrt, hypot, abs } = Math;
  const TAU = PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = x => Math.min(1, Math.max(0, x));
  const ease = t => t*t*(3 - 2*t);
  const count = 233;

  // Each chapter is the same family of rings. The centre, two projected
  // axes and depth of each ring travel independently as the reader scrolls.
  function ring(x, y, z, angle, a, b, twist = 0) {
    return [x, y, z, a*cos(angle), a*sin(angle), -b*sin(angle + twist), b*cos(angle + twist)];
  }
  function knot(u) {
    const t = TAU*u;
    const x = sin(t) + 2*sin(2*t);
    const y = cos(t) - 2*cos(2*t);
    const z = -sin(3*t);
    const dx = cos(t) + 4*cos(2*t);
    const dy = -sin(t) + 4*sin(2*t);
    const dz = -3*cos(3*t);
    const roll = .33;
    return ring((x*cos(roll) - y*sin(roll))*.132, (y*cos(roll) + x*sin(roll))*.132,
      z, Math.atan2(-dx, dy) + roll, .104, .104*dz/hypot(dx, dy, dz));
  }
  function bloom(u, i) {
    const t = i*PI*(3 - sqrt(5));
    const r = .385*sqrt(u);
    return ring(r*cos(t), r*sin(t), 1 - 2*u, t + .42, .028 + u*.101, .012 + u*.022);
  }
  function sheets(u) {
    const t = (u - .5)*1.1;
    return ring(0, .385*(.5 - u), 2*u - 1, t, .35, .135, -.32);
  }
  function glyph(u) {
    const t = u*TAU;
    const r = .205 + .144*cos(4*t);
    return ring(r*cos(t), r*sin(t), sin(4*t), 2*t, .15, .09);
  }
  function signal(u) {
    const t = u*TAU;
    return ring(.93*(u - .5), .129*sin(2*t), cos(2*t), .41*cos(t), .015, .12 + .14*(1 + sin(4*t))*.5);
  }
  // Fold the last signal into the elliptical frame around the Goa portrait.
  function frame(u) {
    return ring(0, 0, 2*u - 1, (109*u - 38)*PI/180, .48 - .107*u, .23 + .107*u);
  }
  const forms = [knot, bloom, sheets, glyph, signal, frame].map(shape =>
    Array.from({ length: count }, (_, i) => shape(i/count, i))
  );
  const rings = Array.from({ length: count }, () => new Float32Array(7));

  // Fit the actual projected outline, including the corners of a rotating
  // sheet. An ellipse's radius on one axis is hypot(a, b); a box's is |a|+|b|.
  function fit(phase, radius) {
    const c = cos(phase), s = sin(phase);
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const extent = (a, b) => mix(abs(a) + abs(b), hypot(a, b), radius);
    for (const [x, y, , ax, ay, bx, by] of rings) {
      const cx = x*c - y*s, cy = x*s + y*c;
      const dx = extent(ax*c - ay*s, bx*c - by*s);
      const dy = extent(ax*s + ay*c, bx*s + by*c);
      left = Math.min(left, cx - dx);
      right = Math.max(right, cx + dx);
      top = Math.min(top, cy - dy);
      bottom = Math.max(bottom, cy + dy);
    }
    const size = .95*Math.min(canvas.width/(right - left), canvas.height/(bottom - top));
    ctx.translate(canvas.width/2, canvas.height/2);
    ctx.scale(size, size);
    ctx.translate(-(right + left)/2, -(bottom + top)/2);
    ctx.rotate(phase);
    return size;
  }

  function draw(progress, rotation) {
    const start = Math.floor(progress);
    const end = Math.min(forms.length - 1, start + 1);
    const amount = progress - start;
    const phase = rotation*PI/180 + sin(PI*amount)*[.37, -.9, .55, -.5, .76, 0][start];
    for (let i = 0; i < count; i++) {
      // A radial bloom, a sequential fan of pages and a travelling wave.
      const delay = start === 1 ? 1 - i/count : start === 2 ? (i % 4)/4 : i/count;
      const local = ease(clamp((amount - .21*delay)/.79));
      for (let axis = 0; axis < 7; axis++) {
        rings[i][axis] = mix(forms[start][i][axis], forms[end][i][axis], local);
      }
    }
    rings.sort((a, b) => a[2] - b[2]);
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const layer = 1 - clamp(abs(progress - 2));
    const cool = 1 - clamp(abs(progress - 4));
    const outline = ease(clamp((progress - 4)*1.45));
    const green = 1 - clamp(abs(progress - 1));
    const radius = 1 - .92*layer;
    const size = fit(phase, radius);
    const projection = ctx.getTransform();
    ctx.lineWidth = Math.max(1.5/size, .0028 - .0015*layer - .0012*cool);
    let line = 0;
    for (const [x, y, z, ax, ay, bx, by] of rings) {
      // Retain one in seven curves as the solid wave becomes 34 pen lines.
      if (outline) {
        ctx.globalAlpha = line++ % 7 === 0 ? 1 : 1 - outline;
        if (!ctx.globalAlpha) continue;
      }
      const shade = clamp(.47 + z*.35 + y*.18);
      // Project the path, then stroke in scene coordinates for constant
      // weight without allocating hundreds of Path2D objects each frame.
      ctx.beginPath();
      ctx.transform(ax, ay, bx, by, x, y);
      if (layer === 0) ctx.arc(0, 0, 1, 0, TAU);
      else ctx.roundRect(-1, -1, 2, 2, radius);
      ctx.setTransform(projection);
      if (outline < 1) {
        ctx.fillStyle = `rgba(${255 - green*(60 + 180*shade)},${238 - green*104*shade},${224 - green*(159 - 15*shade)},${(.14 + green*.84)*(1 - outline)})`;
        ctx.fill();
      }
      ctx.strokeStyle = `rgb(${255 - shade*30 - green*218 - cool*198},${106 - shade*78 + green*34},${15 + green*30 + cool*183})`;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  let request = 0;
  let lastProgress, lastRotation, lastPage, lastLink;
  // The seam follows native scrolling. The distant and near crops travel at
  // different rates; neither requires a second canvas or an idle draw loop.
  function turnPage(top) {
    const bounds = spread.getBoundingClientRect();
    if (bounds.bottom <= top || bounds.top >= innerHeight) return;
    if (reduced.matches || document.body.classList.contains('paused') || innerHeight < 610) {
      spread.style.removeProperty('--open');
      spread.style.removeProperty('--depth');
      spread.style.removeProperty('--inscription');
      return;
    }
    const travel = clamp((innerHeight - bounds.top) / bounds.height);
    const open = ease(clamp((travel - .08) / .75));
    spread.style.setProperty('--open', open.toFixed(4));
    spread.style.setProperty('--depth', ease(clamp((travel - .2) / .8)).toFixed(4));
    spread.style.setProperty('--inscription', ease(clamp((open - .56) / .22)).toFixed(4));
  }
  function update() {
    request = 0;
    const top = short.matches ? 0 : mast.offsetHeight;
    const fixed = mobile.matches && !short.matches ? plate.offsetHeight : 0;
    const baseline = top + fixed;
    const height = Math.max(1, innerHeight - baseline);
    turnPage(top);
    const atBottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const current = atBottom ? links.at(-1) : links.findLast(({ section }) =>
      section.getBoundingClientRect().top <= top + height*.32 + (section.id === 'work' ? fixed : 0));
    const storyBounds = story.getBoundingClientRect();
    if (storyBounds.top < innerHeight && storyBounds.bottom > 0) {
      const lift = clamp((storyBounds.top - top) / height);
      portrait.style.setProperty('--lift', `${reduced.matches ? 0 : 14*lift}%`);
    }
    if (current !== lastLink) {
      lastLink?.link.removeAttribute('aria-current');
      current?.link.setAttribute('aria-current', 'location');
      lastLink = current;
    }
    const bounds = plate.getBoundingClientRect();
    if (bounds.bottom < 0 || bounds.top > innerHeight) return;
    const ratio = Math.min(2, Math.max(1, devicePixelRatio), 1200/Math.max(canvas.clientWidth, canvas.clientHeight));
    const width = Math.round(canvas.clientWidth*ratio);
    const heightPx = Math.round(canvas.clientHeight*ratio);
    if (canvas.width !== width || canvas.height !== heightPx) {
      canvas.width = width;
      canvas.height = heightPx;
      lastProgress = undefined;
    }
    let progress = 0;
    let side = 0;
    let scale = 1;
    let fade = 1;
    // A short phone in landscape uses inline project images rather than a
    // sticky stage. Keep the opening portrait there as it scrolls offscreen.
    const chapters = mobile.matches && short.matches ? 1 : pages.length;
    for (let i = 1; i < chapters; i++) {
      // Mobile opening copy flows around the portrait (display: contents).
      const span = i === 1 ? pages[i].offsetTop - baseline : pages[i - 1].offsetHeight;
      const interval = Math.max(1, Math.min(height, span));
      const distance = (pages[i].getBoundingClientRect().top - baseline) / interval;
      const t = clamp((.89 - distance)/.76);
      progress += ease(t);
      if (!mobile.matches && !reduced.matches && pages[i].classList.contains('reverse') !== pages[i - 1].classList.contains('reverse')) {
        // Cross at the clear seam between columns. Retract the controls
        // so neither a link nor a paragraph passes under a moving slider.
        const transfer = ease(clamp((.59 - distance)/.28));
        side += pages[i].classList.contains('reverse') ? transfer : -transfer;
        const spread = ease(clamp((abs(distance - .45) - .1)/.32));
        scale = Math.min(scale, .16 + spread*.84);
        fade = Math.min(fade, clamp((spread - .68)/.32));
      }
      if (distance > -1 && distance < 1.3) {
        const enter = reduced.matches ? 1 : ease(clamp((1 - distance)/.75));
        pages[i].style.setProperty('--rise', `${(1 - enter)*28}px`);
        pages[i].style.setProperty('--measure', enter);
      }
    }
    const index = Math.round(progress);
    if (index !== lastPage) {
      name.textContent = pages[index].dataset.form;
      number.textContent = `Fig. 0${index + 1}`;
      equation.textContent = pages[index].dataset.equation;
      plate.dataset.index = index;
      lastPage = index;
    }
    if (reduced.matches) progress = index;
    else if (progress === pages.length - 1) {
      const fold = ease(clamp((innerHeight - storyBounds.top) / (innerHeight - top) * 1.55));
      progress += fold;
      fade *= 1 - fold;
      scale *= 1 - .22*fold;
    }
    plate.style.translate = `${-100*side}% 0`;
    plate.style.scale = scale;
    plate.style.setProperty('--controls', fade);
    if (index <= 3) {
      plate.style.setProperty('--product', ease(1 - clamp(abs(progress - index)*2)));
    }
    plate.classList.toggle('transferring', fade < .5);
    if (progress === lastProgress && lastRotation === slider.value) return;
    draw(progress, Number(slider.value));
    lastProgress = progress;
    lastRotation = slider.value;
  }
  function schedule() {
    if (!request) request = requestAnimationFrame(update);
  }
  let drag;
  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { start: event.clientX, initial: Number(slider.value) };
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag || !canvas.hasPointerCapture(event.pointerId)) return;
    const angle = drag.initial + 360*(event.clientX - drag.start)/canvas.clientWidth;
    slider.value = angle - 360*Math.round(angle/360);
    schedule();
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null });
  slider.addEventListener('input', schedule);
  motion.addEventListener('click', schedule);
  reduced.addEventListener('change', schedule);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  new ResizeObserver(schedule).observe(document.querySelector('.sequence'));
  update();
})();
