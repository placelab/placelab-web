#!/usr/bin/env node
/**
 * scripts/import-instagram-export.mjs
 *
 * 인스타그램 "내 정보 다운로드"(JSON 형식) 폴더의 글·릴스를 소식 보관분으로 가져온다.
 *   node scripts/import-instagram-export.mjs <내보내기 폴더> [--dry-run]
 *
 * - 글마다 대표 이미지 1장을 public/content/News/Instagram/ 에 저장한다 (긴 변 1200px).
 *   첫 미디어가 영상이면 글 안의 첫 사진을, 사진이 없으면 영상의 한 장면(ffmpeg 필요)을 쓴다.
 * - public/content/News/instagram-posts.json 과 게시 시각으로 맞춰 합친다.
 *   이미 있는 글은 링크(permalink)를 유지하고 이미지 주소만 레포 안 파일로 바꾼다.
 * - 내보내기 파일에는 글 주소가 없어서, 기존 목록에 없던 글은 링크 없이 들어간다.
 * - 여러 번 실행해도 결과가 같다.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEWS_DIR = path.join(REPO_ROOT, 'public', 'content', 'News');
const IMG_DIR = path.join(NEWS_DIR, 'Instagram');
const LIST_FILE = path.join(NEWS_DIR, 'instagram-posts.json');
const MAX_PX = 1200;

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const exportDir = args.find((a) => !a.startsWith('--'));
if (!exportDir) {
  console.error('사용법: node scripts/import-instagram-export.mjs <내보내기 폴더> [--dry-run]');
  process.exit(1);
}
const mediaJsonDir = path.join(exportDir, 'your_instagram_activity', 'media');
if (!fs.existsSync(mediaJsonDir)) {
  console.error(`내보내기 폴더가 아닙니다 (your_instagram_activity/media 없음): ${exportDir}`);
  process.exit(1);
}

/** 내보내기 JSON은 UTF-8 바이트를 latin1 문자로 적어 둔다 — 한글 복원 */
const fixText = (s) => (typeof s === 'string' ? Buffer.from(s, 'latin1').toString('utf8') : '');
const readJson = (name) => {
  const f = path.join(mediaJsonDir, name);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : null;
};
const isVideo = (uri) => /\.(mp4|mov)$/i.test(uri);
const epochOf = (ts) => Math.floor(new Date(ts).getTime() / 1000);

// ─── 내보내기에서 글 목록 읽기 ─────────────────────────────
const entries = [];
for (const name of fs.readdirSync(mediaJsonDir).filter((n) => /^posts_\d+\.json$/.test(n)).sort()) {
  const list = readJson(name);
  if (Array.isArray(list)) entries.push(...list);
}
entries.push(...(readJson('reels.json')?.ig_reels_media ?? []));

const posts = entries
  .map((e) => {
    const media = (e.media ?? []).filter((m) => m?.uri);
    if (media.length === 0) return null;
    return {
      epoch: e.creation_timestamp ?? media[0].creation_timestamp,
      caption: fixText(e.title || media[0].title).trim(),
      media: media.map((m) => m.uri),
    };
  })
  .filter((p) => p && p.epoch);

// ─── 대표 이미지 만들기 ───────────────────────────────────
async function writeCover(post, destAbs) {
  const photo = post.media.find((u) => !isVideo(u));
  let input;
  let tmp;
  if (photo) {
    input = path.join(exportDir, photo);
  } else {
    tmp = path.join(os.tmpdir(), `ig-frame-${post.epoch}.jpg`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', path.join(exportDir, post.media[0]), '-frames:v', '1', tmp]);
    input = tmp;
  }
  await sharp(input)
    .rotate()
    .resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(destAbs);
  if (tmp) fs.rmSync(tmp, { force: true });
}

// ─── 기존 목록과 합치기 ───────────────────────────────────
let existing = [];
try {
  const parsed = JSON.parse(fs.readFileSync(LIST_FILE, 'utf-8'));
  if (Array.isArray(parsed)) existing = parsed;
} catch {
  /* 없으면 새로 만든다 */
}
const byEpoch = new Map(existing.map((p) => [epochOf(p.timestamp), p]));

let added = 0;
let updated = 0;
if (!DRY) fs.mkdirSync(IMG_DIR, { recursive: true });

for (const post of posts) {
  const iso = new Date(post.epoch * 1000).toISOString();
  const fileName = `${iso.slice(0, 10).replace(/-/g, '')}-${post.epoch}.jpg`;
  const destAbs = path.join(IMG_DIR, fileName);
  if (!DRY && !fs.existsSync(destAbs)) {
    try {
      await writeCover(post, destAbs);
    } catch (e) {
      console.warn(`⚠️  이미지 생성 실패 (${iso.slice(0, 10)}): ${e.message}`);
      continue;
    }
  }
  const mediaUrl = `/content/News/Instagram/${fileName}`;
  const prev = byEpoch.get(post.epoch);
  if (prev) {
    if (prev.mediaUrl !== mediaUrl) updated++;
    prev.mediaUrl = mediaUrl;
    if (!prev.caption) prev.caption = post.caption;
  } else {
    byEpoch.set(post.epoch, { mediaUrl, caption: post.caption, timestamp: iso });
    added++;
  }
}

const result = [...byEpoch.values()].sort((a, b) => epochOf(b.timestamp) - epochOf(a.timestamp));
if (!DRY) fs.writeFileSync(LIST_FILE, JSON.stringify(result, null, 2) + '\n');
console.log(
  `${DRY ? '[dry-run] ' : ''}내보내기 ${posts.length}개 → 새로 추가 ${added} · 이미지 교체 ${updated} · 총 ${result.length}개` +
    ` (링크 있는 글 ${result.filter((p) => p.permalink).length}개)`
);
