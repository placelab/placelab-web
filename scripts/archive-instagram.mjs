#!/usr/bin/env node
/**
 * scripts/archive-instagram.mjs
 *
 * Behold 피드의 최신 인스타그램 글을 레포에 누적 보관한다.
 *   - 글 목록: public/content/News/instagram-posts.json
 *   - 사진:    public/content/News/Instagram/<날짜>-<게시시각>.jpg  (Behold 주소가 사라져도 남도록 내려받는다)
 * (Behold 피드는 최근 몇 개만 주므로, 지난 글을 계속 보여주려면 보관이 필요하다.)
 * GitHub Actions(.github/workflows/instagram-archive.yml)가 매일 실행한다.
 *
 * 같은 글은 게시 시각으로 구분한다. 이미 보관된 글은 링크가 비어 있을 때만 채우고,
 * 사진이 아직 외부 주소이면 내려받아 레포 안 파일로 바꾼다.
 *
 * 환경변수 BEHOLD_FEED_ID: 피드 ID 또는 전체 URL. 없으면 아무것도 하지 않는다.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEWS_DIR = path.join(REPO_ROOT, 'public', 'content', 'News');
const IMG_DIR = path.join(NEWS_DIR, 'Instagram');
const FILE = path.join(NEWS_DIR, 'instagram-posts.json');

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

const epochOf = (ts) => Math.floor(new Date(ts).getTime() / 1000);
const byEpoch = new Map(existing.map((p) => [epochOf(p.timestamp), p]));
const isLocal = (u) => typeof u === 'string' && u.startsWith('/content/');

/** 사진을 내려받아 레포 안 주소를 돌려준다. 실패하면 null. */
async function download(remoteUrl, epoch) {
  const day = new Date(epoch * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const name = `${day}-${epoch}.jpg`;
  const dest = path.join(IMG_DIR, name);
  if (!fs.existsSync(dest)) {
    try {
      const r = await fetch(remoteUrl);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (!(r.headers.get('content-type') ?? '').startsWith('image/')) throw new Error('이미지가 아님');
      fs.mkdirSync(IMG_DIR, { recursive: true });
      fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      console.warn(`⚠️  사진 내려받기 실패 (${remoteUrl}): ${e.message}`);
      return null;
    }
  }
  return `/content/News/Instagram/${name}`;
}

let added = 0;
let changed = 0;
for (const p of posts) {
  if (!p?.permalink || !p.timestamp) continue;
  const epoch = epochOf(p.timestamp);
  if (!Number.isFinite(epoch)) continue;
  // 영상 글은 mediaUrl이 영상 파일이므로 사진 크기 변형·썸네일을 먼저 쓴다
  const remote = p.sizes?.large?.mediaUrl ?? p.sizes?.medium?.mediaUrl ?? p.sizes?.small?.mediaUrl ?? p.thumbnailUrl ?? p.mediaUrl;

  let entry = byEpoch.get(epoch);
  if (!entry) {
    entry = { mediaUrl: remote, permalink: p.permalink, caption: p.caption, timestamp: p.timestamp };
    byEpoch.set(epoch, entry);
    added++;
  } else if (!entry.permalink) {
    entry.permalink = p.permalink;
    changed++;
  }
  if (!isLocal(entry.mediaUrl) && remote) {
    const local = await download(remote, epoch);
    if (local) {
      entry.mediaUrl = local;
      changed++;
    }
  }
}

if (added === 0 && changed === 0) {
  console.log(`새 글 없음 (피드 ${posts.length}개, 보관 ${existing.length}개)`);
  process.exit(0);
}

const updated = [...byEpoch.values()].sort((a, b) => epochOf(b.timestamp) - epochOf(a.timestamp));
fs.mkdirSync(NEWS_DIR, { recursive: true });
fs.writeFileSync(FILE, JSON.stringify(updated, null, 2) + '\n');
console.log(`새 글 ${added}개 · 보완 ${changed}건 (총 ${updated.length}개)`);
