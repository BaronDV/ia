import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { questions } from '../blocks/answers/src/data';

it('asks back the questions the plan asked', () => {
  const plan = readFileSync(new URL('../blocks/today/src/plan.ts', import.meta.url), 'utf8').replaceAll('${y - 1}', '2026').replaceAll('${y}', '2027');
  const asked = [...plan.matchAll(/key: '(\w+)', ask: [`'](.+?)[`'],/g)].map(([, key, ask]) => [key, ask]);
  expect(questions(2027)).toEqual(asked);
});
