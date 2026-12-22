/** The storage service's quips API (`crates/quips`). */
export type QuipAuthor = {
  profileId: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
  /** A picture chosen on the profile (a static file id); wins over `avatarUrl`. */
  avatarFileId: string | null;
  official: boolean;
  /** Set when this is a source feed, not a person: always show its label. */
  source?: SourceLabel | null;
};

/** What a source feed is: someone's public posts on another site, not run by them. */
export type SourceLabel = {
  platform: string;
  platformName: string;
  personName: string;
  /** "From YouTube · not run by …" */
  label: string;
  homeUrl: string;
  topic: SourceTopic;
};

export type SourceTopic =
  | 'tech_ai'
  | 'news'
  | 'creators'
  | 'music'
  | 'politics';

/** The original post a source quip comes from, with the site's own counts. */
export type QuipOrigin = {
  url: string;
  title: string | null;
  previewImageUrl: string | null;
  publishedAt: string;
  likes: number | null;
  replies: number | null;
  views: number | null;
};

export type FeedTopicState = {
  topic: SourceTopic;
  enabled: boolean;
  sources: number;
  following: number;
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
  origin?: QuipOrigin | null;
  /** Position in a list; the id, or the repost's id for a repost. */
  cursor: string;
};

export type QuipPage = {
  quips: Quip[];
  nextCursor: string | null;
  /** The home feed only: where the source feeds' share continues. */
  nextSourceCursor?: string | null;
};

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
  source?: SourceLabel | null;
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
