// Size limits shared by the knowledge-base form (client) and its server checks.

/** One article: room for a long history or prospectus (~2000 Bengali words is ~13,000 characters). */
export const MAX_ARTICLE_CHARS = 30_000;
export const MAX_ARTICLE_TITLE_CHARS = 200;

/** Browsers submit a textarea's line breaks as \r\n; count them as one character, like the form does. */
export function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}
