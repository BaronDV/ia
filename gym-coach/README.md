# Baron's Fit Log

A phone-first gym, food and progress log with a coach, for a beginner training 3 days a week with a fat-loss goal.

Live app (private to the owner): https://claude.ai/artifact/U5dH3q4vRHjL5zwKszrTXv

`index.html` is the whole app. It is published as a Claude artifact, which gives it:

- **db**: stores the log (profile, weigh-ins, waist, workouts, daily habits, check-ins, food log and saved foods). Access rules make it readable and writable by the owner only.
- **sample**: the in-app coach chat and weekly reviews, which can swap exercises, change targets or start an easy week.
  It also estimates calories and protein from a typed description or a meal photo on the Food tab.

Opened outside Claude, it falls back to saving in the browser's local storage.

## The plan it runs

Built around recreational badminton (stamina, fat loss, injury-proofing), machines and cables only:

- Three sessions in rotation, A → B → C, one each on any 3 non-consecutive days.
  - A: legs and court stamina (leg press, leg curl, chest press, hip adduction, calf raise, Pallof press) + rally intervals.
  - B: upper body and shoulder care (pulldown, shoulder press, row, face pull, cable external rotation, curl, pushdown) + steady cardio.
  - C: full body and court stamina (leg press, leg extension, hip abduction, chest press, row, calf raise, woodchop) + rally intervals.
- Rally intervals: 10 s hard / 20 s easy on a bike or rower, mirroring badminton's short rallies; start at 6 rounds and add one each interval session up to 15. A built-in timer runs them. Skip within a day of playing.
- Phases advance by workouts completed (12 each); the first 2 workouts are a light intro with 2 sets each.
- Double progression with weights in kg or lb; sets end about 2 reps short of failure; 90 s rest (60 s for arms and core).
- Badminton minutes are logged on the Today tab and shown on the consistency calendar.
- Weekly check-in compares 7-day weight averages and adjusts calories.
