// src/config/index.ts
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const e = (k: string, f = "") => process.env[k] ?? f;
const eList = (k: string) => e(k).split(",").map(s => s.trim()).filter(Boolean);
const eBool = (k: string, f = true) => e(k) ? e(k).toLowerCase() !== "false" : f;
const eInt = (k: string, f: number) => { const v = parseInt(e(k)); return isNaN(v) ? f : v; };

export const config = {
  outputDir:           e("OUTPUT_DIR", "G:\\Ai Employee\\screenshots"),
  cronSchedule:        e("CRON_SCHEDULE", "0 8 * * *"),

  // Facebook আলাদা credentials
  facebookEmail:       e("FACEBOOK_EMAIL"),
  facebookPassword:    e("FACEBOOK_PASSWORD"),

  // Instagram আলাদা credentials
  instagramEmail:      e("INSTAGRAM_EMAIL"),
  instagramPassword:   e("INSTAGRAM_PASSWORD"),

  // Twitter আলাদা credentials
  twitterEmail:        e("TWITTER_EMAIL"),
  twitterPassword:     e("TWITTER_PASSWORD"),
  twitterUsername:     e("TWITTER_USERNAME"),

  // Accounts to monitor
  facebookPages:       eList("FACEBOOK_PAGES"),
  instagramAccounts:   eList("INSTAGRAM_ACCOUNTS"),
  twitterAccounts:     eList("TWITTER_ACCOUNTS"),
  youtubeChannels:     eList("YOUTUBE_CHANNELS"),
  websites:            eList("WEBSITES"),

  // YouTube API
  youtubeApiKey:       e("YOUTUBE_API_KEY"),

  // Settings
  screenshotWidth:     eInt("SCREENSHOT_WIDTH", 1366),
  screenshotHeight:    eInt("SCREENSHOT_HEIGHT", 768),
  headless:            eBool("HEADLESS", false),
  maxPostsPerPage:     eInt("MAX_POSTS_PER_PAGE", 0),
} as const;
