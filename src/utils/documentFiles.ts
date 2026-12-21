import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

// The "documents" files are private: they are opened with links that stop working after a short time.

export const BUCKET = 'documents';
export const MAX_DOCUMENT_MB = 25;

export const tooLarge = (file: File, isAr: boolean) =>
  file.size > MAX_DOCUMENT_MB * 1024 * 1024
    ? (isAr ? `الملف أكبر من ${MAX_DOCUMENT_MB} ميجابايت.` : `The file is larger than ${MAX_DOCUMENT_MB} MB.`)
    : '';

/** Name used inside storage, which does not accept every language. The real name is saved separately. */
export const storageName = (file: File) => {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toLowerCase() || 'bin';
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension}`;
};

export const formatSize = (bytes?: number) =>
  !bytes ? '' : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

export const formatDay = (value: string | undefined | null, isAr: boolean) =>
  value ? new Date(value).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** The storage path inside an old saved link, or '' when it is some other address */
export function pathFromUrl(url?: string | null, bucket = BUCKET): string {
  const found = new RegExp(`/storage/v1/object/(?:public|sign)/${bucket}/([^?]+)`).exec(url || '');
  return found ? decodeURIComponent(found[1]) : '';
}

/** A link that works for one minute: long enough to open the file, too short to pass on */
export async function signedUrl(path: string, download?: string, bucket = BUCKET): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 60, download ? { download } : undefined);
  return error ? '' : data?.signedUrl || '';
}

/** Turns an old saved link into one that works now */
export async function signStoredUrl<T extends string | undefined | null>(url: T): Promise<T | string> {
  const path = pathFromUrl(url);
  return path ? (await signedUrl(path)) || url : url;
}

/** Writes down that a file was opened, so the office knows a client saw it. Never blocks the opening. */
export function logFileOpen(path: string, how: 'view' | 'download' = 'view') {
  try {
    void Promise.resolve(supabase.rpc('log_file_open', { p_path: path, p_how: how })).catch(() => undefined);
  } catch { /* the log is not important enough to stop the file */ }
}

/** Opens a file in a new tab. False when the person may not open it. */
export async function openDocument(path: string, bucket = BUCKET): Promise<boolean> {
  // The tab is opened at once, or the browser blocks it
  const tab = window.open('', '_blank');
  const url = await signedUrl(path, undefined, bucket);
  if (!url) {
    tab?.close();
    return false;
  }
  if (bucket === BUCKET) logFileOpen(path, 'view');
  if (tab) {
    tab.opener = null;
    tab.location.href = url;
  } else window.location.assign(url);
  return true;
}

export async function downloadDocument(path: string, name: string): Promise<boolean> {
  const url = await signedUrl(path, name);
  if (!url) return false;
  logFileOpen(path, 'download');
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  return true;
}

export async function uploadDocument(path: string, file: File): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
}

/** Removes a file from storage. Also removes its saved name. */
export async function deleteDocument(path: string): Promise<boolean> {
  const { data, error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error || !data?.length) return false;
  await supabase.from('document_files').delete().eq('path', path);
  return true;
}

export interface DocumentFile {
  path: string;
  client_id: string;
  file_name: string;
  shared: boolean;
  created_at: string;
  /** 1 when first shared with the client, 2 and up for corrected versions */
  version?: number | null;
  /** When it was shared with the client */
  issued_at?: string | null;
  /** The older version this one corrects */
  replaces?: string | null;
  /** The newer version that corrects this one */
  replaced_by?: string | null;
}

/** "v2", or '' for a file that was never shared */
export const versionText = (f?: Pick<DocumentFile, 'version'> | null) => (f?.version ? `v${f.version}` : '');

/** Staff send a corrected version of a shared file. The new file must already be uploaded into the same folder. */
export async function shareCorrectedVersion(oldPath: string, newPath: string, name: string): Promise<DocumentFile> {
  const { data, error } = await supabase.rpc('share_corrected_version', { p_old: oldPath, p_new: newPath, p_name: name });
  if (error) throw new Error(error.message);
  return data as DocumentFile;
}

/** Real names of one company's files, and which of them the client may see */
export function useDocumentFiles(clientId: string | null | undefined) {
  const [files, setFiles] = useState<Record<string, DocumentFile>>({});
  const [error, setError] = useState('');
  /** The company whose files were read, so a page can tell "none" from "not read yet" */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!clientId) return setFiles({});
    const { data, error } = await supabase.from('document_files').select('*').eq('client_id', clientId);
    setError(error?.message || '');
    if (error) return;
    setFiles(Object.fromEntries((data || []).map((f: DocumentFile) => [f.path, f])));
    setLoadedFor(clientId);
  }, [clientId]);

  useEffect(() => { reload(); }, [reload]);

  /** Saves the real name, and keeps the sharing choice. Returns an error text or ''. */
  const save = async (path: string, fileName: string, shared = files[path]?.shared || false) => {
    if (!clientId) return '';
    const row = { path, client_id: clientId, file_name: fileName, shared };
    const { data, error } = files[path]
      ? await supabase.from('document_files').update({ file_name: fileName, shared }).eq('path', path).select('*')
      : await supabase.from('document_files').insert(row).select('*');
    if (error || !data?.length) return error?.message || 'Not saved';
    setFiles(all => ({ ...all, [path]: data[0] as DocumentFile }));
    return '';
  };

  return { files, save, reload, error, loaded: !!clientId && loadedFor === clientId };
}
