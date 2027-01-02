# Today: a resolutions app inside Notion

A [Notion custom block](https://developers.notion.com/custom-blocks/overview) for keeping New Year's
resolutions: plan the year one question at a time, log today in one tap, see the week and the year
as dots, and look back on Sundays. It reads and writes databases in your own Notion workspace, and
runs inside Notion. Custom blocks are in beta and need a Business or Enterprise plan.

It shares this repository with On Pace but uses none of its code.

## What it reads and changes

| Database | What the block does |
|---|---|
| Resolutions | Reads, adds and edits goals. Remove archives one, and Undo brings it back |
| Log | Reads and adds entries. Undo and Remove unlink an entry and archive it |
| Weekly reviews | Reads, adds and edits reviews |
| Year plan | Reads, adds and edits one row of answers per year |
| Together | Reads, adds and edits things two people want to do. Remove archives a row |

`src/index.ts` declares the columns it expects and the access it asks for. The sums are in
`blocks/today/src/calc.ts` and follow the same rules as the formulas in the databases.

## Start here

A second block, `guide`, introduces the app to two people who will use it together. It's fixed text
with practice buttons. Its last button opens your home page, which is the only page it asks to read.
Connect that page with `ntn api v1/custom_block_definitions/<definition id> -X PATCH` and
`{"pages": [{"key": "home", "page_id": "<page id>"}]}`, or the guide just says where to go.

It plays as you scroll: `src/film.ts` in its folder holds each scene still and the styles move it. For
people who ask for less motion, it's an ordinary page. On a Mac or an iPad, each scene fills the window.

To put your names and a dot for each month together on its cover, add `blocks/guide/personal.json`,
which git ignores:

```json
{ "names": ["A", "B"], "since": "2020-01-31" }
```

`ntn` skips ignored files too, so publish from a copy of this folder where that line is taken out of
`.gitignore`. Then run `ntn workers customblocks make --key guide`.

## Our dates

A third block, `dates`, is a journal two people keep of their year. It opens on this month, where
each day fills with a photo, then lists every date with a note from each of them in their own
colour. Tap an empty day to add a date, or **Year** to see all twelve months. On a Mac, or an iPad on its
side, the month stays on screen next to its dates, and the arrow keys turn the month and the photos.
It needs one database:

| Column | Type |
|---|---|
| What we did | Title |
| Day | Date |
| Where | Text |
| Photos | Files & media |
| First note, Second note | Text. Name them after yourselves, and the app shows those names |

A block can show photos but can't upload them, so **Add photos** opens the date's own page in Notion.
To pick photos without leaving the app, turn on the helper (`src/photo.ts`), which runs in the same Worker:

1. Publish once, then copy the helper's address from `ntn workers webhooks list`.
2. In Notion's developer settings, make an internal connection that can read and update content. Under
   its content access, add only the dates database.
3. Put its key in the Worker's environment variables as `NOTION_API_TOKEN`, and the data source ID of your
   dates as `PHOTO_LIST`, so the helper stays in that list.
4. In the copy you publish from, set `HELPER` in `src/helper.ts` to the address, and publish again.

Never commit the address: anyone who has it can add photos to dates the connection can open. Photos
are made smaller first, because Notion takes at most 768 KB at a time, and that also removes where
they were taken. **Add photos** also opens the HEIC photos iPhones take, with
[libheif](https://github.com/catdad-experiments/libheif-js) (LGPL-3.0). One added straight in Notion only shows on
Apple's own browsers. Videos and other files stay in Notion and aren't shown. With `blocks/guide/personal.json`, dates that
fall on the day of the month you got together say how long it has been.

## Our answers

A fourth block, `answers`, shows what two people wrote in the planning form, side by side. It waits until both have
tapped **Start the year**, then asks each question again and keeps both answers covered until you tap a name. It only
reads. Connect `first_plan` and `second_plan` to each person's Year plan, `first_goals` and `second_goals` to their
Resolutions, and `together` to the list they share. Names come from `blocks/guide/personal.json`.

## My year

`year` is one page per person that turns their resolutions into small steps. It opens on one line for each category (gym,
money, trips, reading, career), with one thing for today on each. A tap opens that category alone: log it, do today's thing or
ask for another one, and see how its goals go. Nothing else shows at once, because earlier versions felt like too much.

From 800 pixels wide there's room for more: a menu on the left that stays, and a dashboard with today, money, the gym, the
next trip and every goal on cards. Most things can be ticked or logged right there. There the page is in each person's
colour, one deep and one light, with white cards. On a phone it's white, and only the title has the colour.

- **Gym** follows the plan in the gym list: sessions go round in order, on any days, with a rest day after each. Tick the
  exercises, with the weight of last time filled in. A finished session also goes in the log, once a day.
- **Money** is the whole expenses app, drawn by the same code, with the savings goals under it. Connect the same three lists
  (`spending`, `budget` and `shared`) as on that person's expenses page.
- **Without exercises in that list**, any movement counts. It only counts up, and never says that something was missed.
- After three days or more without logging anything, a line lists what was due since then.
- On Sundays a check-in looks back on the week and plans the next, and shows what the other one has planned. It only asks
  about goals they have begun.

What fills in a goal is written in its **Counts from** column. The page asks for it when they start with that goal, or guesses:

| Counts from | What counts |
|---|---|
| Empty | The log |
| `steps` | The steps that are done |
| `trips` | Trips that are done |
| `saving: Name` | Savings with that name, ticked in the expenses |
| `joint` in front | What both people put in, as one total |

| List | Columns |
|---|---|
| Steps, one each | A title named after its owner, such as "A's steps", Kind (select with Step and Milestone), Goal (relation to their resolutions), Due and Done on (dates), Done (checkbox), At (number), Reward (text) |
| Resolutions | The ones of Today, and Counts from (text) |
| Gym, one each | Name (title), Kind (select with Exercise, Activity, Lift and Session), Session (select), Order, Sets and Weight (numbers), Reps and How (text), Day (date) |
| Trip checklist, shared | To do (title), Trip (relation to Together), Who (select with both names and Both), Due (date), Cost (number), Done (checkbox) |
| Together | The one of Today, and Kind (select with Trip and Plan), From and Until (dates), Budget (number) |

A milestone is a row in Steps with how far along it is and a reward. Trips are rows in Together with the kind Trip, and each
one that is done counts for both people.

Connect each page to its own lists, and to the other person's as `other_…`. From the other one it only shows joint savings,
steps, and how they said you can help.

## Expenses and Our money

`money` is one person's expenses, cutoff by cutoff. It opens with a form: pay, monthly bills, savings and limits. After
that it shows what's left to spend, and adding an expense is an amount and a tap. An expense can be split in half, or be
a treat. Each person gets a page with their own lists, and both pages use the same **Shared** list. `overview` shows
them side by side, and only reads.

A cutoff starts on payday: the 10th or the 25th, or the last working day before it. `blocks/money/src/paydays.ts` knows
the weekends and holidays in the Philippines. Holidays that are announced late are changed in the app, for that cutoff.

| List | Columns | How many |
|---|---|---|
| Spending | What (title), Amount (number), Day (date), Category (select), Bill (text) | One each |
| Plan | Name (title), Kind (select with Pay, Bill, Saving, Limit and Payday), Amount (number), Cutoff (select with 10th, 25th and Both), From, Until and Day (dates) | One each |
| Shared | What (title), two numbers named after both people, such as "A paid" and "B paid", Split and Settled (checkboxes), Day (date), Category (select) | One |

On each page, connect `me` to the number of whoever it belongs to, and `other` to the other one. The app takes both names
from these columns, and its colour from `blocks/guide/personal.json`. The categories are the options of **Category**, so
you can rename them in Notion. A change to the plan counts from the current cutoff on, and older cutoffs keep what they had.

## My day

A fourth block, `day`, is one page to open every morning: up to three things for today, your habits,
and a short look back at night that asks what you learned, one question at a time. It's separate from
Today, and uses the same Resolutions and Log plus two databases you may already have:

| Database | Columns | What the block does |
|---|---|---|
| Tasks | Name (title), Status (select with To Do, Done and Archived), Due (date) | Reads two weeks of due tasks, adds and edits them. **Let go** sets Archived |
| Notes | Name (title), Type (select with Concept), Status (select with Inbox), Source (text), In my words (text), Created (created time) | Adds one note a day with the source "My day", and only ever edits those |

A day ends at 4am, so a late night still counts as the day it began.

## Second Brain

A fifth block, `brain`, is a dashboard for notes you write in Notion as usual. One page says what needs you:

| Part | What it does |
|---|---|
| New note | Adds a note to the inbox and opens it in Notion. From a course, it's linked to that course already |
| Tasks | Type one and press Enter. It's for today unless you pick another day, no day, or **Waiting on someone**. A ticked task stays in view until the page is opened again |
| Review | Shows a concept, and you check its note. **Got it** ticks the next review. **Not yet** changes nothing, so it stays due |
| Sort | Asks what a note in the inbox is and what it's about, and suggests the topics of its course |
| Studying | The courses in progress. **Mark as complete** changes their status |
| Deadlines | Projects with a date that aren't finished |
| Look back | On Sundays, or on Monday if you missed it: what got you stuck, one mistake and one goal, saved as a weekly log |

| Database | Columns | What the block does |
|---|---|---|
| Notes | Name (title), Type and Status (select), Area and Program (select), Topics and Learning Experience (relations), In my words, Open Questions and Source (text), Review 1, 2 and 3 and Template (checkboxes), Created (created time) | Adds and sorts notes. **Archive** sets the status Archived |
| Tasks | Name (title), Status (select with To Do, Waiting, Done and Archived), Due (date) | Adds and changes tasks. **Remove** sets the status Archived |
| Topics | Name (title), Area (select) | Reads them |
| Learning Experiences | Name (title), Type, Status, Area and Program (select), Topics (relation), Template (checkbox) | Reads them, and changes Status when you finish one |
| Projects | Name (title), Status (select), Due (date), Template (checkbox) | Reads them |

Concepts come back 7, 30 and 90 days after they were written. A block can't read formulas, so if your
database works these days out too, keep `WAITS` in `blocks/brain/src/rules.ts` the same. When a note has
text in **In my words**, the review shows it as the answer. It reads the newest 999 notes.

To get a button to the Playbook, connect its page as `playbook`, the same way as the guide's home page.

## Playbook

A sixth block, `playbook`, turns a study plan into an app. There's no schedule: **Home** opens on the one thing to do
next, in the order that makes each module easier. From there:

- **Lessons** are split into chapters, and teach four things in a sitting. An idea is short. "Show me" opens an example
  with what it prints, a picture, the usual mistake and the source. Questions can be open, have choices, or show broken
  code to work out step by step.
- **Practice** lists the code to type and the exercises of the chapters you've read, each with a hint, a worked answer
  and a way to tell that yours is right.
- **Review** brings a finished module back after a week, a month and three months, with what you missed first. It also
  has a quick quiz, broken pipelines to fix, interview questions to answer aloud, and a log for each week.
- **Exam practice**, under Review, asks ten questions at a time with the reasons right away, or a whole exam against the
  clock. It scores you by topic, and sends you back to the ideas behind what you got wrong. The clock stops when you
  close it, and you can go on with the same exam on another device.
- **Plan** shows the next milestones and how far you are, and holds the longer pages.
- **Look something up** searches lessons, code, pages and the word list at once.

It fits a phone, an iPad and a computer. With a keyboard, Enter presses the dark button, the right arrow the one next
to it, the left arrow goes back and Escape closes. The down arrow opens "Show me", and the number keys pick an answer.
Some modules have `"gate": true`: while you're on one, nothing new opens until you say that you can do what it teaches.

### What it teaches

`blocks/playbook/sample.json` is a made-up course about websites. Put your own in `blocks/playbook/playbook.json`, which
git ignores. The types at the top of `blocks/playbook/src/book.ts` describe the format. Every step has an `id` of its own,
and your progress is kept under it. So you can move and rewrite steps as you like, but don't change an `id` once you
have started. A question you missed is kept as its `id` with a `!` in front.

`exams` is optional. Each one has topics with their share of the exam in percent, and each topic has goals, with
questions and the ideas that teach them. Write your own questions. How you did is kept in one row for each exam.

Notion opens only the sites a block names. Run `node blocks/playbook/links.mjs` after you change the course, and before
you publish: it writes them to `src/links.ts`. A site Notion won't open gives you its address to copy.

### What it reads and changes

- **Playbook progress** is a list of its own: one row for each module, one for each week, one for the plan and one for
  each exam. Start with an empty list that has the columns in `src/index.ts`.
- **Learning Experiences** is your list of courses. A module is found by the start of its name, like `M01 `. The app sets
  Status to In Progress when you start a module and to Completed when you finish it, and changes nothing else.

It deletes nothing, in either list.

## Work on it

```sh
npm install
npm test            # sums, and late, failed or unclear saves
npm run build       # the declaration Notion reads
npm run dev         # Notion's test shell, with the sample data in data/
npm run test:e2e    # iPhone-size browser tests in that shell; needs Playwright and Chromium
npm run test:e2e -- brain   # the tests of one block
```

## Publish it

Needs Notion's `ntn` command line tool, signed in to the workspace.

```sh
ntn workers availability --json              # custom blocks enabled, and allowed to create Workers
ntn workers deploy --name resolutions        # later deploys leave out --name
ntn workers customblocks make --key today    # a private page; prints its address
```

Then open the page, connect the databases under **Data access**, and allow access when Notion asks.
Year plan and Together are optional: without them the app leaves planning or the shared list out.

For a second person, run `make` again and connect that page to databases of their own. Connect the
same Together database to both pages to share it.

`workers.json` and `bindings*.json` tie the project to one workspace, so git ignores them.
