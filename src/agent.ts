// src/agent.ts
import * as path from "path";
import * as fs from "fs";
import * as cron from "node-cron";
import minimist from "minimist";
import { chromium } from "playwright";

import { config } from "./config";
import { getLogger, printBanner, loadProgress, saveSummaryJson, todayStr } from "./utils/helpers";
import { scrapeFacebook } from "./scrapers/facebook";
import { scrapeInstagram } from "./scrapers/instagram";
import { scrapeTwitter } from "./scrapers/twitter";
import { scrapeYouTube } from "./scrapers/youtube";
import { scrapeWebsites } from "./scrapers/website";
import type { Post } from "./types";

const LOG_FILE = path.join(config.outputDir, "..", "logs", "agent.log");
const logger = getLogger(LOG_FILE);

async function runAgent(): Promise<void> {
  const startAt = Date.now();
  logger.info("═".repeat(62));
  logger.info(`🚀 Agent শুরু — ${new Date().toLocaleString()}`);
  logger.info("═".repeat(62));

  fs.mkdirSync(config.outputDir, { recursive: true });
  const progress = loadProgress();

  const browser = await chromium.launch({
    headless: config.headless,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
  });

  const allPosts: Post[] = [];

  try {
    // ── FACEBOOK ──────────────────────────────────────────────
    if (config.facebookPages.length > 0) {
      logger.info("\n🔵 FACEBOOK");
      const results = await scrapeFacebook(
        browser, config.facebookPages,
        config.facebookEmail, config.facebookPassword,
        config.outputDir, config.maxPostsPerPage, config.headless
      );
      for (const r of results) {
        if (r.error) logger.error(`  ✗ [${r.source}] ${r.error}`);
        else { logger.info(`  ✓ [${r.source}] ${r.posts.length}টি post`); allPosts.push(...r.posts); }
      }
    }

    // ── INSTAGRAM ─────────────────────────────────────────────
    if (config.instagramAccounts.length > 0) {
      logger.info("\n🟣 INSTAGRAM");
      const results = await scrapeInstagram(
        browser, config.instagramAccounts,
        config.instagramEmail, config.instagramPassword,
        config.outputDir, config.maxPostsPerPage, progress
      );
      for (const r of results) {
        if (r.error) logger.error(`  ✗ [${r.source}] ${r.error}`);
        else { logger.info(`  ✓ [${r.source}] ${r.posts.length}টি post`); allPosts.push(...r.posts); }
      }
    }

    // ── TWITTER ───────────────────────────────────────────────
    if (config.twitterAccounts.length > 0) {
      logger.info("\n🐦 TWITTER");
      const results = await scrapeTwitter(
        browser, config.twitterAccounts,
        config.twitterEmail, config.twitterPassword, config.twitterUsername,
        config.outputDir, config.maxPostsPerPage, progress
      );
      for (const r of results) {
        if (r.error) logger.error(`  ✗ [${r.source}] ${r.error}`);
        else { logger.info(`  ✓ [${r.source}] ${r.posts.length}টি tweet`); allPosts.push(...r.posts); }
      }
    }

    // ── YOUTUBE ───────────────────────────────────────────────
    if (config.youtubeChannels.length > 0) {
      logger.info("\n🔴 YOUTUBE");
      const results = await scrapeYouTube(
        browser, config.youtubeChannels, config.youtubeApiKey,
        config.outputDir, config.maxPostsPerPage, progress
      );
      for (const r of results) {
        if (r.error) logger.error(`  ✗ [${r.source}] ${r.error}`);
        else { logger.info(`  ✓ [${r.source}] ${r.posts.length}টি video`); allPosts.push(...r.posts); }
      }
    }

    // ── WEBSITES ──────────────────────────────────────────────
    if (config.websites.length > 0) {
      logger.info("\n🌐 WEBSITES");
      const results = await scrapeWebsites(
        browser, config.websites,
        config.outputDir, config.maxPostsPerPage, progress
      );
      for (const r of results) {
        if (r.error) logger.error(`  ✗ [${r.source}] ${r.error}`);
        else { logger.info(`  ✓ [${r.source}] ${r.posts.length}টি article`); allPosts.push(...r.posts); }
      }
    }

  } finally {
    await browser.close();
  }

  // Summary JSON
  const todayFolder = path.join(config.outputDir, todayStr());
  fs.mkdirSync(todayFolder, { recursive: true });
  if (allPosts.length > 0) saveSummaryJson(todayFolder, allPosts);

  const elapsed = ((Date.now() - startAt) / 1000).toFixed(1);
  logger.info("\n" + "═".repeat(62));
  logger.info(`✅ সম্পন্ন! মোট ${allPosts.length}টি post`);
  logger.info(`⏱️  সময়: ${elapsed}s`);
  logger.info(`📁 Output: ${config.outputDir}`);
  logger.info("═".repeat(62) + "\n");
}

async function main(): Promise<void> {
  const args = minimist(process.argv.slice(2));
  printBanner();

  if (args["run-now"] || !args.schedule) {
    await runAgent();
  }

  if (args.schedule) {
    logger.info(`⏰ Scheduler: "${config.cronSchedule}" — Ctrl+C দিয়ে বন্ধ করো\n`);
    cron.schedule(config.cronSchedule, () => {
      runAgent().catch(err => logger.error("Agent error:", err));
    });
    process.stdin.resume();
  }
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
