# Today: a resolutions app inside Notion

A [Notion custom block](https://developers.notion.com/custom-blocks/overview) for keeping New Year's
resolutions. Each resolution is a coloured band that fills up as you log it, with one large button
to log today. It reads and writes three databases in your own Notion workspace, and runs inside
Notion. Custom blocks are in beta and need a Business or Enterprise plan.

It shares this repository with On Pace but uses none of its code.

## What it reads and changes

| Database | What the block does |
|---|---|
| Resolutions | Reads the goals |
| Log | Reads entries and adds new ones. Undo unlinks the entry and archives it |
| Weekly reviews | Reads the focus for the week |

`src/index.ts` declares the columns it expects and the access it asks for. The sums are in
`blocks/today/src/calc.ts` and follow the same rules as the formulas in the databases.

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

Then open the page, connect the three databases under **Data access**, and allow access when Notion
asks. `workers.json` and `bindings.json` tie the project to one workspace, so git ignores them.
