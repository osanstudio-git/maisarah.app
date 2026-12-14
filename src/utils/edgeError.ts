/** The reason an edge function refused or failed, as text ('' when it worked). */
export async function edgeError(data: any, error: any): Promise<string> {
  if (!error) return data?.error || data?.profileError || '';
  const details = await error.context?.json?.().catch(() => null);
  return details?.error || error.message || 'The server could not be reached.';
}
