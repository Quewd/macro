// we expire slightly before the actual expiry to avoid race condition
const EXPIRE_OFFSET_SECONDS = 10;

/** When a signed file link stops working, or undefined if it doesn't say. */
const expiryTimeOfPresignedUrl = (url: string): Date | undefined => {
  try {
    const expires = new URL(url).searchParams.get('Expires');
    const expiresAtSeconds = expires ? parseInt(expires, 10) : null;
    if (!expiresAtSeconds) return undefined;
    return new Date((expiresAtSeconds - EXPIRE_OFFSET_SECONDS) * 1000);
  } catch {
    return undefined;
  }
};

export const isPresignedUrlExpired = (url: string): boolean => {
  const expires = expiryTimeOfPresignedUrl(url);
  return expires !== undefined && new Date() > expires;
};
