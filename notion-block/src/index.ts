import { Worker } from '@notionhq/workers';
import { HELPER } from './helper.js';
import { LINKS } from './links.js';
import { read, savePhoto } from './photo.js';

const worker = new Worker();
export default worker;

worker.customBlock('today', {
  version: 1,
  name: 'Today',
  description: 'Log your resolutions and see where you stand.',
  icon: { type: 'emoji', emoji: '🎯' },
  slashCommand: 'today',
  path: './blocks/today',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    resolutions: {
      name: 'Resolutions',
      description: 'One row per resolution',
      properties: {
        name: { name: 'Resolution', type: 'title' },
        area: { name: 'Area', type: 'select' },
        type: { name: 'Type', type: 'select' },
        target: { name: 'Target', type: 'number' },
        unit: { name: 'Unit', type: 'rich_text' },
        why: { name: 'Why', type: 'rich_text' },
        start: { name: 'Start', type: 'date' },
        end: { name: 'End', type: 'date' },
      },
    },
    log: {
      name: 'Log',
      description: 'One row each time you do something towards a resolution',
      properties: {
        entry: { name: 'Entry', type: 'title' },
        resolution: { name: 'Resolution', type: 'relation' },
        amount: { name: 'Amount', type: 'number' },
        date: { name: 'Date', type: 'date' },
      },
    },
    reviews: {
      name: 'Weekly reviews',
      description: 'One row per week',
      properties: {
        week: { name: 'Week', type: 'title' },
        date: { name: 'Date', type: 'date' },
        focus: { name: 'Focus for next week', type: 'rich_text' },
        well: { name: 'What went well', type: 'rich_text' },
        blocked: { name: 'What got in the way', type: 'rich_text' },
      },
    },
    plan: {
      name: 'Year plan',
      description: 'One row per year, with your answers',
      properties: {
        year: { name: 'Year', type: 'title' },
        proud: { name: 'Proud of from last year', type: 'rich_text' },
        leave: { name: 'Leaving behind', type: 'rich_text' },
        us: { name: 'Favourite moment together', type: 'rich_text' },
        good: { name: 'A good year', type: 'rich_text' },
        word: { name: 'Word for the year', type: 'rich_text' },
        help: { name: 'How you can help me', type: 'rich_text' },
        done: { name: 'Finished', type: 'checkbox' },
      },
    },
    together: {
      name: 'Together',
      description: 'Things two people want to do. Connect the same database to both of their apps',
      properties: {
        name: { name: 'What', type: 'title' },
        month: { name: 'Month', type: 'date' },
        done: { name: 'Done', type: 'checkbox' },
      },
    },
  },
  grants: [
    { action: 'page.read', resource: 'data_sources' },
    { action: 'page.insert', resource: 'data_sources' },
    { action: 'page.update', resource: 'data_sources' },
    // Undo and Remove move a row to Notion's archive. Nothing is ever deleted.
    { action: 'page.archive', resource: ['data_source:log', 'data_source:resolutions', 'data_source:together'] },
  ],
});

/** An introduction to read together. It's fixed text, and the one page it can open is for its last button. */
worker.customBlock('guide', {
  version: 1,
  name: 'Start here',
  description: 'What the two apps do and how to use them.',
  icon: { type: 'emoji', emoji: '🤍' },
  slashCommand: 'guide',
  path: './blocks/guide',
  command: 'npx vite build',
  output: 'dist',
  pages: { home: { name: 'Home page' } },
  grants: [{ action: 'page.read', resource: 'page:home' }],
});

/** Only the published copy has an address. Tests give their own. */
const helper = HELPER || process.env.VITE_PHOTO_HELPER;

