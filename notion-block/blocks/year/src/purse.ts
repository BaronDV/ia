/** Money in one line, for the page with all categories. No screens and no saving. */
import { diff, nice } from '../../today/src/dates';
import { money } from '../../money/src/sums';

export type Purse = { /** There is a plan for the cutoffs. */ planned: boolean; /** What still has to be ticked, by name. */ savings: string[]; bills: string[]; /** In centavos, or nothing without pay. */ left: number | null; spent: number; from: string; to: string; /** The next payday. */ next: string };
/** What matters most about money today: savings just after payday, then bills, then what's left. */
export function moneySays(p: Purse, today: string) {
  if (!p.planned) return 'Plan your first cutoff';
  if (p.savings.length && diff(today, p.from) <= 3) return 'Put away your savings';
  if (p.bills.length) return p.bills.length === 1 ? `Pay ${p.bills[0]}` : `${p.bills.length} bills to pay`;
  if (p.left === null) return `${money(p.spent)} spent so far`;
  return p.left < 0 ? `${money(-p.left)} over, until ${nice(p.next)}` : `${money(p.left)} left until ${nice(p.next)}`;
}
