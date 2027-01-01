/** Notion takes up to 2,000 characters in one piece, and 100 pieces. */
export const MOST = 190_000;

/** Cuts a long text into pieces, and never in the middle of an emoji. */
export function pieces(text: string, size = 2000) {
  const all: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = at + size;
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    all.push(text.slice(at, end));
    at = end;
  }
  return all;
}
