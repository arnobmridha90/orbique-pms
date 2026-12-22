// Small touches (styles/micro.css), set up on every page as it comes in:
// - letter roll: the header links roll their letters up when pointed at ([data-roll])
// - selection hop: one pill hops between the links of a group instead of each lighting up ([data-hop])
// - arrow relay: an arrow leaves to the right and the next one comes in from the left ([data-relay])
// - to Sent: a button turns into its done state with a tick ([data-sent], and the copy buttons)
// - pen underline: a hand-drawn line draws itself under words as they come into view ([data-pen])
// - cursor ring: a ring follows a real mouse and grows over things you can press (once per visit)
// The square fill, tracing line, brackets, plus-to-cross and lift and tilt are CSS (and night.ts's tilt).
// Nothing moves with reduced motion; the hover-only ones need a real mouse.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

export function init(signal: AbortSignal) {
  roll();
  hop(signal);
  relay();
  sent(signal);
  pen();
  ring();
}

/** Each letter twice, one above the other; on hover they roll up one after another. */
function roll() {
  document.querySelectorAll<HTMLElement>('[data-roll]').forEach((el) => {
    if (el.dataset.rolled) return;
    const text = el.textContent ?? '';
    el.dataset.rolled = '1';
    el.setAttribute('aria-label', text);
    el.innerHTML = '';
    const box = document.createElement('span');
    box.className = 'roll';
    box.setAttribute('aria-hidden', 'true');
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.className = 'roll-ch';
      s.style.setProperty('--i', String(i));
      s.dataset.ch = ch === ' ' ? '\u00a0' : ch;
      s.textContent = ch === ' ' ? '\u00a0' : ch;
      box.append(s);
    });
    el.append(box);
  });
}

/** One pill per group that hops to the item pointed at, and rests on the current one. */
function hop(signal: AbortSignal) {
  document.querySelectorAll<HTMLElement>('[data-hop]').forEach((group) => {
    const items = () => [...group.querySelectorAll<HTMLElement>(group.dataset.hop || 'a')];
    let pill = group.querySelector<HTMLElement>(':scope > .hop-pill');
    if (!pill) { pill = document.createElement('span'); pill.className = 'hop-pill'; pill.setAttribute('aria-hidden', 'true'); group.prepend(pill); }
    const p = pill;
    const current = () => items().find((a) => a.matches('[aria-current="page"], [aria-current="true"]')) ?? null;
    const to = (el: HTMLElement | null, instant = false) => {
      if (!el || !el.offsetWidth) { p.style.opacity = '0'; return; }
      if (instant || reduced()) p.style.transition = 'none';
      p.style.opacity = '1';
      p.style.width = `${el.offsetWidth}px`;
      p.style.height = `${el.offsetHeight}px`;
      p.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`;
      if (instant || reduced()) { void p.offsetWidth; p.style.transition = ''; }
    };
    to(current(), true);
    group.classList.add('has-hop');
    items().forEach((a) => {
      a.addEventListener('pointerenter', () => to(a), { signal });
      a.addEventListener('focus', () => to(a), { signal });
      a.addEventListener('click', () => setTimeout(() => to(current() ?? a), 0), { signal });
    });
    group.addEventListener('pointerleave', () => to(current()), { signal });
    group.addEventListener('focusout', (e) => { if (!group.contains(e.relatedTarget as Node)) to(current()); }, { signal });
    addEventListener('resize', () => to(current(), true), { signal });
    // a group whose current item changes without a page change (the walk-through's suite chips)
    new MutationObserver(() => requestAnimationFrame(() => to(current()))).observe(group, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  });
}

/** The arrow is drawn twice: one waits off to the left for the other to leave. */
function relay() {
  document.querySelectorAll<HTMLElement>('[data-relay]').forEach((el) => {
    if (el.querySelector('.relay')) return;
    const svg = el.querySelector('svg');
    if (!svg) return;
    const box = document.createElement('span');
    box.className = 'relay';
    box.setAttribute('aria-hidden', 'true');
    svg.replaceWith(box);
    const second = svg.cloneNode(true) as SVGElement;
    svg.classList.add('relay-a'); second.classList.add('relay-b');
    box.append(svg, second);
  });
}

/** A button that has done its job says so for a moment, with a tick drawn in. */
function sent(signal: AbortSignal) {
  document.querySelectorAll<HTMLElement>('[data-sent]').forEach((b) => {
    b.addEventListener('click', (e) => setTimeout(() => {
      // a click the page turned down (the booking form still needs a name) is not sent
      if (e.defaultPrevented) return;
      const label = b.querySelector<HTMLElement>('[data-sent-label]') ?? b.querySelector('span') ?? b;
      if (b.classList.contains('is-sent')) return;
      const was = label.textContent;
      b.classList.add('is-sent');
      label.textContent = b.dataset.sent!;
      setTimeout(() => { b.classList.remove('is-sent'); label.textContent = was; }, 4000);
    }, 0), { signal });
  });
  // the copy buttons change their own words; the tick comes with them
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) => {
    b.addEventListener('click', () => { b.classList.add('is-sent'); setTimeout(() => b.classList.remove('is-sent'), 2000); }, { signal });
  });
}

/** A hand-drawn line under the words, drawn in once they are on screen. */
function pen() {
  const els = [...document.querySelectorAll<HTMLElement>('[data-pen]')];
  els.forEach((el) => {
    if (el.querySelector('.pen')) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'pen'); svg.setAttribute('viewBox', '0 0 300 20'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M3 13 C 60 6, 120 5, 180 8 S 270 14, 297 7');
    path.setAttribute('pathLength', '1');
    svg.append(path);
    el.append(svg);
  });
  if (reduced()) { els.forEach((el) => el.classList.add('pen-on')); return; }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    setTimeout(() => e.target.classList.add('pen-on'), 450);
    io.unobserve(e.target);
  }), { threshold: 0.8 });
  els.forEach((el) => io.observe(el));
}

/** A ring that trails a real mouse, grows over links and buttons, and squeezes when pressed. */
let ringMade = false;
function ring() {
  if (ringMade || reduced() || !mouse()) return;
  ringMade = true;
  const r = document.createElement('div');
  r.className = 'cursor-ring';
  r.setAttribute('aria-hidden', 'true');
  document.body.append(r);
  // the router swaps <body>: keep the ring in whichever body is there
  document.addEventListener('astro:after-swap', () => { if (!r.isConnected) document.body.append(r); });
  let x = -100, y = -100, tx = -100, ty = -100, shown = false;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX; ty = e.clientY;
    if (!shown) { x = tx; y = ty; shown = true; r.classList.add('on'); }
    const t = e.target as Element | null;
    r.classList.toggle('big', !!t?.closest('a, button, summary, [role="button"], label, select'));
    r.classList.toggle('text', !!t?.closest('input, textarea'));
  }, { passive: true });
  addEventListener('pointerdown', () => r.classList.add('down'));
  addEventListener('pointerup', () => r.classList.remove('down'));
  document.documentElement.addEventListener('pointerleave', () => { r.classList.remove('on'); shown = false; });
  const tick = () => {
    x += (tx - x) * 0.22; y += (ty - y) * 0.22;
    r.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
