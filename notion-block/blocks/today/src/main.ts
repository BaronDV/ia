import '@fontsource-variable/hanken-grotesk';
import './style.css';
import { initCustomBlock } from '@notionhq/custom-blocks';
import { getTheme, subscribeToTheme } from '@notionhq/custom-blocks/preferences';
import { start } from './app';
import { h } from './dom';

const root = document.getElementById('root')!;
try {
  await initCustomBlock();
  const theme = (value: string) => (document.documentElement.dataset.theme = value);
  theme(getTheme());
  subscribeToTheme(theme);
  start(root);
} catch (error) {
  console.error(error);
  root.replaceChildren(h('p', { class: 'page' }, "This didn't open. Close this page in Notion and open it again."));
}
