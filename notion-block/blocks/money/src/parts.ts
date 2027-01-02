/** Pieces the expenses and the overview both show. */
import { nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { nextKey, previousKey, type Cutoff } from './paydays';

export const span = (c: Cutoff) => `${nice(c.from)} to ${nice(c.to)}`;
/** Turns to another cutoff. The one after this hasn't begun, so that's as far as it goes. */
export function turner(c: Cutoff, last: string, go: (key: string) => void, middle: Node) {
  const arrow = (name: string, key: string, off = false) => h('button', { type: 'button', class: `arrow ${name.startsWith('Prev') ? 'back' : ''}`, 'aria-label': name, disabled: off, onclick: () => go(key) }, icon('next'));
  return h('div', { class: 'turner' }, middle, h('div', null, arrow('Previous cutoff', previousKey(c.key)), arrow('Next cutoff', nextKey(c.key), c.key >= last)));
}
export const bar = (share: number, label = '') => h('div', { class: `line${share > 1 ? ' full' : ''}`, ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) }, h('b', { style: `width:${Math.min(1, share) * 100}%` }));
