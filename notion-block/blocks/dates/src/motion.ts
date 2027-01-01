/** Gentle motion for the journal. The styles leave all of it out for people who ask for less. */

/** Dates that have already come into view, so they don't fade in again when they're redrawn. */
const met = new Set<string>();
/** Photos on screen now. Each drifts a little as you scroll past it. */
const near = new Set<HTMLElement>();

const watcher = new IntersectionObserver(
  (all) => {
    for (const { target, isIntersecting } of all) {
      const el = target as HTMLElement;
      if (isIntersecting) {
        el.classList.add('in');
        met.add(el.dataset.id!);
        near.add(el);
      } else near.delete(el);
    }
    drift();
  },
  { rootMargin: '0px 0px -8% 0px' },
);
export function arrive(el: HTMLElement, id: string) {
  el.dataset.id = id;
  el.classList.toggle('in', met.has(id));
  watcher.observe(el);
}

function drift() {
  const spots = [...near].map((el) => [el, el.getBoundingClientRect()] as const);
  for (const [el, box] of spots) {
    if (!el.isConnected) near.delete(el);
    else el.style.setProperty('--y', Math.max(-1, Math.min(1, (box.top + box.height / 2) / innerHeight - 0.5)).toFixed(3));
  }
}
let waiting = false;
addEventListener('scroll', () => !waiting && ((waiting = true), requestAnimationFrame(() => ((waiting = false), drift()))), { passive: true });

/**
 * Remembers when something last moved. Notion can send the list again halfway through, and the page is
 * drawn again each time, so this lets the motion carry on from where it was.
 */
export function mover(lasts: number) {
  let name = '';
  let at = -Infinity;
  return {
    start(next: string) {
      name = next;
      at = performance.now();
    },
    get now() {
      const gone = performance.now() - at;
      return gone < lasts ? { 'data-move': name, style: `--t: ${-Math.round(gone)}ms` } : {};
    },
  };
}
