// src/types.ts
export type Platform = "facebook" | "instagram" | "twitter" | "youtube" | "website";

export interface Post {
  id: string;
  platform: Platform;
  source: string;        // page/channel name
  caption: string;
  url: string;
  postDate: string;      // YYYY-MM-DD (post-এর আসল তারিখ)
  createdTime: string;   // ISO full timestamp
  imageUrl?: string;
}

export interface ScraperResult {
  platform: Platform;
  source: string;
  posts: Post[];
  error?: string;
}
