import '@fontsource-variable/hanken-grotesk';
import '../../today/src/style.css';
import './pair.css';
import './style.css';
import { initCustomBlock } from '@notionhq/custom-blocks';
import { getTheme, subscribeToTheme } from '@notionhq/custom-blocks/preferences';
import { guide, type People } from './guide';

// Optional and never committed: {"names": ["A", "B"], "since": "2020-01-31"}
const personal = Object.values(import.meta.glob<People>('../personal.json', { eager: true, import: 'default' }))[0];

// Everything here is fixed text, so it can show before Notion answers.
document.getElementById('root')!.append(...guide(personal ?? {}));
try {
  await initCustomBlock();
  const theme = (value: string) => (document.documentElement.dataset.theme = value);
  theme(getTheme());
  subscribeToTheme(theme);
} catch (error) {
  console.error(error);
}