/** A journal two people keep of their dates. Connect each page that shows it to the same database. */
worker.customBlock('dates', {
  version: 1,
  name: 'Our dates',
  description: 'A timeline of your dates, with photos and a note from each of you.',
  icon: { type: 'emoji', emoji: '📷' },
  slashCommand: 'dates',
  path: './blocks/dates',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    dates: {
      name: 'Our dates',
      description: 'One row per date',
      properties: {
        name: { name: 'What we did', type: 'title' },
        day: { name: 'Day', type: 'date' },
        place: { name: 'Where', type: 'rich_text' },
        photos: { name: 'Photos', type: 'files' },
        // The app shows these under the names your own columns have.
        first: { name: 'First note', type: 'rich_text' },
        second: { name: 'Second note', type: 'rich_text' },
      },
    },
  },
  grants: [
    { action: 'page.read', resource: 'data_source:dates' },
    { action: 'page.insert', resource: 'data_source:dates' },
    { action: 'page.update', resource: 'data_source:dates' },
    { action: 'page.archive', resource: 'data_source:dates' },
    ...(helper ? [{ action: 'network.fetch' as const, resource: new URL(helper).origin as `https://${string}` }] : []),
  ],
});

/** One page for the day. It fills in the Resolutions' Log, and two databases you may already have: Tasks and Notes. */
worker.customBlock('day', {
  version: 1,
  name: 'My day',
  description: 'Three things, your habits, and what you learned.',
  icon: { type: 'emoji', emoji: '☀️' },
  slashCommand: 'day',
  path: './blocks/day',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    resolutions: {
      name: 'Resolutions',
      description: 'The same one Today uses',
      properties: {
        name: { name: 'Resolution', type: 'title' },
        area: { name: 'Area', type: 'select' },
        type: { name: 'Type', type: 'select' },
        target: { name: 'Target', type: 'number' },
        unit: { name: 'Unit', type: 'rich_text' },
        why: { name: 'Why', type: 'rich_text' },
        start: { name: 'Start', type: 'date' },
        end: { name: 'End', type: 'date' },
      },
    },
    log: {
      name: 'Log',
      description: 'The same one Today uses',
      properties: {
        entry: { name: 'Entry', type: 'title' },
        resolution: { name: 'Resolution', type: 'relation' },
        amount: { name: 'Amount', type: 'number' },
        date: { name: 'Date', type: 'date' },
      },
    },
    tasks: {
      name: 'Tasks',
      description: 'Status needs the options To Do, Done and Archived',
      properties: {
        name: { name: 'Name', type: 'title' },
        status: { name: 'Status', type: 'select' },
        due: { name: 'Due', type: 'date' },
      },
    },
    notes: {
      name: 'Notes',
      description: 'Type needs the option Concept, and Status the option Inbox',
      properties: {
        name: { name: 'Name', type: 'title' },
        type: { name: 'Type', type: 'select' },
        status: { name: 'Status', type: 'select' },
        source: { name: 'Source', type: 'rich_text' },
        words: { name: 'In my words', type: 'rich_text' },
        created: { name: 'Created', type: 'created_time' },
      },
    },
  },
  grants: [
    { action: 'page.read', resource: 'data_sources' },
    { action: 'page.insert', resource: ['data_source:log', 'data_source:tasks', 'data_source:notes'] },
    { action: 'page.update', resource: ['data_source:log', 'data_source:tasks', 'data_source:notes'] },
    // Undo on a habit. Letting go of a task only changes its status.
    { action: 'page.archive', resource: 'data_source:log' },
  ],
});

