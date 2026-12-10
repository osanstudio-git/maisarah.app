/** The full engagement letter is kept at the end of the quotation's notes. */
const MARK = '\n##LETTER##';

export function encodeLetterNotes(summary: string, letter: unknown): string {
  return `${summary}${MARK}${JSON.stringify(letter)}`;
}

export function parseLetterNotes(notes?: string | null): Record<string, any> | null {
  const i = (notes || '').indexOf(MARK);
  if (i < 0) return null;
  try {
    return JSON.parse((notes as string).slice(i + MARK.length));
  } catch {
    return null;
  }
}
