import type { Category, Entry, Kind, Resolution } from '../shared/types';

export interface ResolutionRow {
  id: string;
  user_id: string;
  title: string;
  category: Category;
  kind: Kind;
  target: number;
  unit: string;
  step: number;
  start_date: string;
  end_date: string;
  why: string;
  shared: number;
  share_amounts: number;
  reminder_time: string | null;
  reminder_days: number;
  reminder_set_at: number;
  archived_at: number | null;
}

export interface EntryRow {
  id: string;
  resolution_id: string;
  date: string;
  amount: number;
  note: string;
}

export const toResolution = (row: ResolutionRow): Resolution => ({
  id: row.id,
  title: row.title,
  category: row.category,
  kind: row.kind,
  target: row.target,
  unit: row.unit,
  step: row.step,
  startDate: row.start_date,
  endDate: row.end_date,
  why: row.why,
  shared: row.shared === 1,
  shareAmounts: row.share_amounts === 1,
  reminderTime: row.reminder_time,
  reminderDays: row.reminder_days,
  archived: row.archived_at !== null,
});

export const toEntry = (row: EntryRow): Entry => ({
  id: row.id,
  resolutionId: row.resolution_id,
  date: row.date,
  amount: row.amount,
  note: row.note,
});