/** What needs you, on one page: tasks, notes to sort, ideas to review and the look back on Sundays. Notes are written in Notion. */
worker.customBlock('brain', {
  version: 1,
  name: 'Second Brain',
  description: 'What needs you: tasks, notes to sort and ideas to review.',
  icon: { type: 'emoji', emoji: '🧠' },
  slashCommand: 'brain',
  path: './blocks/brain',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    notes: {
      name: 'Notes',
      description: 'Type needs Concept, Session, How-to, Reference, Idea, Reflection and Weekly Log. Status needs Inbox, Processed and Archived.',
      properties: {
        name: { name: 'Name', type: 'title' },
        type: { name: 'Type', type: 'select' },
        status: { name: 'Status', type: 'select' },
        area: { name: 'Area', type: 'select' },
        program: { name: 'Program', type: 'select' },
        topics: { name: 'Topics', type: 'relation' },
        courses: { name: 'Learning Experience', type: 'relation' },
        words: { name: 'In my words', type: 'rich_text' },
        questions: { name: 'Open Questions', type: 'rich_text' },
        source: { name: 'Source', type: 'rich_text' },
        review1: { name: 'Review 1', type: 'checkbox' },
        review2: { name: 'Review 2', type: 'checkbox' },
        review3: { name: 'Review 3', type: 'checkbox' },
        template: { name: 'Template', type: 'checkbox' },
        created: { name: 'Created', type: 'created_time' },
      },
    },
    topics: {
      name: 'Topics',
      description: 'What your notes are about',
      properties: {
        name: { name: 'Name', type: 'title' },
        area: { name: 'Area', type: 'select' },
      },
    },
    courses: {
      name: 'Learning Experiences',
      description: 'Status needs Planned, In Progress and Completed',
      properties: {
        name: { name: 'Name', type: 'title' },
        type: { name: 'Type', type: 'select' },
        status: { name: 'Status', type: 'select' },
        area: { name: 'Area', type: 'select' },
        program: { name: 'Program', type: 'select' },
        topics: { name: 'Topics', type: 'relation' },
        template: { name: 'Template', type: 'checkbox' },
      },
    },
    tasks: {
      name: 'Tasks',
      description: 'Status needs To Do, Waiting, Done and Archived',
      properties: {
        name: { name: 'Name', type: 'title' },
        status: { name: 'Status', type: 'select' },
        due: { name: 'Due', type: 'date' },
      },
    },
    projects: {
      name: 'Projects',
      description: 'The ones with a date show as deadlines. Status needs Completed and Archived.',
      properties: {
        name: { name: 'Name', type: 'title' },
        status: { name: 'Status', type: 'select' },
        due: { name: 'Due', type: 'date' },
        template: { name: 'Template', type: 'checkbox' },
      },
    },
  },
  // Only for the button that opens it.
  pages: { playbook: { name: 'Playbook' } },
  grants: [
    { action: 'page.read', resource: 'data_sources' },
    { action: 'page.read', resource: 'page:playbook' },
    { action: 'page.insert', resource: ['data_source:notes', 'data_source:tasks'] },
    // Removing something here only changes its status, so nothing can be deleted.
    { action: 'page.update', resource: ['data_source:notes', 'data_source:tasks', 'data_source:courses'] },
  ],
});

/** A whole playbook on one page: lessons, practice, reviews and the plan. What it teaches is in blocks/playbook. */
worker.customBlock('playbook', {
  version: 1,
  name: 'Playbook',
  description: 'Learn one small step at a time, practice it, and remember it.',
  icon: { type: 'emoji', emoji: '📗' },
  slashCommand: 'playbook',
  path: './blocks/playbook',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    progress: {
      name: 'Playbook progress',
      description: 'An empty list the app fills in. Kind needs Module, Week and Plan.',
      properties: {
        name: { name: 'Name', type: 'title' },
        key: { name: 'Key', type: 'rich_text' },
        kind: { name: 'Kind', type: 'select' },
        steps: { name: 'Steps', type: 'rich_text' },
        done: { name: 'Done', type: 'number' },
        first: { name: 'First pass', type: 'date' },
        review1: { name: 'Review 1', type: 'date' },
        review2: { name: 'Review 2', type: 'date' },
        review3: { name: 'Review 3', type: 'date' },
        hours: { name: 'Hours', type: 'number' },
        log: { name: 'Log', type: 'rich_text' },
      },
    },
    modules: {
      name: 'Learning Experiences',
      description: 'Your modules, with names that start like “M01 ”. Status needs Planned, In Progress and Completed.',
      properties: {
        name: { name: 'Name', type: 'title' },
        status: { name: 'Status', type: 'select' },
      },
    },
  },
  grants: [
    { action: 'page.read', resource: 'data_sources' },
    { action: 'page.insert', resource: 'data_source:progress' },
    { action: 'page.update', resource: ['data_source:progress', 'data_source:modules'] },
    // Only to open the links in the lessons. Notion asks each time.
    ...LINKS.map((resource) => ({ action: 'network.fetch' as const, resource })),
  ],
});

