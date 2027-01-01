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
people who ask for less motion, it's an ordinary page.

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
colour. Tap an empty day to add a date, or **Year** to see all twelve months. It needs one database:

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
they were taken. Videos and other files stay in Notion and aren't shown. With `blocks/guide/personal.json`, dates that
fall on the day of the month you got together say how long it has been.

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

A fifth block, `brain`, runs a whole note-taking habit from one page. **Home** has a box for what you
learned and the one thing to do next. **Find** searches notes and shows everything about a topic.
**Progress** shows your courses, and how well you know each topic.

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
database works these days out too, keep `WAITS` in `blocks/brain/src/rules.ts` the same. It can't read
what's inside a page either, so answers are kept in **In my words**. It reads the newest 999 notes.

## Work on it

```sh
npm install
npm test            # sums, and late, failed or unclear saves
npm run build       # the declaration Notion reads
npm run dev         # Notion's test shell, with the sample data in data/
npm run test:e2e    # iPhone-size browser tests in that shell; needs Playwright and Chromium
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
