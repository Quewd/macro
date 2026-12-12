/** Test helper: the presigned addresses the image proxy service returns. */
export function presignedFixture(subjects: string[], expires: number) {
  const SEVEN_DAYS = 604800;
  const signedAt = new Date((expires - SEVEN_DAYS) * 1000)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  return {
    expires,
    urls: Object.fromEntries(
      subjects
        .filter(
          (subject) => !subject.endsWith('/') && !subject.endsWith('.m3u8')
        )
        .map((subject) => [
          subject,
          `https://acct.r2.cloudflarestorage.com/media/${subject}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=${signedAt}&X-Amz-Expires=${SEVEN_DAYS}&X-Amz-Signature=sig`,
        ])
    ),
  };
}
