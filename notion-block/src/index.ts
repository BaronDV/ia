import { Worker } from '@notionhq/workers';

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
  },
  grants: [
    { action: 'page.read', resource: ['data_source:resolutions', 'data_source:log', 'data_source:reviews'] },
    { action: 'page.insert', resource: ['data_source:resolutions', 'data_source:log', 'data_source:reviews'] },
    { action: 'page.update', resource: ['data_source:resolutions', 'data_source:log', 'data_source:reviews'] },
    // Undo unlinks the entry and archives it. Nothing else is ever archived.
    { action: 'page.archive', resource: 'data_source:log' },
  ],
});
