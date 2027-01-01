/**
 * Writes src/links.ts: the sites your playbook links to. Notion opens only the ones a block names.
 * Run it before you publish: node blocks/playbook/links.mjs
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const at = (file) => new URL(file, import.meta.url);
const text = readFileSync(at(existsSync(at('playbook.json')) ? 'playbook.json' : 'sample.json'), 'utf8');
const sites = new Set();
JSON.parse(text, (_, value) => {
  // A whole value on its own, so an address inside a code sample doesn't count.
  if (typeof value === 'string' && /^https:\/\/\S+$/.test(value)) sites.add(new URL(value).origin);
  return value;
});
writeFileSync(at('../../src/links.ts'), `/** The sites the playbook links to. Written by blocks/playbook/links.mjs. */\nexport const LINKS: \`https://\${string}\`[] = ${JSON.stringify([...sites].sort(), null, 2).replaceAll('"', "'").replace(/'\n\]/, "',\n]")};\n`);
console.log(`${sites.size} sites`);
if (sites.size > 50) {
  console.error('Notion allows 50 sites per block. Point some links at sites you already use.');
  process.exit(1);
}
