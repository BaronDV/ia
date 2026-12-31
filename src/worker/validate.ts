import { daysBetween, isDate, isQuarterHour } from '../shared/dates';
import type { Category, Kind, ResolutionInput } from '../shared/types';
import { invalid, text } from './http';

const CATEGORIES: readonly Category[] = ['fitness', 'money', 'learning', 'other'];
const KINDS: readonly Kind[] = ['weekly', 'total'];
const MAX_AMOUNT = 1_000_000_000;

/** A positive number, kept to two decimals. */
export function amount(value: unknown, label: string): number {
  const rounded = typeof value === 'number' ? Math.round(value * 100) / 100 : NaN;
  if (!Number.isFinite(rounded) || rounded <= 0) throw invalid(`${label} must be more than zero.`);
  if (rounded > MAX_AMOUNT) throw invalid(`${label} is too large.`);
  return rounded;
}

export function flag(value: unknown): boolean {
  return value === true;
}

export function reminderTime(value: unknown): string | null {
  if (value === null) return null;
  if (!isQuarterHour(value)) throw invalid('Reminder times must be on a quarter hour.');
  return value;
}

export function resolution(input: Record<string, unknown>): ResolutionInput {
  const category = CATEGORIES.find((c) => c === input.category);
  const kind = KINDS.find((k) => k === input.kind);
  if (!category || !kind) throw invalid('Choose a type of resolution.');

  const target = amount(input.target, 'The target');
  if (kind === 'weekly' && (!Number.isInteger(target) || target > 7)) {
    throw invalid('Choose between 1 and 7 days a week.');
  }
  const step = kind === 'weekly' ? 1 : amount(input.step, 'The quick-log amount');
  if (step > target) throw invalid("The quick-log amount can't be more than the target.");

  const { startDate, endDate } = input;
  if (!isDate(startDate) || !isDate(endDate)) throw invalid('Choose a start and end date.');
  const length = daysBetween(startDate, endDate);
  if (length < 1) throw invalid('The end date must be after the start date.');
  if (length > 1100) throw invalid('Choose an end date within three years of the start.');

  const days = input.reminderDays;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 127) {
    throw invalid('Choose at least one reminder day.');
  }

  return {
    title: text(input.title, 'The name', 80, true),
    category,
    kind,
    target,
    unit: text(input.unit, 'The unit', 12),
    step,
    startDate,
    endDate,
    why: text(input.why, 'Your reason', 300),
    shared: flag(input.shared),
    shareAmounts: flag(input.shareAmounts),
    reminderTime: reminderTime(input.reminderTime),
    reminderDays: days,
  };
}
