import { supabase } from '../lib/supabaseClient';

export const DOCUMENTS_BUCKET = 'documents';
export const FOLDER_PLACEHOLDER_NAME = '.folder';

export function isFolderPlaceholder(fileName?: string | null): boolean {
  if (!fileName) return true;
  return fileName === FOLDER_PLACEHOLDER_NAME || fileName === '.emptyFolderPlaceholder';
}

export function getCompanyVaultPrefix(clientId: string): string {
  return `companies/${clientId}/vault`;
}

/**
 * Automatically initializes the company's document folder structure in Supabase Storage
 * (`companies/<clientId>/common` and `companies/<clientId>/vault`) when a new client/company
 * is registered. Non-blocking so database registration never fails on storage limits.
 */
export async function ensureCompanyDocumentFolder(
  clientId?: string | null,
  companyName?: string | null
): Promise<void> {
  if (!clientId) return;

  try {
    const markerContent = JSON.stringify({
      client_id: clientId,
      company_name: companyName || 'Company',
      initialized_at: new Date().toISOString(),
    });
    const markerBlob = new Blob([markerContent], { type: 'application/json' });

    await Promise.allSettled([
      supabase.storage
        .from(DOCUMENTS_BUCKET)
        .upload(`companies/${clientId}/vault/${FOLDER_PLACEHOLDER_NAME}`, markerBlob, {
          upsert: true,
          contentType: 'application/json',
        }),
      supabase.storage
        .from(DOCUMENTS_BUCKET)
        .upload(`companies/${clientId}/common/${FOLDER_PLACEHOLDER_NAME}`, markerBlob, {
          upsert: true,
          contentType: 'application/json',
        }),
    ]);
  } catch (err) {
    console.warn('Company folder initialization notice:', err);
  }
}
