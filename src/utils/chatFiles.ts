import { supabase } from '../lib/supabaseClient';

export const MAX_FILE_MB = 10;

export interface ChatFile {
  file_path: string;
  file_name: string;
  file_type: 'image' | 'document';
}

/** Saves a file to the private chat storage, in the sender's own folder. */
export async function uploadChatFile(file: File, userId: string): Promise<ChatFile> {
  // The real name is kept with the message: storage does not accept every language in a path
  const extension = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toLowerCase() || 'bin';
  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('chat-files').upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return { file_path: path, file_name: file.name, file_type: file.type.startsWith('image/') ? 'image' : 'document' };
}

/** Downloads through a link that works for one minute. Returns false when not allowed. */
export async function openChatFile(path: string, name: string): Promise<boolean> {
  const { data, error } = await supabase.storage.from('chat-files').createSignedUrl(path, 60, { download: name });
  if (error || !data?.signedUrl) return false;
  const link = document.createElement('a');
  link.href = data.signedUrl;
  link.download = name;
  link.rel = 'noreferrer';
  link.click();
  return true;
}
