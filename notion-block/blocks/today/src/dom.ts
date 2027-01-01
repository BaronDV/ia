type Kid = Node | string | number | false | null | undefined;
type Props = Record<string, unknown>;

/** Builds an element. Text always goes in as text, never as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...kids: (Kid | Kid[])[]) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === false || value == null) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'style') el.style.cssText = String(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...kids.flat().filter((kid): kid is Node | string | number => kid != null && kid !== false && kid !== '').map((kid) => (kid instanceof Node ? kid : String(kid))));
  return el;
}

const SHAPES = { tick: 'M5.5 12.5l4.2 4.2L18.5 8', plus: 'M12 5.5v13M5.5 12h13', next: 'M9.5 5.5l6.5 6.5-6.5 6.5' };
export function icon(name: keyof typeof SHAPES) {
  const make = (tag: string, attributes: Record<string, string>) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  };
  const svg = make('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.append(make('path', { d: SHAPES[name] }));
  return svg;
}
