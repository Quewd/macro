/** The storage service's quips API (`crates/quips`). */
export type QuipAuthor = {
  profileId: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
  /** A picture chosen on the profile (a static file id); wins over `avatarUrl`. */
  avatarFileId: string | null;
  official: boolean;
};

export type QuipMedia = { kind: 'image' | 'video'; fileId: string };

export type QuotedQuip = {
  id: string;
  body: string;
  createdAt: string;
  author: QuipAuthor;
  media: QuipMedia[];
};

export type Quip = {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  author: QuipAuthor;
  likeCount: number;
  replyCount: number;
  repostCount: number;
  likedByMe: boolean;
  repostedByMe: boolean;
  isMine: boolean;
  media: QuipMedia[];
  quote: QuotedQuip | null;
  repostedBy: QuipAuthor | null;
  pinned: boolean;
  /** Position in a list; the id, or the repost's id for a repost. */
  cursor: string;
};

export type QuipPage = { quips: Quip[]; nextCursor: string | null };

export type QuipThread = {
  parent: Quip | null;
  quip: Quip;
  replies: Quip[];
  nextCursor: string | null;
};

export type QuipsProfile = {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
  avatarFileId: string | null;
  displayName: string | null;
  bio: string;
  joinedAt: string;
  followerCount: number;
  followingCount: number;
  quipCount: number;
  followedByMe: boolean;
  mutedByMe: boolean;
  blockedByMe: boolean;
  official: boolean;
  isMe: boolean;
};

export type PersonCard = {
  author: QuipAuthor;
  bio: string;
  followerCount: number;
  followedByMe: boolean;
};

export type Discover = {
  trending: { tag: string; count: number }[];
  whoToFollow: PersonCard[];
};

export type SearchResults = { people: PersonCard[]; quips: QuipPage };

export type NotificationKind =
  | 'mention'
  | 'reply'
  | 'like'
  | 'repost'
  | 'quote'
  | 'follow';

export type QuipNotification = {
  id: string;
  kind: NotificationKind;
  actor: QuipAuthor;
  quip: { id: string; body: string } | null;
  read: boolean;
  createdAt: string;
};

export type NotificationPage = {
  notifications: QuipNotification[];
  nextCursor: string | null;
  unread: number;
};

export type NewQuip = {
  body: string;
  parentId?: string;
  quoteId?: string;
  media?: QuipMedia[];
};

export type ProfileUpdate = {
  handle?: string;
  bio?: string;
  displayName?: string;
  avatarFileId?: string;
};

export type FeedTab = 'latest' | 'following';
export type ProfileTab = 'quips' | 'replies' | 'media';

/** One report on a quip, as the official account sees it. */
export type ReportEntry = {
  quipId: string;
  body: string;
  author: QuipAuthor;
  reporter: QuipAuthor;
  reason: string;
  createdAt: string;
  deleted: boolean;
};
