import { addDays, weekStart } from '../shared/dates';
import { isActive, loggedOn, status, totalResult, weekResult } from '../shared/progress';
import type { Entry, FriendResolution, Resolution } from '../shared/types';

/**
 * The only place that decides what a friend can see. Everything returned here
 * is listed field by field, so a new private field can't slip through.
 *
 * Never shared: your reason, notes, individual entries and archived or private
 * resolutions. Amounts are shared only when you say so.
 */
export function friendView(resolutions: Resolution[], entries: Entry[], today: string): FriendResolution[] {
  return resolutions
    .filter((resolution) => resolution.shared && !resolution.archived && today <= resolution.endDate)
    .map((resolution) => {
      const { tone, text } = status(resolution, entries, today, resolution.shareAmounts);
      const common = {
        id: resolution.id,
        title: resolution.title,
        category: resolution.category,
        summary: text,
        tone,
        loggedToday: isActive(resolution, today) && loggedOn(resolution, entries, today),
      };
      if (resolution.kind === 'weekly') {
        const week = weekResult(resolution, entries, weekStart(today));
        return { ...common, kind: 'weekly', week: week.days, done: week.done, target: week.target };
      }
      const { percent, expectedPercent } = totalResult(resolution, entries, today);
      // Whole numbers, so an exact amount can't be worked out from the percentage.
      return { ...common, kind: 'total', percent: Math.floor(percent), expectedPercent: Math.round(expectedPercent) };
    });
}

/** A shared review stays visible for the week after the one it covers. */
export const friendReviewSince = (today: string): string => addDays(weekStart(today), -7);
