// src/scrapers/facebook.ts
import { Browser, Page } from "playwright";
import { createContext, saveSession, checkLoggedIn } from "../utils/browser";
import { takeScreenshot, screenshotFilename } from "../utils/screenshot";
import { makeOutputFolder, saveCaptionFile, sanitize, toDateStr, isAlreadySaved, markSaved, saveProgress, loadProgress } from "../utils/helpers";
import type { Post, ScraperResult } from "../types";

async function login(page: Page, email: string, password: string): Promise<boolean> {
  console.log("  🔐 Facebook login করছি...");
  try {
    await page.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(3000);

    // Cookie popup dismiss
    try {
      for (const sel of ['[data-cookiebanner="accept_button"]', 'button:has-text("Allow all cookies")', 'button:has-text("Accept all")']) {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 })) { await btn.click(); await page.waitForTimeout(1000); break; }
      }
    } catch { /* ignore */ }

    // Email field
    const emailField = page.locator('#email').first();
    await emailField.waitFor({ state: "visible", timeout: 10000 });
    await emailField.click();
    await page.waitForTimeout(300);
    await emailField.fill("");
    await emailField.type(email, { delay: 80 });
    await page.waitForTimeout(500);

    // Password field
    const passField = page.locator('#pass').first();
    await passField.click();
    await page.waitForTimeout(300);
    await passField.fill("");
    await passField.type(password, { delay: 80 });
    await page.waitForTimeout(500);

    // Login button — multiple selectors try করো
    let clicked = false;
    const loginSelectors = [
      'button[name="login"]',
      'button[type="submit"]',
      '[data-testid="royal_login_button"]',
      'input[type="submit"][value="Log In"]',
      'button:has-text("Log in")',
      'button:has-text("Log In")',
    ];
    for (const sel of loginSelectors) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 })) {
          await btn.click();
          clicked = true;
          console.log(`    ✓ Login button clicked: ${sel}`);
          break;
        }
      } catch { /* try next */ }
    }

    // Fallback: Enter key দিয়ে submit করো
    if (!clicked) {
      console.log("    ⚠️  Button পাওয়া যায়নি — Enter key দিয়ে try করছি");
      await passField.press("Enter");
    }

    await page.waitForTimeout(6000);

    const url = page.url();
    if (url.includes("facebook.com") && !url.includes("login")) {
      console.log("  ✅ Facebook login সফল! URL:", url);
      return true;
    }
    if (url.includes("checkpoint") || url.includes("two_step") || url.includes("challenge")) {
      console.log("  ⚠️  2FA/Checkpoint — ৪৫ সেকেন্ড অপেক্ষা করছি... (manually complete করো)");
      await page.waitForTimeout(45000);
      return !page.url().includes("login");
    }
    console.log("  ❌ Facebook login failed. URL:", url);
    return false;
  } catch (err) {
    console.error("  ❌ Login error:", err);
    return false;
  }
}

interface PostInfo {
  id: string;
  url: string;
  postDate: string;
}

async function collectPostUrls(
  page: Page,
  pageUrl: string,
  username: string,
  maxPosts: number,
  progress: Record<string, string[]>
): Promise<PostInfo[]> {
  await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(4000);

  const collected: PostInfo[] = [];
  const seenIds = new Set<string>();
  let lastHeight = 0;
  let noNewCount = 0;

  console.log(`  🔍 Post URLs scan করছি...`);

  while (true) {
    // সব article-এ post links খোঁজো
    const allLinks = await page.locator('a[href*="/posts/"], a[href*="story_fbid="], a[href*="permalink/"]').all();

    for (const link of allLinks) {
      if (maxPosts > 0 && collected.length >= maxPosts) break;
      try {
        const href = await link.getAttribute("href") ?? "";
        if (!href || (!href.includes("/posts/") && !href.includes("story_fbid=") && !href.includes("permalink/"))) continue;

        const fullUrl = href.startsWith("http") ? href : `https://www.facebook.com${href}`;
        const match = href.match(/(?:posts\/|story_fbid=|permalink\/)(\d+)/);
        if (!match) continue;

        const postId = `${username}_${match[1]}`;
        if (seenIds.has(postId) || isAlreadySaved(progress, "facebook", username, postId)) continue;
        seenIds.add(postId);

        // Date বের করার চেষ্টা
        let postDate = toDateStr(new Date().toISOString());
        try {
          const parentArticle = await link.locator("xpath=ancestor::div[@role='article']").first();
          const timeEl = parentArticle.locator("abbr[data-utime], time").first();
          const utime = await timeEl.getAttribute("data-utime");
          const dt = await timeEl.getAttribute("datetime");
          if (utime) postDate = toDateStr(new Date(parseInt(utime) * 1000).toISOString());
          else if (dt) postDate = toDateStr(dt);
        } catch { /* use today */ }

        collected.push({ id: postId, url: fullUrl, postDate });
        console.log(`    📌 [${collected.length}] Post found: ${postId}`);
      } catch { /* skip */ }
    }

    if (maxPosts > 0 && collected.length >= maxPosts) break;

    await page.evaluate(() => window.scrollBy(0, 2000));
    await page.waitForTimeout(3000);

    const currentHeight = await page.evaluate(() => document.body.scrollHeight);
    if (currentHeight === lastHeight) {
      noNewCount++;
      if (noNewCount >= 4) { console.log(`  ✅ Scan সম্পন্ন — ${collected.length}টি post`); break; }
    } else {
      noNewCount = 0;
      lastHeight = currentHeight;
    }
  }

  return collected;
}

