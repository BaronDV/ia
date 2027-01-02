/**
 * Plays the guide as you scroll. Each scene is taller than the screen and holds its stage still while
 * --p goes from 0 to 1, and the styles do the rest. Without this, the guide is an ordinary page: for
 * people who ask for less motion, and where Notion shows all of it at once instead of scrolling it.
 */
const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** Extra work for a scene, beyond its styles. Gets how far through it is. */
export type Play = (p: number) => void;

export function film(root: HTMLElement, plays: Record<string, Play> = {}) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const scenes = [...root.querySelectorAll<HTMLElement>('[data-scene]')];
  const page = document.documentElement;
  let height = 0;
  let width = 0;
  let waiting = false;
  /** How tall a scene is: the window, unless Notion has stretched that to show the whole page. */
  const tall = () => Math.min(innerHeight, 1600);

  const seen = new IntersectionObserver((all) => all.forEach((one) => one.isIntersecting && (one.target.classList.add('in'), seen.unobserve(one.target))), { rootMargin: '0px 0px -12% 0px' });
  root.querySelectorAll('.rise').forEach((el) => seen.observe(el));

  const draw = () => {
    waiting = false;
    if (!height) return;
    if (page.scrollHeight <= innerHeight + 2) return stop(); // the page was stretched to show everything
    const at = scenes.map((scene) => {
      const box = scene.getBoundingClientRect();
      return scene.classList.contains('plain') ? 1 : clamp(-box.top / Math.max(1, box.height - height));
    });
    root.style.setProperty('--all', String(clamp(scrollY / (page.scrollHeight - innerHeight))));
    scenes.forEach((scene, i) => {
      scene.style.setProperty('--p', at[i]!.toFixed(4));
      plays[scene.dataset.scene!]?.(at[i]!);
    });
  };
  const stop = () => {
    height = 0;
    root.classList.remove('film');
  };
  const size = () => {
    const fits = !calm.matches && innerHeight >= 440;
    if (height && fits && innerWidth === width && Math.abs(tall() - height) < 80) return;
    stop();
    if (!fits || page.scrollHeight < innerHeight * 1.5) return;
    height = tall();
    width = innerWidth;
    root.classList.add('film');
    root.style.setProperty('--h', `${height}px`);
    for (const scene of scenes) {
      scene.classList.remove('plain');
      const stage = scene.firstElementChild!;
      // On a very small screen, or with large text, a scene that doesn't fit is shown in full instead.
      scene.classList.toggle('plain', stage.scrollHeight > stage.clientHeight + 1);
    }
    draw();
  };
  addEventListener('scroll', () => !waiting && ((waiting = true), requestAnimationFrame(draw)), { passive: true });
  addEventListener('resize', size);
  calm.addEventListener('change', size);
  size();
}
