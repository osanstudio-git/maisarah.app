/** The full engagement letter is kept at the end of the quotation's notes. */
const MARK = '\n##LETTER##';

export function encodeLetterNotes(summary: string, letter: unknown): string {
  return `${summary}${MARK}${JSON.stringify(letter)}`;
}

/** What the letter editor needs to open a letter that was saved earlier. */
export function letterClientData(d: { notes?: string | null; clientName?: string | null; total?: number; number?: string | null }) {
  const clientName = d.clientName || '';
  const quoteNumber = d.number || '';
  const saved = parseLetterNotes(d.notes);
  if (saved) return { clientName, quoteNumber, saved };

  // Saved before the full text was kept: rebuild from what was stored
  const notes = d.notes || '';
  const cr = notes.match(/[(]CR: ([^)]*)[)]/)?.[1];
  return {
    clientName,
    companyName: clientName,
    crNumber: cr && cr !== 'undefined' ? cr : '',
    yearsCovered: notes.match(/Covers (.+?)[.]?$/)?.[1],
    totalAmount: Number(d.total || 0),
    serviceType: 'Annual Statutory Audit',
    quoteNumber,
  };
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
