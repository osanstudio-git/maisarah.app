/**
 * Phone numbers CRM sends to sales people to call. Each one is a lead with `call` in its
 * notes: it stays out of the lead lists until the person shows interest.
 */

export type CallResult = '' | 'no_answer' | 'callback' | 'interested' | 'not_interested';

export interface CallInfo {
  result: CallResult;
  tries: number;
  /** When it was last called */
  at: string;
  /** Who sent the number */
  by: string;
  sentAt: string;
}

export const RESULT_NAMES: Record<CallResult, [string, string]> = {
  '': ['Not called', 'لم يتم الاتصال'],
  no_answer: ['No answer', 'لا يوجد رد'],
  callback: ['Call back', 'معاودة الاتصال'],
  interested: ['Interested', 'مهتم'],
  not_interested: ['Not interested', 'غير مهتم'],
};

/** Where a sent number stands now */
export type Outcome = 'not_called' | 'no_answer' | 'callback' | 'interested' | 'not_interested' | 'won';

/** id, English, Arabic, badge colour */
export const OUTCOMES: [Outcome, string, string, string][] = [
  ['not_called', 'Not called', 'لم يتصل', 'bg-gray-100 text-gray-700'],
  ['no_answer', 'No answer', 'لا رد', 'bg-amber-50 text-amber-800'],
  ['callback', 'Call back', 'معاودة', 'bg-blue-50 text-blue-800'],
  ['interested', 'Interested', 'مهتم', 'bg-green-50 text-green-800'],
  ['not_interested', 'Not interested', 'غير مهتم', 'bg-red-50 text-red-800'],
  ['won', 'Won', 'تم الكسب', 'bg-green-100 text-green-900'],
];

export const outcomeOf = (call: CallInfo, stage: string): Outcome => {
  if (stage === 'won') return 'won';
  // moved on to a later stage: they were interested
  if (call.result === 'interested' || !['new', 'contacted', 'lost'].includes(stage)) return 'interested';
  if (call.result === 'not_interested' || stage === 'lost') return 'not_interested';
  return call.result || 'not_called';
};

/** What was written at the last call (the history is newest first) */
export const lastCallNote = (history?: { action?: string; details?: string }[]) =>
  history?.find(h => h.action?.startsWith('Call:'))?.details || '';

