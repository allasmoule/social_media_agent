// src/scrapers/website.ts
import axios from "axios";
import * as cheerio from "cheerio";
import Parser from "rss-parser";
import { Browser } from "playwright";
import { createContext } from "../utils/browser";
import { takeScreenshot, screenshotFilename } from "../utils/screenshot";
import { makeOutputFolder, saveCaptionFile, sanitize, toDateStr, isAlreadySaved, markSaved, saveProgress } from "../utils/helpers";
import type { Post, ScraperResult } from "../types";

const rssParser = new Parser({ timeout: 20000 });
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36";

function getSiteName(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

async function findRss(siteUrl: string): Promise<string | null> {
  const candidates = [`${siteUrl}/feed`, `${siteUrl}/rss`, `${siteUrl}/feed.xml`, `${siteUrl}/rss.xml`, `${siteUrl}/atom.xml`];
  for (const u of candidates) {
    try { const { status } = await axios.head(u, { timeout: 4000 }); if (status < 400) return u; } catch { /* try next */ }
  }
  try {
    const { data } = await axios.get(siteUrl, { headers: { "User-Agent": UA }, timeout: 10000 });
    const $ = cheerio.load(data);
    const link = $('link[type="application/rss+xml"], link[type="application/atom+xml"]').attr("href");
    if (link) return link.startsWith("http") ? link : `${new URL(siteUrl).origin}${link}`;
  } catch { /* ignore */ }
  return null;
}

export async function scrapeWebsites(browser: Browser, websiteUrls: string[], outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<ScraperResult[]> {
  const results: ScraperResult[] = [];

  for (const siteUrl of websiteUrls) {
    const siteName = getSiteName(siteUrl);
    console.log(`\n  🌐 Website: ${siteName}`);

    const context = await createContext(browser, "website");
    const page = await context.newPage();
    const posts: Post[] = [];
    let postIndex = 1;

    try {
      const rssUrl = await findRss(siteUrl);

      if (rssUrl) {
        console.log(`    📡 RSS: ${rssUrl}`);
        const feed = await rssParser.parseURL(rssUrl);
        for (const item of feed.items ?? []) {
          if (maxPosts > 0 && posts.length >= maxPosts) break;
          const postId = item.link ?? item.guid ?? item.title ?? "";
          if (!postId || isAlreadySaved(progress, "website", siteName, postId)) continue;

          const postDate = toDateStr(item.pubDate ?? item.isoDate ?? "");
          const title = item.title ?? "";
          const desc = cheerio.load(item.contentSnippet ?? item.content ?? "").text().trim().slice(0, 400);
          const caption = desc && desc !== title ? `${title}\n\n${desc}` : title;
          const url = item.link ?? siteUrl;

          const folder = makeOutputFolder(outputDir, postDate, "website", sanitize(siteName));
          const post: Post = { id: postId, platform: "website", source: siteName, caption, url, postDate, createdTime: item.isoDate ?? new Date().toISOString() };
          saveCaptionFile(folder, post, postIndex);

          if (url) {
            try {
              await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
              await page.waitForTimeout(2000);
              await takeScreenshot(page, screenshotFilename(folder, postIndex));
            } catch { /* ignore */ }
          }

          markSaved(progress, "website", siteName, postId);
          saveProgress(progress);
          posts.push(post);
          postIndex++;
          console.log(`    ✓ [${postIndex - 1}] ${title.slice(0, 60)}`);
        }
      } else {
        // HTML scraping
        console.log(`    🔍 RSS নেই — HTML scraping`);
        const { data: html } = await axios.get(siteUrl, { headers: { "User-Agent": UA }, timeout: 20000 });
        const $ = cheerio.load(html);
        const articles = $("article, .post, .news-item, .entry, .article-card, .card");

        for (let i = 0; i < articles.length; i++) {
          if (maxPosts > 0 && posts.length >= maxPosts) break;
          const el = articles.eq(i);
          const title = el.find("h1, h2, h3, h4").first().text().trim();
          if (!title) continue;
          const href = el.find("a[href]").first().attr("href") ?? "";
          const url = href.startsWith("http") ? href : href ? new URL(href, siteUrl).href : siteUrl;
          if (isAlreadySaved(progress, "website", siteName, url)) continue;

          const summary = el.find("p").first().text().trim().slice(0, 300);
          const caption = summary && summary !== title ? `${title}\n\n${summary}` : title;
          const postDate = toDateStr(new Date().toISOString());
          const folder = makeOutputFolder(outputDir, postDate, "website", sanitize(siteName));
          const post: Post = { id: url, platform: "website", source: siteName, caption, url, postDate, createdTime: new Date().toISOString() };
          saveCaptionFile(folder, post, postIndex);

          if (url) {
            try {
              await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
              await page.waitForTimeout(2000);
              await takeScreenshot(page, screenshotFilename(folder, postIndex));
            } catch { /* ignore */ }
          }

          markSaved(progress, "website", siteName, url);
          saveProgress(progress);
          posts.push(post);
          postIndex++;
          console.log(`    ✓ [${postIndex - 1}] ${title.slice(0, 60)}`);
        }
      }

      console.log(`  ✅ ${posts.length}টি article সম্পন্ন`);
      results.push({ platform: "website", source: siteName, posts });
    } catch (err) {
      results.push({ platform: "website", source: siteName, posts: [], error: String(err) });
    } finally { await context.close(); }
  }
  return results;
}
