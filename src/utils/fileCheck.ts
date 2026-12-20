/** The one check for files a client sends, in Documents and in Messages. */

const ALLOWED = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];

/** HEIC is left out on purpose: an iPhone then sends its photos as JPEG, which every computer can open */
export const CLIENT_FILE_TYPES = 'image/jpeg,image/png,image/webp,.pdf,.doc,.docx,.xls,.xlsx';

const startsWith = (bytes: Uint8Array, ...expected: number[]) => expected.every((b, i) => bytes[i] === b);
const textAt = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.slice(from, from + length));

/** Compares the first bytes with the ending of the name, so a renamed program is refused */
function looksRight(extension: string, bytes: Uint8Array): boolean {
  switch (extension) {
    // Some programs write a few characters before the PDF mark
    case 'pdf': return textAt(bytes, 0, bytes.length).includes('%PDF-');
    case 'jpg': case 'jpeg': case 'png': case 'webp': case 'heic': case 'heif':
      // Phones sometimes keep the old name after converting a photo, so any photo type is accepted
      return startsWith(bytes, 0xff, 0xd8, 0xff) || startsWith(bytes, 0x89, 0x50, 0x4e, 0x47)
        || (textAt(bytes, 0, 4) === 'RIFF' && textAt(bytes, 8, 4) === 'WEBP') || textAt(bytes, 4, 4) === 'ftyp';
    // New Office files are zip files. The old kind, and files with a password, start differently
    default: return startsWith(bytes, 0x50, 0x4b) || startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0);
  }
}

/** The reason a file cannot be sent, or '' when it is fine */
export async function checkClientFile(file: File, maxMb: number, isAr: boolean): Promise<string> {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() || '';
  if (!ALLOWED.includes(extension)) {
    return isAr ? 'يمكنك إرسال ملفات PDF أو Word أو Excel أو الصور فقط.' : 'You can send PDF, Word, Excel or photo files only.';
  }
  if (!file.size) return isAr ? 'هذا الملف فارغ.' : 'This file is empty.';
  if (file.size > maxMb * 1024 * 1024) return isAr ? `الملف أكبر من ${maxMb} ميجابايت.` : `The file is larger than ${maxMb} MB.`;
  try {
    const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    if (!looksRight(extension, bytes)) {
      return isAr ? 'الملف تالف أو أن نوعه لا يطابق اسمه.' : 'This file is damaged, or its type does not match its name.';
    }
  } catch {
    return isAr ? 'تعذرت قراءة الملف. اختره مرة أخرى.' : 'The file could not be read. Please choose it again.';
  }
  return '';
}
