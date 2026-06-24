// src/utils/browser.ts
// একটাই browser session — সব scraper share করবে

import { chromium, Browser, BrowserContext, Page } from "playwright";
import * as fs from "fs";
import * as path from "path";

const SESSION_DIR = path.join(process.cwd(), ".sessions");

export async function createBrowser(headless: boolean): Promise<Browser> {
  return chromium.launch({
    headless,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled",
      "--disable-infobars",
    ],
  });
}

export async function createContext(
  browser: Browser,
  sessionName: string
): Promise<BrowserContext> {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const sessionFile = path.join(SESSION_DIR, `${sessionName}.json`);

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
      "AppleWebKit/537.36 (KHTML, like Gecko) " +
      "Chrome/120.0.0.0 Safari/537.36",
    locale: "en-US",
  });

  // Saved session load করার চেষ্টা
  if (fs.existsSync(sessionFile)) {
    try {
      const cookies = JSON.parse(fs.readFileSync(sessionFile, "utf8"));
      await context.addCookies(cookies);
      console.log(`  💾 Session loaded: ${sessionName}`);
    } catch { /* ignore */ }
  }

  return context;
}

export async function saveSession(context: BrowserContext, sessionName: string): Promise<void> {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const sessionFile = path.join(SESSION_DIR, `${sessionName}.json`);
  const cookies = await context.cookies();
  fs.writeFileSync(sessionFile, JSON.stringify(cookies, null, 2));
}

export async function checkLoggedIn(page: Page, checkUrl: string, notLoggedInIndicator: string): Promise<boolean> {
  try {
    await page.goto(checkUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.waitForTimeout(2000);
    return !page.url().includes(notLoggedInIndicator);
  } catch {
    return false;
  }
}
