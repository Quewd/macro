/**
 * Whether the Quewd Desktop download is published: the manifest answers 200
 * with JSON naming a tag. A missing file falls through to the app's catch-all
 * (a redirect or the app page), which must not count as available.
 */
export async function isDownloadAvailable(
  manifestUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
  try {
    const response = await fetchFn(manifestUrl, {
      cache: 'no-store',
      redirect: 'manual',
    });
    if (response.status !== 200) return false;
    const manifest: unknown = await response.json();
    return (
      typeof manifest === 'object' &&
      manifest !== null &&
      typeof (manifest as { tag_name?: unknown }).tag_name === 'string'
    );
  } catch {
    return false;
  }
}
