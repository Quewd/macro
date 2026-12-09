/** A review comment as stored in `comments.jsonl` (one JSON object per line). */
export type ReviewComment = {
  id: string;
  text: string;
  /** `location.pathname + search + hash` where the comment was made. */
  route: string;
  url: string;
  pageTitle: string;
  /** Stable CSS selector for the commented element. */
  selector: string;
  /** Nearest ancestor-or-self `data-testid`, if any. */
  testId: string | null;
  /** Nearest ancestor-or-self `aria-label`, if any. */
  ariaLabel: string | null;
  elementText: string;
  elementTag: string;
  bbox: { x: number; y: number; width: number; height: number };
  viewport: { width: number; height: number; devicePixelRatio: number };
  theme: string;
  createdAt: string;
  /** `open` until a worker's fix is confirmed; resolved comments are hidden in the UI by default. */
  status: 'open' | 'resolved';
  /** Path of the PNG relative to the review folder, e.g. `shots/<id>.png`. */
  screenshot: string | null;
  /** Absolute path of the PNG on disk (filled in by the server). */
  screenshotPath: string | null;
};

/** What the browser sends: a comment without server-assigned fields, plus the PNG data URL. */
export type ReviewCommentInput = Omit<
  ReviewComment,
  'id' | 'status' | 'screenshot' | 'screenshotPath'
> & { png: string | null };

export const REVIEW_COMMENT_PATH = '/__review/comment';
export const REVIEW_COMMENTS_PATH = '/__review/comments';
export const REVIEW_TOKEN_PATH = '/__review/token';
export const REVIEW_TOKEN_HEADER = 'x-review-token';
