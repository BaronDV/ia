const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export const years = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? 'year' : 'years'}`;

/** Full months between two YYYY-MM-DD days. The 31st counts as the last day of a shorter month. */
export function monthsBetween(since: string, now: string) {
  const [y1, m1, d1] = since.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = now.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < Math.min(d1, lastDay) ? 1 : 0));
}

export const togetherFor = (months: number) => (months && months % 12 === 0 ? `${years(months / 12)} together` : `${months} ${months === 1 ? 'month' : 'months'} together`);
/** Said only when the next month completes a year. */
export const comingUp = (months: number) => ((months + 1) % 12 === 0 ? `Next month makes ${years((months + 1) / 12).toLowerCase()}.` : '');
