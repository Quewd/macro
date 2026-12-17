/** The storage service's quips API (`crates/quips`). */
export type QuipAuthor = {
  profileId: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
};

export type Quip = {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  author: QuipAuthor;
  likeCount: number;
  replyCount: number;
  likedByMe: boolean;
  isMine: boolean;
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
  bio: string;
  joinedAt: string;
  followerCount: number;
  followingCount: number;
  followedByMe: boolean;
  isMe: boolean;
};

export type FeedTab = 'latest' | 'following';
