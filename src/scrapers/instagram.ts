// src/scrapers/instagram.ts
import { Browser, Page } from "playwright";
import { createContext, saveSession, checkLoggedIn } from "../utils/browser";
import { takeScreenshot, screenshotFilename } from "../utils/screenshot";
import { makeOutputFolder, saveCaptionFile, sanitize, toDateStr, isAlreadySaved, markSaved, saveProgress } from "../utils/helpers";
import type { Post, ScraperResult } from "../types";

async function login(page: Page, email: string, password: string): Promise<boolean> {
  console.log("  🔐 Instagram login করছি...");
  try {
    await page.goto("https://www.instagram.com/accounts/login/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(4000);

    // Cookie popup
    try {
      for (const sel of ['button:has-text("Allow all cookies")', 'button:has-text("Accept All")', 'button:has-text("Allow essential and optional cookies")']) {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 })) { await btn.click(); await page.waitForTimeout(1500); break; }
      }
    } catch { /* ignore */ }

    const usernameField = page.locator('input[name="username"]').first();
    await usernameField.waitFor({ state: "visible", timeout: 10000 });
    await usernameField.click();
    await usernameField.fill("");
    await usernameField.type(email, { delay: 80 });
    await page.waitForTimeout(500);

    const passField = page.locator('input[name="password"]').first();
    await passField.click();
    await passField.fill("");
    await passField.type(password, { delay: 80 });
    await page.waitForTimeout(500);

    // Login button
    let clicked = false;
    for (const sel of ['button[type="submit"]', 'button:has-text("Log in")', 'button:has-text("Log In")']) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 })) { await btn.click(); clicked = true; break; }
      } catch { /* try next */ }
    }
    if (!clicked) await passField.press("Enter");

    await page.waitForTimeout(6000);

    // "Save login info" popup
    try {
      const notNow = page.locator('button:has-text("Not Now"), button:has-text("Not now")').first();
      if (await notNow.isVisible({ timeout: 3000 })) { await notNow.click(); await page.waitForTimeout(1000); }
    } catch { /* ignore */ }

    // Notification popup
    try {
      const notNow2 = page.locator('button:has-text("Not Now")').first();
      if (await notNow2.isVisible({ timeout: 2000 })) { await notNow2.click(); }
    } catch { /* ignore */ }

    const url = page.url();
    if (!url.includes("login") && !url.includes("challenge")) {
      console.log("  ✅ Instagram login সফল!");
      return true;
    }
    if (url.includes("challenge")) {
      console.log("  ⚠️  Instagram 2FA — ৪৫ সেকেন্ড অপেক্ষা করছি...");
      await page.waitForTimeout(45000);
      return !page.url().includes("login");
    }
    return false;
  } catch (err) { console.error("  ❌ Instagram login error:", err); return false; }
}

async function scrapeProfile(page: Page, accountInput: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<Post[]> {
  const username = accountInput.replace(/https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/$/, "").replace(/^@/, "").trim();
  const profileUrl = `https://www.instagram.com/${username}/`;

  await page.goto(profileUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(3000);

  let profileName = username;
  try { const h1 = await page.locator("h1").first().textContent({ timeout: 3000 }); if (h1) profileName = h1.trim(); } catch { /* ignore */ }

  const posts: Post[] = [];
  const seenIds = new Set<string>();
  let lastHeight = 0;
  let noNewCount = 0;
  let postIndex = 1;

  console.log(`  📌 @${username} — সব posts collect করছি...`);

  // Step 1: সব post links collect করো
  const allHrefs = new Set<string>();
  while (true) {
    const links = await page.locator('a[href*="/p/"]').all();
    for (const link of links) {
      const href = await link.getAttribute("href") ?? "";
      if (href.includes("/p/")) allHrefs.add(href);
    }
    if (maxPosts > 0 && allHrefs.size >= maxPosts) break;
    await page.evaluate(() => window.scrollBy(0, 2000));
    await page.waitForTimeout(2000);
    const h = await page.evaluate(() => document.body.scrollHeight);
    if (h === lastHeight) { noNewCount++; if (noNewCount >= 4) break; } else { noNewCount = 0; lastHeight = h; }
  }

  console.log(`  📋 ${allHrefs.size}টি post URL পাওয়া গেছে — processing...`);

  // Step 2: প্রতিটা post open করো
  for (const href of allHrefs) {
    if (maxPosts > 0 && posts.length >= maxPosts) break;
    const postId = href.replace(/^\/p\//, "").replace(/\/$/, "");
    if (seenIds.has(postId) || isAlreadySaved(progress, "instagram", username, postId)) continue;
    seenIds.add(postId);

    const postUrl = `https://www.instagram.com${href}`;
    try {
      await page.goto(postUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
      await page.waitForTimeout(2500);

      // Caption
      let caption = "";
      for (const sel of ['div[data-testid="post-comment-root"] span', 'article h1', 'li:first-child span', 'div._a9zs span']) {
        try {
          const el = page.locator(sel).first();
          const txt = (await el.textContent({ timeout: 1000 })) ?? "";
          if (txt.trim().length > caption.length) caption = txt.trim();
        } catch { /* ignore */ }
      }

      // Date
      let postDate = toDateStr(new Date().toISOString());
      try { const dt = await page.locator("time").first().getAttribute("datetime"); if (dt) postDate = toDateStr(dt); } catch { /* ignore */ }

      const folder = makeOutputFolder(outputDir, postDate, "instagram", sanitize(profileName));
      const post: Post = { id: postId, platform: "instagram", source: profileName, caption: caption || "(No caption)", url: postUrl, postDate, createdTime: new Date().toISOString() };
      saveCaptionFile(folder, post, postIndex);
      await takeScreenshot(page, screenshotFilename(folder, postIndex));
      markSaved(progress, "instagram", username, postId);
      saveProgress(progress);
      posts.push(post);
      postIndex++;
      console.log(`    ✓ [${postIndex - 1}] ${caption.slice(0, 50) || postId}`);
    } catch { console.log(`    ⚠️  Skip: ${postId}`); }
  }
  return posts;
}

export async function scrapeInstagram(browser: Browser, accounts: string[], email: string, password: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<ScraperResult[]> {
  if (!email || !password || accounts.length === 0) return accounts.map(a => ({ platform: "instagram" as const, source: a, posts: [], error: ".env-এ INSTAGRAM_EMAIL/PASSWORD নেই" }));

  const context = await createContext(browser, "instagram");
  const page = await context.newPage();
  const results: ScraperResult[] = [];

  try {
    let loggedIn = await checkLoggedIn(page, "https://www.instagram.com", "login");
    if (!loggedIn) { loggedIn = await login(page, email, password); if (loggedIn) await saveSession(context, "instagram"); }
    if (!loggedIn) return accounts.map(a => ({ platform: "instagram" as const, source: a, posts: [], error: "Login failed" }));

    for (const account of accounts) {
      console.log(`\n  🟣 Instagram: ${account}`);
      try {
        const posts = await scrapeProfile(page, account, outputDir, maxPosts, progress);
        console.log(`  ✅ ${posts.length}টি post সম্পন্ন`);
        results.push({ platform: "instagram", source: account, posts });
      } catch (err) { results.push({ platform: "instagram", source: account, posts: [], error: String(err) }); }
    }
  } finally { await context.close(); }
  return results;
}
