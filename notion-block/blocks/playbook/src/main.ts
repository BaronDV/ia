import '@fontsource-variable/hanken-grotesk';
import '../../today/src/style.css';
import '../../guide/src/pair.css';
import '../../day/src/style.css';
import '../../brain/src/style.css';
import './style.css';
import { initCustomBlock } from '@notionhq/custom-blocks';
import { getTheme, subscribeToTheme } from '@notionhq/custom-blocks/preferences';
import { h } from '../../today/src/dom';
import { start } from './app';

const root = document.getElementById('root')!;
try {
  await initCustomBlock();
  const theme = (value: string) => (document.documentElement.dataset.theme = value);
  theme(getTheme());
  subscribeToTheme(theme);
  start(root);
} catch (error) {
  console.error(error);
  root.replaceChildren(h('p', null, "This didn't open. Close this page in Notion and open it again."));
}
