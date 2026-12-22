// The walk-through (components/Tour.astro): a [data-tour-open] button dives the city's camera into the suite's floor,
// the room photos fade in full screen, and the pointer looks around the room. Rooms change with the arrows, the keys,
// a swipe or the room bar; "Back to the tower" (or Escape) fades out and flies the camera back to where it was.
// Without the 3D city (or with reduced motion) it simply fades. Torn down when the next page comes in.
import { gsap } from 'gsap';
import * as city from './city';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function init(dlg: HTMLElement) {
  const d = dlg as HTMLDialogElement;
  const off = new AbortController();
  const signal = off.signal;
  document.addEventListener('astro:before-swap', () => { off.abort(); gsap.ticker.remove(tick); document.documentElement.classList.remove('tour-open'); if (d.open) d.close(); }, { once: true });

  const veil = d.querySelector<HTMLElement>('.tour-veil')!;
  const hint = d.querySelector<HTMLElement>('.tour-hint')!;
  const suites = [...d.querySelectorAll<HTMLElement>('[data-tour-suite]')];
  const chips = [...d.querySelectorAll<HTMLButtonElement>('[data-tour-to]')];
  let closeAsked = false;
  let cur: HTMLElement | null = null, rooms: HTMLElement[] = [], at = 0, back = 'vortex', busy = false, hinted = false;
  // where the room is looked at: -0.5..0.5 each way, eased towards the pointer, with a slow drift when left alone
  let lx = 0, ly = 0, tx = 0, ty = 0, idle = 0;

  const fill = (i: number) => {
    const r = rooms[i];
    const t = r?.querySelector('template');
    if (t) { r.append(t.content.cloneNode(true)); t.remove(); }
  };
  const label = (s: HTMLElement) => s.querySelector<HTMLElement>('[data-tour-label]')!;

  function show(i: number, dir = 1) {
    if (!cur || !rooms.length) return;
    at = (i + rooms.length) % rooms.length;
    fill(at); fill((at + 1) % rooms.length); fill((at - 1 + rooms.length) % rooms.length);
    rooms.forEach((r, k) => r.classList.toggle('on', k === at));
    cur.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b, k) => b.classList.toggle('on', k <= at));
    label(cur).textContent = rooms[at].dataset.name!;
    cur.querySelector('[data-tour-n]')!.textContent = String(at + 1);
    tx = ty = 0; idle = 0;
    const img = rooms[at].querySelector('img');
    // walking into the next room: it comes in a little closer, from the side you went
    if (img && !reduced()) gsap.fromTo(img, { '--walk': 1.1, '--slide': `${dir * 3}%` }, { '--walk': 1, '--slide': '0%', duration: 1.4, ease: 'power3.out', overwrite: true });
  }

  function pick(id: string, room = 0) {
    const s = suites.find((x) => x.dataset.tourSuite === id);
    if (!s) return false;
    suites.forEach((x) => (x.hidden = x !== s));
    cur = s;
    rooms = [...s.querySelectorAll<HTMLElement>('[data-room]')];
    chips.forEach((c) => c.setAttribute('aria-current', String(c.dataset.tourTo === id)));
    if (s.dataset.levels) city.highlight(s.dataset.levels.split(',').map(Number));
    show(room);
    return true;
  }

  async function open(id: string, from: HTMLElement) {
    if (busy || d.open) return;
    busy = true;
    back = from.closest<HTMLElement>('[data-cam]')?.dataset.cam || document.querySelector('main')?.dataset.cam || 'vortex';
    if (!pick(id)) { busy = false; return; }
    d.showModal();
    document.documentElement.classList.add('tour-open');
    gsap.ticker.add(tick);
    const s = cur!;
    const dive = city.isOn() && !reduced();
    if (dive) {
      // the camera flies into the suite's floor; the room fades up as it gets to the window
      city.fly(s.dataset.dive || 'vortex', 1.7);
      await gsap.timeline()
        .fromTo(veil, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'power2.in' }, 0.95)
        .fromTo(s, { opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1, duration: 1.1, ease: 'power3.out' }, 1.25);
    } else {
      gsap.set(veil, { opacity: 1 });
      await gsap.fromTo(s, { opacity: 0 }, { opacity: 1, duration: reduced() ? 0.2 : 0.6 });
    }
    d.classList.add('ready');
    busy = false;
    if (closeAsked) { closeAsked = false; void close(); return; }
    (d.querySelector<HTMLElement>('.tour-arrow.next') ?? d.querySelector<HTMLElement>('[data-tour-back]'))?.focus({ preventScroll: true });
    if (!hinted && !reduced()) { hinted = true; gsap.timeline().to(hint, { opacity: 1, duration: 0.5 }, 0.4).to(hint, { opacity: 0, duration: 0.6 }, 3.2); }
    try { history.replaceState(history.state, '', `#inside-${id}`); } catch { /* fine */ }
  }

  async function close() {
    if (busy && d.open && !d.classList.contains('ready')) { closeAsked = true; return; } // still diving in: leave once in
    if (busy || !d.open || !cur) return;
    busy = true;
    d.classList.remove('ready');
    const s = cur, dive = city.isOn() && !reduced();
    if (dive) city.fly(back, 2);
    await gsap.timeline()
      .to(s, { opacity: 0, scale: dive ? 1.12 : 1, duration: dive ? 0.7 : 0.3, ease: 'power2.in' }, 0)
      .to(veil, { opacity: 0, duration: 0.6 }, dive ? 0.35 : 0.1);
    d.close();
    finish();
  }
  function finish() {
    gsap.ticker.remove(tick);
    document.documentElement.classList.remove('tour-open');
    const main = document.querySelector<HTMLElement>('main');
    city.highlight(main?.dataset.hi ? main.dataset.hi.split(',').map(Number) : null);
    busy = false;
    if (location.hash.startsWith('#inside-')) try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* fine */ }
  }

  // look around: the photo's spare width (or height) follows the pointer, and drifts slowly on its own
  function tick() {
    if (!cur) return;
    const img = rooms[at]?.querySelector<HTMLImageElement>('img');
    if (!img) return;
    idle += gsap.ticker.deltaRatio() / 60;
    const still = reduced();
    const ax = still ? 0 : tx + (idle > 2.5 ? Math.sin(idle * 0.22) * 0.32 : 0);
    const ay = still ? 0 : ty + (idle > 2.5 ? Math.cos(idle * 0.17) * 0.12 : 0);
    lx += (ax - lx) * 0.06; ly += (ay - ly) * 0.06;
    img.style.objectPosition = `${(50 + lx * 100).toFixed(2)}% ${(50 + ly * 100).toFixed(2)}%`;
    const walk = getComputedStyle(img).getPropertyValue('--walk') || '1';
    const slide = getComputedStyle(img).getPropertyValue('--slide') || '0%';
    // zoomed in a little, so there is always room to look around, even when the photo fits the screen
    img.style.transform = `translate(calc(${(-lx * 9).toFixed(2)}% + ${slide}), ${(-ly * 7).toFixed(2)}%) scale(${(1.2 * Number(walk)).toFixed(4)})`;
  }

  const stage = (e: Event) => (e.target as HTMLElement).closest('[data-tour-rooms]');
  let drag: { x: number; y: number; tx: number; ty: number; touch: boolean } | null = null;
  d.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = (e.clientX - drag.x) / innerWidth, dy = (e.clientY - drag.y) / innerHeight;
      if (!drag.touch) { tx = Math.max(-0.5, Math.min(0.5, drag.tx - dx)); ty = Math.max(-0.5, Math.min(0.5, drag.ty - dy)); }
      idle = 0;
      return;
    }
    if (e.pointerType === 'mouse') { tx = e.clientX / innerWidth - 0.5; ty = (e.clientY / innerHeight - 0.5) * 0.8; idle = 0; }
  }, { signal });
  d.addEventListener('pointerdown', (e) => { if (stage(e)) drag = { x: e.clientX, y: e.clientY, tx, ty, touch: e.pointerType !== 'mouse' }; }, { signal });
  d.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, was = drag;
    drag = null;
    // a swipe on a phone moves to the next room
    if (was.touch && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(at + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  }, { signal });
  d.addEventListener('pointercancel', () => { drag = null; }, { signal });

  d.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const step = t.closest<HTMLElement>('[data-step]');
    if (step) { const n = Number(step.dataset.step); show(at + n, n); return; }
    const go = t.closest<HTMLElement>('[data-go]');
    if (go) { const n = Number(go.dataset.go); show(n, n >= at ? 1 : -1); return; }
    const to = t.closest<HTMLElement>('[data-tour-to]');
    if (to && cur && to.dataset.tourTo !== cur.dataset.tourSuite) { switchTo(to.dataset.tourTo!); return; }
    if (t.closest('[data-tour-back]')) { void close(); return; }
    // "Check dates" on the suite's own page: close, then go down to the booking card
    const a = t.closest<HTMLAnchorElement>('a[href]');
    if (a && a.pathname === location.pathname && a.hash) {
      e.preventDefault();
      void close().then(() => document.querySelector(a.hash)?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }));
    }
  }, { signal });
  function switchTo(id: string) {
    if (busy) return;
    busy = true;
    const was = cur!;
    gsap.to(was, { opacity: 0, duration: 0.35, onComplete: () => {
      pick(id);
      if (city.isOn() && !reduced()) city.fly(cur!.dataset.dive || 'vortex', 1.4);
      gsap.fromTo(cur!, { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1, duration: 0.6, ease: 'power2.out', onComplete: () => { busy = false; } });
      try { history.replaceState(history.state, '', `#inside-${id}`); } catch { /* fine */ }
    } });
  }
  d.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); show(at + 1, 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(at - 1, -1); }
  }, { signal });
  // Escape: close the walk-through our way (with the flight back), not the dialog's instant way
  d.addEventListener('cancel', (e) => { e.preventDefault(); void close(); }, { signal });

  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tour-open]');
    if (!b) return;
    e.preventDefault();
    void open(b.dataset.tourOpen!, b);
  }, { signal });

  // a shared link to a suite's walk-through opens it once the page is there
  const m = /^#inside-([a-z0-9-]+)$/.exec(location.hash);
  if (m && suites.some((x) => x.dataset.tourSuite === m[1])) {
    const src = document.querySelector<HTMLElement>(`[data-tour-open="${m[1]}"]`) ?? d;
    void city.ready.then(() => setTimeout(() => void open(m[1], src), 400));
  }
}