/** What two people wrote in their plans, side by side. It only reads, and stays covered until they've both finished. */
const planOf = (whose: string) => ({
  name: `${whose} year plan`,
  description: 'The same one their Today uses',
  properties: {
    year: { name: 'Year', type: 'title' },
    proud: { name: 'Proud of from last year', type: 'rich_text' },
    leave: { name: 'Leaving behind', type: 'rich_text' },
    us: { name: 'Favourite moment together', type: 'rich_text' },
    good: { name: 'A good year', type: 'rich_text' },
    word: { name: 'Word for the year', type: 'rich_text' },
    help: { name: 'How you can help me', type: 'rich_text' },
    done: { name: 'Finished', type: 'checkbox' },
  },
}) as const;
const goalsOf = (whose: string) => ({
  name: `${whose} resolutions`,
  description: 'The same ones their Today uses',
  properties: { name: { name: 'Resolution', type: 'title' }, why: { name: 'Why', type: 'rich_text' } },
}) as const;
worker.customBlock('answers', {
  version: 1,
  name: 'Our answers',
  description: 'Read what you each wrote when you planned the year.',
  icon: { type: 'emoji', emoji: '💬' },
  slashCommand: 'answers',
  path: './blocks/answers',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    first_plan: planOf('First'),
    second_plan: planOf('Second'),
    first_goals: goalsOf('First'),
    second_goals: goalsOf('Second'),
    together: { name: 'Together', description: 'The list you share', properties: { name: { name: 'What', type: 'title' }, month: { name: 'Month', type: 'date' }, done: { name: 'Done', type: 'checkbox' } } },
  },
  grants: [{ action: 'page.read', resource: 'data_sources' }],
});

/** What someone spends, cutoff by cutoff. Each person gets a page with their own lists, and both use the same Shared. */
const spendingOf = (name: string) => ({
  name,
  description: 'One row for each expense',
  properties: {
    name: { name: 'What', type: 'title' },
    amount: { name: 'Amount', type: 'number' },
    day: { name: 'Day', type: 'date' },
    category: { name: 'Category', type: 'select' },
    bill: { name: 'Bill', type: 'rich_text' },
  },
}) as const;
const budgetOf = (name: string) => ({
  name,
  description: 'Pay, bills, savings and limits. Kind needs Pay, Bill, Saving, Limit and Payday. Cutoff needs 10th, 25th and Both.',
  properties: {
    name: { name: 'Name', type: 'title' },
    kind: { name: 'Kind', type: 'select' },
    amount: { name: 'Amount', type: 'number' },
    cutoff: { name: 'Cutoff', type: 'select' },
    from: { name: 'From', type: 'date' },
    until: { name: 'Until', type: 'date' },
    day: { name: 'Day', type: 'date' },
  },
}) as const;
/** `me` is the column of whoever the page belongs to. The apps read both names from the columns. */
const sharedCosts = {
  name: 'Shared',
  description: 'What two people split or treat each other to. Swap the two columns with the amounts on the other page.',
  properties: {
    name: { name: 'What', type: 'title' },
    me: { name: 'First paid', type: 'number' },
    other: { name: 'Second paid', type: 'number' },
    split: { name: 'Split', type: 'checkbox' },
    settled: { name: 'Settled', type: 'checkbox' },
    day: { name: 'Day', type: 'date' },
    category: { name: 'Category', type: 'select' },
  },
} as const;
worker.customBlock('money', {
  version: 1,
  name: 'Expenses',
  description: 'What’s left to spend this cutoff, after bills and savings.',
  icon: { type: 'emoji', emoji: '💸' },
  slashCommand: 'money',
  path: './blocks/money',
  command: 'npx vite build',
  output: 'dist',
  dataSources: { spending: spendingOf('Spending'), budget: budgetOf('Plan'), shared: sharedCosts },
  grants: [
    { action: 'page.read', resource: 'data_sources' },
    { action: 'page.insert', resource: 'data_sources' },
    { action: 'page.update', resource: 'data_sources' },
    // Undo and Remove move a row to Notion's archive. Nothing is ever deleted.
    { action: 'page.archive', resource: 'data_sources' },
  ],
});
/** Both of them, side by side. It only reads. */
worker.customBlock('overview', {
  version: 1,
  name: 'Our money',
  description: 'What you both spent this cutoff, and who owes who.',
  icon: { type: 'emoji', emoji: '🪙' },
  slashCommand: 'overview',
  path: './blocks/overview',
  command: 'npx vite build',
  output: 'dist',
  dataSources: { first_spending: spendingOf('First spending'), first_budget: budgetOf('First plan'), second_spending: spendingOf('Second spending'), second_budget: budgetOf('Second plan'), shared: sharedCosts },
  grants: [{ action: 'page.read', resource: 'data_sources' }],
});

