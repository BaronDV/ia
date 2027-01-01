import { describe, expect, it } from 'vitest';
import { comingUp, monthsBetween, togetherFor } from '../blocks/guide/src/months';

describe('months together', () => {
  it('counts a month only once its day arrives', () => {
    expect(monthsBetween('2020-05-10', '2024-04-09')).toBe(46);
    expect(monthsBetween('2020-05-10', '2024-04-10')).toBe(47);
    expect(monthsBetween('2020-05-10', '2024-05-10')).toBe(48);
  });
  it('treats the end of a shorter month as the day', () => {
    expect(monthsBetween('2026-01-31', '2026-02-27')).toBe(0);
    expect(monthsBetween('2026-01-31', '2026-02-28')).toBe(1);
  });
  it('never goes below zero', () => expect(monthsBetween('2027-06-01', '2027-01-01')).toBe(0));
  it('says it in words', () => {
    expect([1, 47, 12, 48, 144].map(togetherFor)).toEqual(['1 month together', '47 months together', 'One year together', 'Four years together', '12 years together']);
    expect([46, 47, 11].map(comingUp)).toEqual(['', 'Next month makes four years.', 'Next month makes one year.']);
  });
});
