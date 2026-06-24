// src/utils/helpers.ts
import * as fs from "fs";
import * as path from "path";
import { createLogger, format, transports } from "winston";
import type { Post } from "../types";

// ── Logger ────────────────────────────────────────────────────────────────────
let _logger: ReturnType<typeof createLogger> | null = null;

export function getLogger(logFile: string) {
  if (_logger) return _logger;
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  _logger = createLogger({
    level: "info",
    format: format.combine(
      format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
      format.printf(({ timestamp, level, message }) => `${timestamp} [${level.toUpperCase()}] ${message}`)
    ),
    transports: [
      new transports.File({ filename: logFile }),
      new transports.Console({
        format: format.combine(
          format.colorize(),
          format.printf(({ level, message }) => `${level}: ${message}`)
        ),
      }),
    ],
  });
  return _logger;
}

// ── Sanitize ──────────────────────────────────────────────────────────────────
export function sanitize(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 80);
}

// ── Date ──────────────────────────────────────────────────────────────────────
export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function toDateStr(isoOrAny: string): string {
  try {
    return new Date(isoOrAny).toISOString().slice(0, 10);
  } catch {
    return todayStr();
  }
}

// ── Folder ────────────────────────────────────────────────────────────────────
/**
 * Structure: baseDir / postDate / platform / sourceName /
 */
export function makeOutputFolder(
  baseDir: string,
  postDate: string,
  platform: string,
  sourceName: string
): string {
  const folder = path.join(baseDir, postDate, sanitize(platform), sanitize(sourceName));
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

// ── Progress tracker (resume support) ────────────────────────────────────────
const PROGRESS_FILE = path.join(process.cwd(), ".progress.json");

interface Progress {
  [key: string]: string[]; // platform_source → saved post IDs
}

export function loadProgress(): Progress {
  try {
    if (fs.existsSync(PROGRESS_FILE)) {
      return JSON.parse(fs.readFileSync(PROGRESS_FILE, "utf8"));
    }
  } catch { /* ignore */ }
  return {};
}

export function saveProgress(progress: Progress): void {
  fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2));
}

export function isAlreadySaved(progress: Progress, platform: string, source: string, postId: string): boolean {
  const key = `${platform}_${source}`;
  return (progress[key] ?? []).includes(postId);
}

export function markSaved(progress: Progress, platform: string, source: string, postId: string): void {
  const key = `${platform}_${source}`;
  if (!progress[key]) progress[key] = [];
  if (!progress[key].includes(postId)) progress[key].push(postId);
}

// ── Save caption file ─────────────────────────────────────────────────────────
export function saveCaptionFile(folder: string, post: Post, index: number): string {
  const filename = `post_${String(index).padStart(3, "0")}_caption.txt`;
  const filepath = path.join(folder, filename);
  const content = [
    `PLATFORM  : ${post.platform}`,
    `PAGE      : ${post.source}`,
    `DATE      : ${post.postDate}`,
    `URL       : ${post.url}`,
    `SAVED AT  : ${new Date().toISOString()}`,
    "─".repeat(60),
    "",
    post.caption,
    "",
  ].join("\n");
  fs.writeFileSync(filepath, content, "utf8");
  return filepath;
}

// ── Summary JSON ──────────────────────────────────────────────────────────────
export function saveSummaryJson(folder: string, posts: Post[]): void {
  fs.writeFileSync(
    path.join(folder, "_summary.json"),
    JSON.stringify(posts, null, 2),
    "utf8"
  );
}

// ── Banner ────────────────────────────────────────────────────────────────────
export function printBanner(): void {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║        📱  Social Media Agent v2.0  (Node.js / TS)         ║
║  Facebook · Instagram · Twitter · YouTube · Website          ║
╚══════════════════════════════════════════════════════════════╝
  Started: ${new Date().toLocaleString()}
`);
}
