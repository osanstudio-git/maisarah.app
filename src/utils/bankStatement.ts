/**
 * Which column of a bank statement holds what. Headers must already be lower-case.
 * Short codes such as "cr" count only as a whole word: "description" also contains "cr".
 */
export function findBankColumns(headers: string[]) {
  const find = (parts: string[], codes: string[] = []) => {
    const byName = headers.findIndex(h => parts.some(p => h.includes(p)));
    if (byName !== -1 || !codes.length) return byName;
    return headers.findIndex(h => h.split(/[^\p{L}]+/u).some(word => codes.includes(word)));
  };
  return {
    date: find(['date', 'تاريخ']),
    description: find(['desc', 'narr', 'partic', 'بيان', 'تفاصيل']),
    reference: find(['ref', 'cheque', 'مرجع', 'chq']),
    credit: find(['credit', 'deposit', 'إيداع'], ['cr', 'له']),
    debit: find(['debit', 'withdraw', 'سحب'], ['dr', 'منه']),
    balance: find(['balance', 'رصيد']),
  };
}
