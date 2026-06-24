// src/scrapers/youtube.ts
import axios from "axios";
import { Browser, Page } from "playwright";
import { createContext } from "../utils/browser";
import { takeScreenshot, screenshotFilename } from "../utils/screenshot";
import { makeOutputFolder, saveCaptionFile, sanitize, toDateStr, isAlreadySaved, markSaved, saveProgress } from "../utils/helpers";
import type { Post, ScraperResult } from "../types";

const YT = "https://www.googleapis.com/youtube/v3";

async function scrapeWithBrowser(browser: Browser, channelInput: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<Post[]> {
  const handle = channelInput.replace(/https?:\/\/(www\.)?youtube\.com\//i, "").replace(/\/$/, "").trim();
  const channelUrl = handle.startsWith("@") ? `https://www.youtube.com/${handle}/videos` : `https://www.youtube.com/@${handle}/videos`;

  const context = await createContext(browser, "youtube");
  const page = await context.newPage();
  const posts: Post[] = [];
  let postIndex = 1;

  try {
    await page.goto(channelUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(4000);

    // Cookie popup dismiss
    try {
      const btn = page.locator('button:has-text("Accept all"), button:has-text("Reject all")').first();
      if (await btn.isVisible({ timeout: 2000 })) await btn.click();
    } catch { /* ignore */ }

    let channelName = handle;
    try { channelName = (await page.locator("ytd-channel-name #text, #channel-name").first().textContent({ timeout: 3000 })) ?? handle; channelName = channelName.trim(); } catch { /* ignore */ }

    // সব video links collect করো
    const videoUrls = new Set<string>();
    let lastHeight = 0;
    let noNewCount = 0;

    while (true) {
      const links = await page.locator('a#video-title-link[href*="/watch?v="], a#thumbnail[href*="/watch?v="]').all();
      for (const link of links) {
        const href = await link.getAttribute("href") ?? "";
        if (href.includes("/watch?v=")) videoUrls.add(href);
      }
      if (maxPosts > 0 && videoUrls.size >= maxPosts) break;
      await page.evaluate(() => window.scrollBy(0, 2000));
      await page.waitForTimeout(2000);
      const h = await page.evaluate(() => document.body.scrollHeight);
      if (h === lastHeight) { noNewCount++; if (noNewCount >= 4) break; } else { noNewCount = 0; lastHeight = h; }
    }

    console.log(`  📋 ${videoUrls.size}টি video URL পাওয়া গেছে`);

    for (const href of videoUrls) {
      if (maxPosts > 0 && posts.length >= maxPosts) break;
      const match = href.match(/v=([^&]+)/);
      const videoId = match?.[1] ?? "";
      if (!videoId || isAlreadySaved(progress, "youtube", channelName, videoId)) continue;

      const videoUrl = `https://www.youtube.com${href}`;
      try {
        await page.goto(videoUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
        await page.waitForTimeout(3000);

        let title = "";
        try { title = (await page.locator("h1.ytd-watch-metadata yt-formatted-string, h1.title").first().textContent({ timeout: 3000 })) ?? ""; title = title.trim(); } catch { /* ignore */ }

        const postDate = toDateStr(new Date().toISOString());
        const folder = makeOutputFolder(outputDir, postDate, "youtube", sanitize(channelName));
        const post: Post = { id: videoId, platform: "youtube", source: channelName, caption: title || videoId, url: videoUrl, postDate, createdTime: new Date().toISOString() };
        saveCaptionFile(folder, post, postIndex);
        await takeScreenshot(page, screenshotFilename(folder, postIndex));
        markSaved(progress, "youtube", channelName, videoId);
        saveProgress(progress);
        posts.push(post);
        postIndex++;
        console.log(`    ✓ [${postIndex - 1}] ${title.slice(0, 60)}`);
      } catch { console.log(`    ⚠️  Skip: ${videoId}`); }
    }
  } finally { await context.close(); }
  return posts;
}

async function scrapeWithApi(browser: Browser, channelInput: string, apiKey: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<Post[]> {
  const clean = channelInput.replace(/https?:\/\/(www\.)?youtube\.com\/(channel\/|@)?/i, "").replace(/\/$/, "").trim();
  let channelId = "";
  let channelName = clean;

  if (/^UC[\w-]{22}$/.test(clean)) { channelId = clean; }
  else {
    const handle = clean.replace(/^@/, "");
    try {
      const { data } = await axios.get(`${YT}/channels`, { params: { key: apiKey, forHandle: handle, part: "id,snippet" }, timeout: 10000 });
      channelId = data?.items?.[0]?.id ?? "";
      channelName = data?.items?.[0]?.snippet?.title ?? clean;
    } catch { /* ignore */ }
  }
  if (!channelId) return [];

  const context = await createContext(browser, "youtube_api");
  const page = await context.newPage();
  const posts: Post[] = [];
  let pageToken = "";
  let postIndex = 1;

  try {
    while (true) {
      const params: Record<string, string> = { key: apiKey, channelId, part: "snippet", order: "date", type: "video", maxResults: "50" };
      if (pageToken) params.pageToken = pageToken;
      const { data } = await axios.get(`${YT}/search`, { params, timeout: 20000 });
      const items = data?.items ?? [];

      for (const item of items) {
        if (maxPosts > 0 && posts.length >= maxPosts) break;
        const videoId = item.id?.videoId ?? "";
        if (!videoId || isAlreadySaved(progress, "youtube", channelName, videoId)) continue;
        const sn = item.snippet ?? {};
        const postDate = toDateStr(sn.publishedAt ?? "");
        const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
        const folder = makeOutputFolder(outputDir, postDate, "youtube", sanitize(channelName));
        const caption = `${sn.title ?? ""}\n\n${(sn.description ?? "").slice(0, 500)}`;
        const post: Post = { id: videoId, platform: "youtube", source: channelName, caption, url: videoUrl, postDate, createdTime: sn.publishedAt ?? new Date().toISOString() };
        saveCaptionFile(folder, post, postIndex);
        try {
          await page.goto(videoUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
          await page.waitForTimeout(3000);
          await takeScreenshot(page, screenshotFilename(folder, postIndex));
        } catch { /* ignore */ }
        markSaved(progress, "youtube", channelName, videoId);
        saveProgress(progress);
        posts.push(post);
        postIndex++;
        console.log(`    ✓ [${postIndex - 1}] ${sn.title?.slice(0, 60)}`);
      }
      if (maxPosts > 0 && posts.length >= maxPosts) break;
      pageToken = data?.nextPageToken ?? "";
      if (!pageToken) break;
    }
  } finally { await context.close(); }
  return posts;
}

export async function scrapeYouTube(browser: Browser, channels: string[], apiKey: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<ScraperResult[]> {
  const results: ScraperResult[] = [];
  for (const channel of channels) {
    console.log(`\n  🔴 YouTube: ${channel}`);
    try {
      const posts = apiKey
        ? await scrapeWithApi(browser, channel, apiKey, outputDir, maxPosts, progress)
        : await scrapeWithBrowser(browser, channel, outputDir, maxPosts, progress);
      console.log(`  ✅ ${posts.length}টি video সম্পন্ন`);
      results.push({ platform: "youtube", source: channel, posts });
    } catch (err) {
      results.push({ platform: "youtube", source: channel, posts: [], error: String(err) });
    }
  }
  return results;
}
