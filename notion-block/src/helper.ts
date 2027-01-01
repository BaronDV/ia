/**
 * The address of your photo helper, from `ntn workers webhooks list`. Leave it empty here: anyone who has the
 * address can send photos to it, so set it only in the copy you publish from. While it's empty, photos are
 * added in Notion instead.
 */
export const HELPER: string = '';

/**
 * The address of the helper for Second Brain. It only takes the ID of a row in the Helper list, but keep it out of
 * here all the same. While it's empty, notes open in Notion instead.
 */
export const NOTES_HELPER: string = '';
