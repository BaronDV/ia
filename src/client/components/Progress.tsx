import { weekday } from '../../shared/dates';
import type { TotalResult, WeekResult } from '../../shared/progress';
import type { Category } from '../../shared/types';
import { Icon } from './ui';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export const WeekDots = ({ days, done, target, category, today }: Pick<WeekResult, 'days' | 'done' | 'target'> & {
  category: Category;
  /** Marks today. Leave out for a week that has finished. */
  today?: string;
}) => (
  <div className={`week ${category}`} role="img" aria-label={`${done} of ${target} days this week`}>
    {days.map((done, i) => (
      <span key={i} className={`day${done ? ' done' : ''}${today && weekday(today) === i ? ' today' : ''}`}>
        {done ? <Icon name="check" size={16} /> : LETTERS[i]}
      </span>
    ))}
  </div>
);

/** Fill is what's done. The notch is where an even pace would be today. */
export const PaceTrack = ({ percent, expectedPercent, category }: Pick<TotalResult, 'percent' | 'expectedPercent'> & {
  category: Category;
}) => (
  <div
    className={`track ${category}`}
    role="img"
    aria-label={`${Math.floor(percent)}% done. An even pace would be ${Math.round(expectedPercent)}%.`}
  >
    <span className="fill" style={{ width: `${percent}%` }} />
    {expectedPercent > 0 && expectedPercent < 100 && <span className="notch" style={{ left: `${expectedPercent}%` }} />}
  </div>
);