/** "2026-12-20 14:05" */
export const callTime = (at?: string) =>
  at ? `${new Date(at).toLocaleDateString('en-CA')} ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';

/** Still to be called */
export const waitingCall = (call: CallInfo | undefined, stage: string) =>
  !!call && call.result !== 'interested' && call.result !== 'not_interested' && (stage === 'new' || stage === 'contacted');

/** Only a number so far, not a lead: nobody has shown interest */
export const isCallNumber = (call: CallInfo | undefined, stage: string) =>
  !!call && call.result !== 'interested' && ['new', 'contacted', 'lost'].includes(stage);

export const lastDigits = (phone?: string | null) => (phone || '').replace(/\D/g, '').slice(-8);

/** Oman numbers are often written without the country code */
export function tidyPhone(value: string): string {
  const plus = value.trim().startsWith('+');
  const digits = value.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length === 8 && !plus) return `+968 ${digits}`;
  if (digits.length === 11 && digits.startsWith('968')) return `+968 ${digits.slice(3)}`;
  return `+${digits}`;
}

export interface PastedNumber {
  name: string;
  phone: string;
}

export type ContactKind = 'company' | 'sanad' | 'b2b';

export interface Contact {
  /** Company (default), Sanad office or B2B partner */
  kind?: ContactKind;
  /** Owner / contact person */
  name: string;
  phone: string;
  email: string;
  company?: string;
  country?: string;
  cr?: string;
}

const EMAIL = /[^\s,;<>|]+@[^\s,;<>|]+\.[^\s,;<>|]+/;

export const validEmail = (value: string) => new RegExp(`^${EMAIL.source}$`).test(value.trim());

/** Reads Company / Sanad / B2B from a typed word; anything else is a company */
export const kindOf = (word: string): ContactKind => /sanad|سند/i.test(word) ? 'sanad' : /b2b|partner|شريك/i.test(word) ? 'b2b' : 'company';

/** Finds the columns in a heading row; null when fewer than two known headings */
function headingColumns(cells: string[]) {
  const heads = cells.map(h => String(h ?? '').trim().toLowerCase());
  const find = (test: RegExp, skip: number[] = []) => heads.findIndex((h, i) => !skip.includes(i) && test.test(h));
  const company = find(/company/);
  const owner = find(/owner|contact person|^name$/, company < 0 ? [] : [company]);
  const phone = find(/^contact$|phone|mobile|tel|whatsapp/);
  const email = find(/e-?mail/);
  const country = find(/country|nationality/);
  const cr = find(/^cr\b|^cr$|commercial|registration/);
  const type = find(/^type$|category|kind/);
  const known = [company, owner, phone, email, country, cr].filter(i => i >= 0).length;
  return known < 2 ? null : { company, owner, phone, email, country, cr, type };
}

/** "🗺 Egypt" (an Excel country cell) becomes "Egypt" */
const plainText = (value: string) => value.replace(/[^\p{L}\p{N}\s.&'()-]/gu, '').replace(/\s+/g, ' ').trim();

/**
 * Rows of a sheet (from a pasted list or an Excel file). The heading row is found by its names
 * (Company, Owner, Contact / Phone, Email, Country, CR) in the first 10 rows, so a title row above it is fine;
 * other columns (Sl.no, Update...) are ignored. Returns null when no heading row is found.
 */
export function readSheetRows(table: string[][]): Contact[] | null {
  let at = -1;
  let cols: ReturnType<typeof headingColumns> = null;
  for (let i = 0; i < Math.min(table.length, 10) && !cols; i++) {
    cols = headingColumns(table[i] || []);
    if (cols) at = i;
  }
  if (!cols) return null;
  const c = cols;
  const cell = (cells: string[], i: number) => (i >= 0 ? String(cells[i] ?? '').trim() : '');
  return table.slice(at + 1).map(cells => ({
    company: cell(cells, c.company),
    name: cell(cells, c.owner),
    phone: cell(cells, c.phone),
    email: cell(cells, c.email),
    country: plainText(cell(cells, c.country)),
    cr: cell(cells, c.cr).replace(/\D/g, ''),
    kind: kindOf(cell(cells, c.type)),
  })).filter(x => x.company || x.name || x.phone || x.email);
}

/** A list copied from Excel WITH its header row; null when there is no heading row, so the plain list reader is used instead. */
export function parseSheet(text: string): Contact[] | null {
  const lines = text.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim());
  if (lines.length < 2 || !lines[0].includes('\t')) return null;
  return readSheetRows(lines.map(l => l.split('\t')));
}

/** A pasted list (from Excel or a message): one person a line, with a name, number and email in any order. */
export function parseContacts(text: string): Contact[] {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const email = line.match(EMAIL)?.[0] || '';
    const rest = email ? line.replace(email, ' ') : line;
    const found = parseNumbers(rest).numbers[0];
    if (found) return { name: found.name === found.phone ? '' : found.name, phone: found.phone, email };
    return { name: rest.replace(/[,;\t|:]+/g, ' ').replace(/\s+/g, ' ').trim(), phone: '', email };
  });
}

/** One number a line, with or without a name, in either order. Excel pastes work too. */
export function parseNumbers(text: string): { numbers: PastedNumber[]; unread: string[] } {
  const numbers: PastedNumber[] = [];
  const unread: string[] = [];
  for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    const found = (line.match(/\+?\d[\d \-()]*\d/g) || []).find(m => m.replace(/\D/g, '').length >= 8);
    if (!found) {
      unread.push(line);
      continue;
    }
    const name = line.replace(found, ' ').replace(/[,;\t|:]+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '').replace(/\s+/g, ' ');
    const phone = tidyPhone(found);
    numbers.push({ name: name || phone, phone });
  }
  return { numbers, unread };
}
