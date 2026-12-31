import type { AppState } from '../shared/types';
import { isIOS } from './device';

/** Quotes a value, and stops spreadsheets from running text as a formula. */
const cell = (value: string | number): string => {
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export function toCsv({ resolutions, entries }: Pick<AppState, 'resolutions' | 'entries'>): string {
  const names = new Map(resolutions.map((resolution) => [resolution.id, resolution]));
  const rows = entries.map((entry) => {
    const resolution = names.get(entry.resolutionId);
    return [entry.date, resolution?.title ?? '', entry.amount, resolution?.unit || (resolution?.kind === 'weekly' ? 'day' : ''), entry.note];
  });
  return [['Date', 'Resolution', 'Amount', 'Unit', 'Note'], ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}

export const toJson = ({ me, resolutions, entries, reviews }: AppState): string =>
  JSON.stringify({ name: me.name, resolutions, entries, reviews }, null, 2);

/** iPhones can't download from an installed app, so they get the share sheet. */
export async function saveFile(name: string, type: string, content: string): Promise<void> {
  const file = new File([content], name, { type });
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