/** One person's year: a next step for every goal, progress that fills itself in, and a check-in on Sundays. */
const goalsFor = (name: string) => ({
  name,
  description: 'The same ones Today uses, with a column for what fills them in',
  properties: {
    name: { name: 'Resolution', type: 'title' },
    area: { name: 'Area', type: 'select' },
    type: { name: 'Type', type: 'select' },
    target: { name: 'Target', type: 'number' },
    unit: { name: 'Unit', type: 'rich_text' },
    why: { name: 'Why', type: 'rich_text' },
    start: { name: 'Start', type: 'date' },
    end: { name: 'End', type: 'date' },
    counts: { name: 'Counts from', type: 'rich_text' },
  },
}) as const;
const logFor = (name: string) => ({
  name,
  description: 'The same one Today uses',
  properties: { entry: { name: 'Entry', type: 'title' }, resolution: { name: 'Resolution', type: 'relation' }, amount: { name: 'Amount', type: 'number' }, date: { name: 'Date', type: 'date' } },
}) as const;
const stepsFor = (name: string) => ({
  name,
  description: 'Name the first column after whoever it belongs to, such as “A’s steps”. Kind needs Step and Milestone.',
  properties: {
    name: { name: 'Steps', type: 'title' },
    kind: { name: 'Kind', type: 'select' },
    goal: { name: 'Goal', type: 'relation' },
    due: { name: 'Due', type: 'date' },
    done: { name: 'Done', type: 'checkbox' },
    doneOn: { name: 'Done on', type: 'date' },
    at: { name: 'At', type: 'number' },
    reward: { name: 'Reward', type: 'rich_text' },
  },
}) as const;
const wordsOf = (name: string) => ({ name, description: 'The same one Today uses', properties: { year: { name: 'Year', type: 'title' }, word: { name: 'Word for the year', type: 'rich_text' }, help: { name: 'How you can help me', type: 'rich_text' } } }) as const;
const savingsOf = (name: string) => ({ name, description: 'The list behind the expenses. Only the savings are read.', properties: { name: { name: 'What', type: 'title' }, amount: { name: 'Amount', type: 'number' }, day: { name: 'Day', type: 'date' }, category: { name: 'Category', type: 'select' } } }) as const;
worker.customBlock('year', {
  version: 1,
  name: 'My year',
  description: 'A next step for every goal, and a check-in on Sundays.',
  icon: { type: 'emoji', emoji: '🌱' },
  slashCommand: 'year',
  path: './blocks/year',
  command: 'npx vite build',
  output: 'dist',
  dataSources: {
    goals: goalsFor('Resolutions'),
    entries: logFor('Log'),
    steps: stepsFor('Steps'),
    reviews: {
      name: 'Weekly reviews',
      description: 'The same one Today uses',
      properties: { week: { name: 'Week', type: 'title' }, date: { name: 'Date', type: 'date' }, focus: { name: 'Focus for next week', type: 'rich_text' }, well: { name: 'What went well', type: 'rich_text' }, blocked: { name: 'What got in the way', type: 'rich_text' } },
    },
    year_plan: wordsOf('Year plan'),
    savings: savingsOf('Spending'),
    saving_lines: { name: 'Cutoff plan', description: 'Only the names of the savings are read.', properties: { name: { name: 'Name', type: 'title' }, kind: { name: 'Kind', type: 'select' } } },
    other_goals: goalsFor('Their resolutions'),
    other_entries: logFor('Their log'),
    other_steps: stepsFor('Their steps'),
    other_plan: wordsOf('Their year plan'),
    other_savings: savingsOf('Their spending'),
    // The same lists as the expenses block.
    spending: spendingOf('Spending'),
    budget: budgetOf('Plan'),
    shared: sharedCosts,
    trips: {
      name: 'Together',
      description: 'The list you share in Today, with columns for trips. Kind needs Trip and Plan.',
      properties: {
        name: { name: 'What', type: 'title' },
        month: { name: 'Month', type: 'date' },
        done: { name: 'Done', type: 'checkbox' },
        kind: { name: 'Kind', type: 'select' },
        from: { name: 'From', type: 'date' },
        until: { name: 'Until', type: 'date' },
        budget: { name: 'Budget', type: 'number' },
      },
    },
    gym: {
      name: 'Gym',
      description: 'The plan and what was done. Kind needs Exercise, Activity, Lift and Session. Without exercises, any movement counts',
      properties: {
        name: { name: 'Name', type: 'title' },
        kind: { name: 'Kind', type: 'select' },
        session: { name: 'Session', type: 'select' },
        order: { name: 'Order', type: 'number' },
        sets: { name: 'Sets', type: 'number' },
        reps: { name: 'Reps', type: 'rich_text' },
        weight: { name: 'Weight', type: 'number' },
        day: { name: 'Day', type: 'date' },
        how: { name: 'How', type: 'rich_text' },
      },
    },
    trip_items: {
      name: 'Trip checklist',
      description: 'Who needs both names and Both',
      properties: {
        name: { name: 'To do', type: 'title' },
        trip: { name: 'Trip', type: 'relation' },
        who: { name: 'Who', type: 'select' },
        due: { name: 'Due', type: 'date' },
        cost: { name: 'Cost', type: 'number' },
        done: { name: 'Done', type: 'checkbox' },
      },
    },
  },
  grants: [
    { action: 'page.read', resource: 'data_sources' },
    { action: 'page.insert', resource: ['data_source:entries', 'data_source:steps', 'data_source:reviews', 'data_source:trips', 'data_source:trip_items', 'data_source:gym', 'data_source:spending', 'data_source:budget', 'data_source:shared'] },
    // On goals, only what fills them in, and one number for a goal they share.
    { action: 'page.update', resource: ['data_source:entries', 'data_source:steps', 'data_source:reviews', 'data_source:goals', 'data_source:other_goals', 'data_source:trips', 'data_source:trip_items', 'data_source:gym', 'data_source:spending', 'data_source:budget', 'data_source:shared'] },
    { action: 'page.archive', resource: ['data_source:entries', 'data_source:steps', 'data_source:trip_items', 'data_source:gym', 'data_source:spending', 'data_source:budget', 'data_source:shared'] },
  ],
});

/** Saves photos picked in the journal. It needs a connection that can only open the dates, in NOTION_API_TOKEN. */
worker.webhook('photo', {
  title: 'Photos from the journal',
  description: 'Adds a photo you picked in the journal to its date.',
  execute: async (events, { notion }) => {
    for (const event of events) {
      const sent = read(event.body);
      if (sent) await savePhoto(notion, sent, undefined, process.env.PHOTO_LIST);
      else console.warn('Ignored something that was not a photo from the journal');
    }
  },
});
