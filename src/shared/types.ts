export type Category = 'fitness' | 'money' | 'learning' | 'other';

/** weekly: do it on N days a week. total: reach an amount by the end date. */
export type Kind = 'weekly' | 'total';

export interface ResolutionInput {
  title: string;
  category: Category;
  kind: Kind;
  /** Days a week for `weekly`, the full amount for `total`. */
  target: number;
  unit: string;
  /** Amount added by the quick-log button. Always 1 for `weekly`. */
  step: number;
  startDate: string;
  endDate: string;
  why: string;
  shared: boolean;
  /** When false, a friend sees percentages only. */
  shareAmounts: boolean;
  /** HH:MM on a quarter hour, or null for no reminder. */
  reminderTime: string | null;
  /** Bit 0 is Monday, bit 6 is Sunday. */
  reminderDays: number;
}

export interface Resolution extends ResolutionInput {
  id: string;
  archived: boolean;
}

export interface Entry {
  id: string;
  resolutionId: string;
  date: string;
  amount: number;
  note: string;
}

export interface Review {
  weekStart: string;
  wentWell: string;
  focus: string;
  shared: boolean;
}

export interface Me {
  id: string;
  name: string;
  timeZone: string;
  /** Local time of the Sunday review reminder, or null when it is off. */
  reviewTime: string | null;
  passkeys: number;
}

export interface Cheer {
  id: string;
  fromName: string;
  kind: 'cheer' | 'nudge';
  message: string;
}

export interface AppState {
  me: Me;
  resolutions: Resolution[];
  entries: Entry[];
  reviews: Review[];
  cheers: Cheer[];
}

export type FriendResolution = {
  id: string;
  title: string;
  category: Category;
  /** One sentence on how it is going, with amounts only if they are shared. */
  summary: string;
  tone: Tone;
  loggedToday: boolean;
} & (
  | { kind: 'weekly'; week: boolean[]; done: number; target: number }
  | { kind: 'total'; percent: number; expectedPercent: number }
);

export interface Friend {
  id: string;
  name: string;
  resolutions: FriendResolution[];
  review: { weekStart: string; wentWell: string; focus: string } | null;
  nudgedToday: boolean;
}

export type Tone = 'done' | 'good' | 'watch' | 'behind' | 'quiet';
