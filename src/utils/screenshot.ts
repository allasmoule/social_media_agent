// src/utils/screenshot.ts
import { Page } from "playwright";
import * as path from "path";

export async function takeScreenshot(page: Page, outputPath: string): Promise<boolean> {
  try {
    // Cookie banners dismiss
    for (const sel of ['[data-cookiebanner="accept_button"]', "#onetrust-accept-btn-handler", 'button:has-text("Accept all")', 'button:has-text("Reject all")', ".fc-cta-consent"]) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 500 })) { await btn.click(); await page.waitForTimeout(500); break; }
      } catch { /* ignore */ }
    }
    await page.screenshot({ path: outputPath, fullPage: false });
    return true;
  } catch (err) {
    console.error("  ❌ Screenshot error:", err);
    return false;
  }
}

export function screenshotFilename(folder: string, index: number): string {
  return path.join(folder, `post_${String(index).padStart(3, "0")}_screenshot.png`);
}
