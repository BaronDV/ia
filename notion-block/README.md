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
3. Put its key in the Worker's environment variables as `NOTION_API_TOKEN`.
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

A fifth block, `brain`, is a whole note-taking app on one page. **Home** shows the week and five parts,
with the next one to do standing out.

| Part | What it does |
|---|---|
| Write | One line, or a whole note with headings, lists and to-dos. A draft stays on the phone until Notion has it |
| Notes | Searches notes, or shows them by topic or course. Opens the whole note: tap a line to change it, tick a to-do, or add to the end |
| Review | The list below, one thing at a time |
| Ask | Answers a question from your notes and links the ones it used, or makes a quiz on a topic |
| Progress | Bars for the week, for each course and for each topic |

From a note, the AI can also make a quiz, suggest review cards, and write a summary. Nothing it writes
is saved until you tap Save.

| Next | What happens |
|---|---|
| Remember | Shows a concept's question, then its answer. **Got it** ticks the next review. **Not yet** changes nothing, so it stays due |
| Sort | Asks what a note in the inbox is and what it's about, and suggests the topics of its course. A sentence sorted as a concept gets a question, which becomes its title |
| Explain | Turns a class note into one question and an answer in your own words. Offered until there is one that week |
| Look back | On Sundays: all of the above, then what got you stuck, one mistake and one goal, saved as a weekly log |

| Database | Columns | What the block does |
|---|---|---|
| Notes | Name (title), Type and Status (select), Area and Program (select), Topics and Learning Experience (relations), In my words, Open Questions and Source (text), Review 1, 2 and 3 and Template (checkboxes), Created (created time) | Adds and edits notes. **Archive** sets the status Archived |
| Topics | Name (title), Area (select) | Reads them |
| Learning Experiences | Name (title), Type, Status, Area and Program (select), Topics (relation), Template (checkbox) | Reads them, and changes Status when you start or finish one |

Concepts come back 7, 30 and 90 days after they were written. A block can't read formulas, so if your
database works these days out too, keep `WAITS` in `blocks/brain/src/rules.ts` the same. Answers are kept
in **In my words**, so cards work without opening the note. It reads the newest 999 notes.

### The helper

A block can't read what's inside a page, or talk to an agent. A webhook in the same Worker does both, in
`src/brain.ts`. The block adds a row to a **Helper** list and sends the webhook that row's ID, and nothing
else. The Worker checks that the row is in the list and still waiting, does the job, and writes the
result in the row. The block shows it and empties the row. The address alone can't read or change a note.

1. Make a list for it: Job (title), Note, Input, Result and Session (text), Status (select with Waiting,
   Working, Done and Failed), Credits (number), Created (created time).
2. Give the Worker's connection access to that list and to your notes.
3. For the AI, make an agent in Notion that can only read your notes, without web search. Set a monthly
   credit limit on it, because that is the one that counts. The bar in the app is `LIMIT` in
   `blocks/brain/src/helper.ts`. Give the connection access to the agent.
4. Set these on the Worker:

   | Name | What it is |
   |---|---|
   | `NOTION_API_TOKEN` | The connection's token |
   | `HELPER_LIST` | The data source ID of the Helper list |
   | `NOTES_LIST` | The data source ID of your notes. The helper refuses every other page |
   | `BRAIN_AGENT` | The agent's ID. Without it, everything but the AI works |
   | `PHOTO_LIST` | The data source ID of your dates, so the photo helper stays in that list |

5. Put the webhook's address in `NOTES_HELPER` in `src/helper.ts`, in a copy that stays private. Without it,
   the app still writes titles, sorts and reviews, and notes open in Notion.

A line is only changed when its text is still what you saw, and appears once. The app never replaces a
whole note, and never deletes one.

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