async function getFullCaption(page: Page, postUrl: string): Promise<string> {
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(3000);

    // "See more" click
    for (const sel of [
      'div[role="button"]:has-text("See more")',
      'div[role="button"]:has-text("আরও দেখুন")',
      '[data-ad-comet-preview="message"] [role="button"]',
      'span:has-text("See more")',
    ]) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1000 })) { await btn.click(); await page.waitForTimeout(800); break; }
      } catch { /* ignore */ }
    }

    // Caption নাও — সবচেয়ে লম্বাটা best caption
    let best = "";
    for (const sel of [
      '[data-ad-comet-preview="message"]',
      '[data-ad-preview="message"]',
      'div[dir="auto"]',
    ]) {
      try {
        const els = await page.locator(sel).all();
        for (const el of els) {
          const txt = ((await el.textContent({ timeout: 1000 })) ?? "").trim();
          if (txt.length > best.length) best = txt;
        }
      } catch { /* ignore */ }
    }
    return best;
  } catch { return ""; }
}

export async function scrapeFacebook(
  browser: Browser, pages: string[], email: string, password: string,
  outputDir: string, maxPosts: number, headless: boolean
): Promise<ScraperResult[]> {
  if (!email || !password || pages.length === 0) {
    return pages.map(p => ({ platform: "facebook" as const, source: p, posts: [], error: ".env-এ FACEBOOK_EMAIL/PASSWORD নেই" }));
  }

  const context = await createContext(browser, "facebook");
  const page = await context.newPage();
  const results: ScraperResult[] = [];
  const progress = loadProgress();

  try {
    let loggedIn = await checkLoggedIn(page, "https://www.facebook.com", "login");
    if (!loggedIn) {
      loggedIn = await login(page, email, password);
      if (loggedIn) await saveSession(context, "facebook");
    }
    if (!loggedIn) return pages.map(p => ({ platform: "facebook" as const, source: p, posts: [], error: "Login failed" }));

    for (const pageInput of pages) {
      const cleanUsername = pageInput.replace(/https?:\/\/(www\.)?facebook\.com\//i, "").replace(/\/$/, "").trim();
      const pageUrl = `https://www.facebook.com/${cleanUsername}`;
      console.log(`\n  🔵 Facebook: ${cleanUsername}`);

      try {
        await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForTimeout(2000);
        let pageName = cleanUsername;
        try { const h1 = await page.locator("h1").first().textContent({ timeout: 3000 }); if (h1) pageName = h1.trim(); } catch { /* ignore */ }

        const infos = await collectPostUrls(page, pageUrl, cleanUsername, maxPosts, progress);
        console.log(`  📋 ${infos.length}টি নতুন post — caption + screenshot নেওয়া শুরু...`);

        const posts: Post[] = [];
        for (let i = 0; i < infos.length; i++) {
          const info = infos[i];
          console.log(`  [${i + 1}/${infos.length}] Processing...`);
          try {
            const caption = await getFullCaption(page, info.url);
            const folder = makeOutputFolder(outputDir, info.postDate, "facebook", sanitize(pageName));
            const post: Post = { id: info.id, platform: "facebook", source: pageName, caption: caption || "(Caption নেই)", url: info.url, postDate: info.postDate, createdTime: new Date().toISOString() };
            saveCaptionFile(folder, post, i + 1);
            await takeScreenshot(page, screenshotFilename(folder, i + 1));
            markSaved(progress, "facebook", cleanUsername, info.id);
            saveProgress(progress);
            posts.push(post);
            console.log(`    ✓ Done: ${caption.slice(0, 50) || info.id}`);
          } catch (err) { console.log(`    ⚠️  Skip: ${err}`); }
        }
        console.log(`  ✅ Facebook [${pageName}]: ${posts.length}টি সম্পন্ন`);
        results.push({ platform: "facebook", source: pageName, posts });
      } catch (err) {
        results.push({ platform: "facebook", source: pageInput, posts: [], error: String(err) });
      }
    }
  } finally { await context.close(); }
  return results;
}
