/**
 * The Q chat's reading column: the transcript rows and the composer share it,
 * so their left edges line up. 768px matches ChatGPT's and Claude's thread
 * width (48rem). Kept apart from the shared `macro-message-width` utility,
 * which channels still use at 920px.
 */
export const CHAT_COLUMN_CLASS =
  'w-full max-w-full sm:max-w-[768px] sm:min-w-[250px]';
