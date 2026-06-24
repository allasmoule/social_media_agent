// src/scrapers/twitter.ts
import { Browser, Page } from "playwright";
import { createContext, saveSession, checkLoggedIn } from "../utils/browser";
import { takeScreenshot, screenshotFilename } from "../utils/screenshot";
import { makeOutputFolder, saveCaptionFile, sanitize, toDateStr, isAlreadySaved, markSaved, saveProgress } from "../utils/helpers";
import type { Post, ScraperResult } from "../types";

async function login(page: Page, email: string, password: string, username: string): Promise<boolean> {
  console.log("  🔐 Twitter login করছি...");
  try {
    await page.goto("https://x.com/i/flow/login", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(4000);

    // Email/username
    const emailField = page.locator('input[autocomplete="username"], input[name="text"]').first();
    await emailField.waitFor({ state: "visible", timeout: 10000 });
    await emailField.click();
    await emailField.type(email, { delay: 80 });
    await page.waitForTimeout(500);

    // Next button
    for (const sel of ['button:has-text("Next")', 'div[role="button"]:has-text("Next")', 'button[data-testid="LoginForm_Login_Button"]']) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 })) { await btn.click(); break; }
      } catch { /* try next */ }
    }
    await page.waitForTimeout(3000);

    // Unusual activity — username চাইতে পারে
    try {
      const unusualField = page.locator('input[data-testid="ocfEnterTextTextInput"]').first();
      if (await unusualField.isVisible({ timeout: 2000 })) {
        await unusualField.fill(username);
        await page.locator('button[data-testid="ocfEnterTextNextButton"]').first().click();
        await page.waitForTimeout(2000);
      }
    } catch { /* ignore */ }

    // Password
    const passField = page.locator('input[name="password"], input[type="password"]').first();
    await passField.waitFor({ state: "visible", timeout: 10000 });
    await passField.click();
    await passField.type(password, { delay: 80 });
    await page.waitForTimeout(500);

    // Login button
    let clicked = false;
    for (const sel of ['button[data-testid="LoginForm_Login_Button"]', 'button:has-text("Log in")', 'button[type="submit"]']) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 })) { await btn.click(); clicked = true; break; }
      } catch { /* try next */ }
    }
    if (!clicked) await passField.press("Enter");

    await page.waitForTimeout(6000);

    const url = page.url();
    if (url.includes("x.com") && !url.includes("login") && !url.includes("flow")) {
      console.log("  ✅ Twitter login সফল!");
      return true;
    }
    if (url.includes("challenge")) {
      console.log("  ⚠️  Twitter 2FA — ৪৫ সেকেন্ড অপেক্ষা করছি...");
      await page.waitForTimeout(45000);
      return !page.url().includes("login");
    }
    return false;
  } catch (err) { console.error("  ❌ Twitter login error:", err); return false; }
}

async function scrapeProfile(page: Page, accountInput: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<Post[]> {
  const username = accountInput.replace(/https?:\/\/(www\.)?(twitter|x)\.com\//i, "").replace(/\/$/, "").replace(/^@/, "").trim();
  const profileUrl = `https://x.com/${username}`;

  await page.goto(profileUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(3000);

  let displayName = username;
  try { displayName = (await page.locator('[data-testid="UserName"] span').first().textContent({ timeout: 3000 })) ?? username; } catch { /* ignore */ }

  const posts: Post[] = [];
  const seenIds = new Set<string>();
  let lastHeight = 0;
  let noNewCount = 0;
  let postIndex = 1;

  // Step 1: সব tweet URLs collect করো
  const tweetUrls = new Set<string>();
  while (true) {
    const links = await page.locator('a[href*="/status/"]').all();
    for (const link of links) {
      const href = await link.getAttribute("href") ?? "";
      if (href.includes("/status/")) tweetUrls.add(href);
    }
    if (maxPosts > 0 && tweetUrls.size >= maxPosts) break;
    await page.evaluate(() => window.scrollBy(0, 2000));
    await page.waitForTimeout(2000);
    const h = await page.evaluate(() => document.body.scrollHeight);
    if (h === lastHeight) { noNewCount++; if (noNewCount >= 4) break; } else { noNewCount = 0; lastHeight = h; }
  }

  console.log(`  📋 ${tweetUrls.size}টি tweet URL পাওয়া গেছে`);

  // Step 2: প্রতিটা tweet process করো
  for (const href of tweetUrls) {
    if (maxPosts > 0 && posts.length >= maxPosts) break;
    const match = href.match(/\/status\/(\d+)/);
    const tweetId = match?.[1] ?? "";
    if (!tweetId || seenIds.has(tweetId) || isAlreadySaved(progress, "twitter", username, tweetId)) continue;
    seenIds.add(tweetId);

    const tweetUrl = `https://x.com${href}`;
    try {
      await page.goto(tweetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
      await page.waitForTimeout(2500);

      let caption = "";
      try { caption = (await page.locator('[data-testid="tweetText"]').first().textContent({ timeout: 2000 })) ?? ""; } catch { /* ignore */ }

      let postDate = toDateStr(new Date().toISOString());
      try { const dt = await page.locator("time").first().getAttribute("datetime"); if (dt) postDate = toDateStr(dt); } catch { /* ignore */ }

      const folder = makeOutputFolder(outputDir, postDate, "twitter", sanitize(displayName));
      const post: Post = { id: tweetId, platform: "twitter", source: displayName, caption: caption.trim() || "(No text)", url: tweetUrl, postDate, createdTime: new Date().toISOString() };
      saveCaptionFile(folder, post, postIndex);
      await takeScreenshot(page, screenshotFilename(folder, postIndex));
      markSaved(progress, "twitter", username, tweetId);
      saveProgress(progress);
      posts.push(post);
      postIndex++;
      console.log(`    ✓ [${postIndex - 1}] ${caption.slice(0, 50) || tweetId}`);
    } catch { console.log(`    ⚠️  Skip: ${tweetId}`); }
  }
  return posts;
}

export async function scrapeTwitter(browser: Browser, accounts: string[], email: string, password: string, twitterUsername: string, outputDir: string, maxPosts: number, progress: Record<string, string[]>): Promise<ScraperResult[]> {
  if (!email || !password || accounts.length === 0) return accounts.map(a => ({ platform: "twitter" as const, source: a, posts: [], error: ".env-এ TWITTER_EMAIL/PASSWORD নেই" }));

  const context = await createContext(browser, "twitter");
  const page = await context.newPage();
  const results: ScraperResult[] = [];

  try {
    let loggedIn = await checkLoggedIn(page, "https://x.com/home", "login");
    if (!loggedIn) { loggedIn = await login(page, email, password, twitterUsername); if (loggedIn) await saveSession(context, "twitter"); }
    if (!loggedIn) return accounts.map(a => ({ platform: "twitter" as const, source: a, posts: [], error: "Login failed" }));

    for (const account of accounts) {
      console.log(`\n  🐦 Twitter: @${account}`);
      try {
        const posts = await scrapeProfile(page, account, outputDir, maxPosts, progress);
        console.log(`  ✅ ${posts.length}টি tweet সম্পন্ন`);
        results.push({ platform: "twitter", source: account, posts });
      } catch (err) { results.push({ platform: "twitter", source: account, posts: [], error: String(err) }); }
    }
  } finally { await context.close(); }
  return results;
}
