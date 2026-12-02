#!/usr/bin/env node
/**
 * scripts/archive-instagram.mjs
 *
 * Behold 피드의 최신 인스타그램 글을 public/content/News/instagram-posts.json 에 누적 보관한다.
 * (Behold 피드는 최근 몇 개만 주므로, 지난 글을 계속 보여주려면 보관이 필요하다.)
 * GitHub Actions(.github/workflows/instagram-archive.yml)가 매주 실행한다.
 *
 * 환경변수 BEHOLD_FEED_ID: 피드 ID 또는 전체 URL. 없으면 아무것도 하지 않는다.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(REPO_ROOT, 'public', 'content', 'News', 'instagram-posts.json');

const feed = (process.env.BEHOLD_FEED_ID ?? '').trim();
if (!feed) {
  console.log('BEHOLD_FEED_ID 없음 — 건너뜀');
  process.exit(0);
}
const url = feed.startsWith('http') ? feed : `https://feeds.behold.so/${feed}`;

const res = await fetch(url);
if (!res.ok) {
  console.error(`Behold 피드 요청 실패: HTTP ${res.status}`);
  process.exit(1);
}
const body = await res.json();
const posts = Array.isArray(body) ? body : Array.isArray(body?.posts) ? body.posts : [];

let existing = [];
try {
  const parsed = JSON.parse(fs.readFileSync(FILE, 'utf-8'));
  if (Array.isArray(parsed)) existing = parsed;
} catch {
  /* 파일이 없으면 새로 만든다 */
}

const known = new Set(existing.map((p) => p.permalink));
const fresh = posts
  .filter((p) => p?.permalink && !known.has(p.permalink))
  .map((p) => ({
    mediaUrl: p.sizes?.medium?.mediaUrl ?? p.sizes?.small?.mediaUrl ?? p.thumbnailUrl ?? p.mediaUrl,
    permalink: p.permalink,
    caption: p.caption,
    timestamp: p.timestamp,
  }));

if (fresh.length === 0) {
  console.log(`새 글 없음 (피드 ${posts.length}개, 보관 ${existing.length}개)`);
  process.exit(0);
}

const updated = [...fresh, ...existing].sort(
  (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
);
fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.writeFileSync(FILE, JSON.stringify(updated, null, 2) + '\n');
console.log(`새 글 ${fresh.length}개 보관 (총 ${updated.length}개)`);
