import { BALANCE } from '../data/balance';

export interface InputHandlers {
  /** Под пальцем ратуша: тапы по ней идут сразу при нажатии и повторяются при удержании. */
  isHall(x: number, y: number): boolean;
  hallTap(x: number, y: number): void;
  /** Короткий тап без перетаскивания не по ратуше. */
  tap(x: number, y: number): void;
  /** Курсор/палец движется без нажатия или до начала перетаскивания (призрак стройки). */
  hover(x: number, y: number): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number): void;
}

const DRAG_PX = 10;
const HOLD_DELAY = 350;
const MIN_TAP_INTERVAL = 1000 / 15; // защита от автокликеров

interface Ptr {
  x: number;
  y: number;
  sx: number;
  sy: number;
  dragging: boolean;
  hall: boolean;
}

export function attachInput(el: HTMLElement, h: InputHandlers): { setEnabled(v: boolean): void } {
  const ptrs = new Map<number, Ptr>();
  let enabled = true;
  let lastTap = 0;
  let holdTimer = 0;
  let pinchDist = 0;

  const fireHall = (x: number, y: number) => {
    const now = performance.now();
    if (now - lastTap < MIN_TAP_INTERVAL) return;
    lastTap = now;
    h.hallTap(x, y);
  };

  const stopHold = () => {
    clearTimeout(holdTimer);
    clearInterval(holdTimer);
    holdTimer = 0;
  };

  const startHold = (p: Ptr) => {
    stopHold();
    holdTimer = window.setTimeout(() => {
      holdTimer = window.setInterval(() => {
        if (p.hall && !p.dragging) fireHall(p.x, p.y);
      }, 1000 / BALANCE.holdTapsPerSec);
    }, HOLD_DELAY);
  };

  const pinchSpan = () => {
    const [a, b] = [...ptrs.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  el.addEventListener('pointerdown', (ev) => {
    if (!enabled) return;
    el.setPointerCapture(ev.pointerId);
    const p: Ptr = {
      x: ev.clientX,
      y: ev.clientY,
      sx: ev.clientX,
      sy: ev.clientY,
      dragging: false,
      hall: false,
    };
    ptrs.set(ev.pointerId, p);
    // Барабанить по ратуше двумя пальцами можно: это не pinch.
    p.hall = h.isHall(p.x, p.y);
    if (p.hall) {
      fireHall(p.x, p.y);
      startHold(p);
    }
    if (ptrs.size === 2 && ![...ptrs.values()].every((q) => q.hall)) {
      stopHold();
      pinchDist = pinchSpan();
    }
  });

  el.addEventListener('pointermove', (ev) => {
    const p = ptrs.get(ev.pointerId);
    if (!p) {
      if (enabled && ev.pointerType === 'mouse') h.hover(ev.clientX, ev.clientY);
      return;
    }
    const dx = ev.clientX - p.x;
    const dy = ev.clientY - p.y;
    p.x = ev.clientX;
    p.y = ev.clientY;
    if (!enabled) return;
    if (ptrs.size === 2 && pinchDist > 0) {
      const d = pinchSpan();
      h.zoom(d / pinchDist);
      pinchDist = d;
      return;
    }
    if (!p.dragging && Math.hypot(p.x - p.sx, p.y - p.sy) > DRAG_PX) {
      p.dragging = true;
      stopHold();
    }
    if (p.dragging && ptrs.size === 1) h.pan(dx, dy);
    else if (!p.dragging) h.hover(p.x, p.y);
  });

  const up = (ev: PointerEvent) => {
    const p = ptrs.get(ev.pointerId);
    if (!p) return;
    ptrs.delete(ev.pointerId);
    if (ptrs.size < 2) pinchDist = 0;
    stopHold();
    if (enabled && ev.type === 'pointerup' && !p.dragging && !p.hall && pinchDist === 0) h.tap(p.x, p.y);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);

  el.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      if (enabled) h.zoom(Math.pow(1.1, -Math.sign(ev.deltaY)));
    },
    { passive: false },
  );
  el.addEventListener('contextmenu', (ev) => ev.preventDefault());

  return {
    setEnabled(v) {
      enabled = v;
      if (!v) {
        stopHold();
        ptrs.clear();
      }
    },
  };
}
