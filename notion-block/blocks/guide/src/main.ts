import '@fontsource-variable/hanken-grotesk';
import '../../today/src/style.css';
import './pair.css';
import './style.css';
import { initCustomBlock } from '@notionhq/custom-blocks';
import { openPage } from '@notionhq/custom-blocks/navigation';
import { NotionPage } from '@notionhq/custom-blocks/pages';
import { getTheme, subscribeToTheme } from '@notionhq/custom-blocks/preferences';
import { film } from './film';
import { counting, guide, homeButton, stepping, type People } from './guide';

// Optional and never committed: {"names": ["A", "B"], "since": "2020-01-31"}
const personal = Object.values(import.meta.glob<People>('../personal.json', { eager: true, import: 'default' }))[0];

// Everything here is fixed text, so it can show before Notion answers.
const root = document.getElementById('root')!;
root.append(...guide(personal ?? {}));
film(root, { steps: stepping(), ...(document.querySelector('.count') && { opening: counting(personal!.since!) }) });
try {
  await initCustomBlock();
  const theme = (value: string) => (document.documentElement.dataset.theme = value);
  theme(getTheme());
  subscribeToTheme(theme);
  const home = NotionPage.fromKey('home');
  if ((await home.get()).status === 'success') {
    homeButton(async () => {
      const result = await openPage(home, { mode: 'center_peek' });
      if (result.status === 'error') console.warn(`${result.error.code}: ${result.error.message}`);
      return result.status === 'success';
    });
  }
} catch (error) {
  console.error(error);
}
