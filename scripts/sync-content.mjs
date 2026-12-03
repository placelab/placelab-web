#!/usr/bin/env node
/**
 * scripts/sync-content.mjs
 *
 * 콘텐츠 원본 폴더(Synology 등)를 레포의 public/content/ 로 동기화한다.
 * 원본 폴더 구조:  Hero/  Members/  News/  Projects/
 *
 * 사용법:
 *   node scripts/sync-content.mjs <원본폴더> [--push] [--dry-run] [--max 2000] [--quality 82]
 *
 *   --push     변경이 있으면 git commit + push (Vercel이 자동 배포)
 *   --dry-run  실제로 쓰지 않고 무엇이 바뀌는지만 출력
 *   --max      이미지 긴 변 최대 픽셀 (기본 2000). 원본이 더 작으면 그대로 둔다
 *   --quality  JPEG/WebP 품질 (기본 82)
 *
 * 동작:
 *   - 이미지(jpg/jpeg/png/webp/gif/avif)는 웹용 크기로 줄여서 복사 (원본은 건드리지 않음)
 *   - .json / .docx 는 그대로 복사
 *   - 그 밖의 파일(pdf, py, 템플릿 등)은 무시
 *   - 원본에서 지워진 파일은 public/content 에서도 지운다
 *   - News/instagram-posts.json 과 News/Instagram/ 은 레포가 관리한다 (없을 때만 처음 한 번 복사, 이후 덮어쓰거나 지우지 않음)
 *   - 파일 이름은 NFC로 정규화 (macOS의 한글 자모 분리 이름 방지)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST_ROOT = path.join(REPO_ROOT, 'public', 'content');
const MANIFEST = path.join(DEST_ROOT, '.sync-manifest.json');

const TOP_FOLDERS = ['Hero', 'Members', 'News', 'Projects'];
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const COPY_EXT = new Set(['.json', '.docx']);
/** 레포가 직접 관리하는 파일 — 원본으로 덮어쓰거나 지우지 않는다 */
const REPO_OWNED = { has: (rel) => rel === 'News/instagram-posts.json' || rel.startsWith('News/Instagram/') };

// ─── 인자 ───────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const optionNames = new Set(['--max', '--quality']);
const positional = args.filter((a, i) => !a.startsWith('--') && !optionNames.has(args[i - 1]));
const SRC_ROOT = positional[0] ? path.resolve(positional[0]) : null;
const PUSH = flag('--push');
const DRY = flag('--dry-run');
const MAX_EDGE = parseInt(opt('--max', '2000'), 10);
const QUALITY = parseInt(opt('--quality', '82'), 10);

if (!SRC_ROOT || !fs.existsSync(SRC_ROOT)) {
  console.error('사용법: node scripts/sync-content.mjs <원본폴더> [--push] [--dry-run]');
  console.error(SRC_ROOT ? `원본 폴더가 없습니다: ${SRC_ROOT}` : '원본 폴더를 지정하세요.');
  process.exit(1);
}
const present = TOP_FOLDERS.filter((f) => fs.existsSync(path.join(SRC_ROOT, f)));
if (!present.includes('Projects')) {
  // 원본이 비었거나(동기화 미완료, 드라이브 미연결) 잘못된 경로일 때 사이트 내용을 통째로 지우는 사고 방지
  console.error(`원본 폴더에 Projects/ 가 없습니다. 경로를 확인하세요: ${SRC_ROOT}`);
  process.exit(1);
}

// ─── 유틸 ───────────────────────────────────────────────
const nfc = (s) => s.normalize('NFC');
const toPosix = (p) => p.split(path.sep).join('/');

function isIgnoredName(name) {
  return (
    name.startsWith('.') ||
    name.startsWith('~$') || // Word 임시 파일
    name.startsWith('Icon') ||
    name === '__pycache__' ||
    name === 'Thumbs.db' ||
    name === '@eaDir' || // Synology 썸네일 폴더
    name === '#recycle' ||
    /-template\.docx$/i.test(name)
  );
}

/** 원본 폴더를 훑어 동기화 대상 파일 목록을 만든다: [{ abs, rel(NFC, posix) }] */
function walk(dirAbs, relParts, out) {
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (isIgnoredName(entry.name)) continue;
    const abs = path.join(dirAbs, entry.name);
    const parts = [...relParts, nfc(entry.name)];
    // 원본의 News/Instagram/ 은 읽지 않는다 — 인스타그램 내보내기 원본(메시지·로그인 기록 포함)을 두는 곳이라
    // 공개 사이트로 복사되면 안 된다. 사이트용 사진은 import-instagram-export.mjs 가 따로 만든다.
    if (parts.join('/') === 'News/Instagram') continue;
    if (entry.isDirectory()) {
      walk(abs, parts, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (IMAGE_EXT.has(ext) || COPY_EXT.has(ext)) out.push({ abs, rel: parts.join('/'), ext });
    }
  }
  return out;
}

function loadManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, 'utf-8'));
  } catch {
    return { settings: {}, files: {} };
  }
}

/** public/content 아래 현재 파일 목록 (rel, posix) */
function listDest(dirAbs = DEST_ROOT, relParts = [], out = []) {
  if (!fs.existsSync(dirAbs)) return out;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const abs = path.join(dirAbs, entry.name);
    const parts = [...relParts, entry.name];
    if (entry.isDirectory()) listDest(abs, parts, out);
    else out.push(parts.join('/'));
  }
  return out;
}

function removeEmptyDirs(dirAbs) {
  if (!fs.existsSync(dirAbs)) return;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(path.join(dirAbs, entry.name));
  }
  if (dirAbs !== DEST_ROOT && fs.readdirSync(dirAbs).length === 0) fs.rmdirSync(dirAbs);
}

async function writeImage(sharp, srcAbs, destAbs, ext) {
  // 애니메이션 GIF는 변환하면 깨지므로 그대로 복사
  if (ext === '.gif') return fs.copyFileSync(srcAbs, destAbs);
  let img = sharp(srcAbs, { failOn: 'none' })
    .rotate() // EXIF 회전 반영
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true });
  if (ext === '.jpg' || ext === '.jpeg') img = img.jpeg({ quality: QUALITY, mozjpeg: true });
  else if (ext === '.png') img = img.png({ compressionLevel: 9 });
  else if (ext === '.webp') img = img.webp({ quality: QUALITY });
  else if (ext === '.avif') img = img.avif({ quality: Math.min(QUALITY, 70) });
  const buf = await img.toBuffer();
  // 이미 충분히 작은 파일이 재압축으로 오히려 커지면 원본을 쓴다
  const srcSize = fs.statSync(srcAbs).size;
  if (buf.length >= srcSize) fs.copyFileSync(srcAbs, destAbs);
  else fs.writeFileSync(destAbs, buf);
}

// ─── 실행 ───────────────────────────────────────────────
const mb = (n) => (n / 1e6).toFixed(1) + ' MB';

async function main() {
  console.log(`원본: ${SRC_ROOT}`);
  console.log(`대상: ${DEST_ROOT}${DRY ? '  (dry-run)' : ''}`);

  const sources = [];
  for (const top of present) walk(path.join(SRC_ROOT, top), [top], sources);

  // NFC 정규화 후 이름이 겹치는 파일 경고 (같은 이름이 NFC/NFD로 둘 다 있는 경우)
  const seen = new Map();
  for (const s of sources) {
    if (seen.has(s.rel)) console.warn(`⚠️  이름 중복(정규화 후): ${s.rel}`);
    seen.set(s.rel, s);
  }
  const srcList = [...seen.values()].sort((a, b) => a.rel.localeCompare(b.rel));

  const manifest = loadManifest();
  const settings = { max: MAX_EDGE, quality: QUALITY };
  const settingsChanged = JSON.stringify(manifest.settings) !== JSON.stringify(settings);
  const nextFiles = {};

  let sharp = null;
  const stats = { added: 0, updated: 0, unchanged: 0, removed: 0, srcBytes: 0, destBytes: 0 };
  const changes = [];

  for (const s of srcList) {
    const st = fs.statSync(s.abs);
    const destAbs = path.join(DEST_ROOT, ...s.rel.split('/'));
    const destExists = fs.existsSync(destAbs);
    const sig = { size: st.size, mtime: Math.floor(st.mtimeMs) };
    stats.srcBytes += st.size;

    if (REPO_OWNED.has(s.rel)) {
      if (!destExists) {
        changes.push(`+ ${s.rel} (최초 1회 복사, 이후 레포가 관리)`);
        stats.added++;
        if (!DRY) {
          fs.mkdirSync(path.dirname(destAbs), { recursive: true });
          fs.copyFileSync(s.abs, destAbs);
          fs.chmodSync(destAbs, 0o644); // 원본의 실행 권한이 따라오지 않게
        }
      }
      continue;
    }

    const prev = manifest.files?.[s.rel];
    const isImage = IMAGE_EXT.has(s.ext);
    const same =
      destExists && prev && prev.size === sig.size && prev.mtime === sig.mtime && !(isImage && settingsChanged);
    nextFiles[s.rel] = sig;

    if (same) {
      stats.unchanged++;
      continue;
    }
    changes.push(`${destExists ? '~' : '+'} ${s.rel}`);
    destExists ? stats.updated++ : stats.added++;
    if (DRY) continue;

    fs.mkdirSync(path.dirname(destAbs), { recursive: true });
    if (isImage) {
      if (!sharp) sharp = (await import('sharp')).default;
      try {
        await writeImage(sharp, s.abs, destAbs, s.ext);
      } catch (e) {
        console.warn(`⚠️  이미지 변환 실패, 원본 그대로 복사: ${s.rel} (${e.message})`);
        fs.copyFileSync(s.abs, destAbs);
        fs.chmodSync(destAbs, 0o644); // 원본의 실행 권한이 따라오지 않게
      }
    } else {
      fs.copyFileSync(s.abs, destAbs);
      fs.chmodSync(destAbs, 0o644); // 원본의 실행 권한이 따라오지 않게
    }
  }

  // 원본에서 사라진 파일 삭제
  const srcSet = new Set(srcList.map((s) => s.rel));
  for (const rel of listDest()) {
    if (srcSet.has(rel) || REPO_OWNED.has(rel)) continue;
    changes.push(`- ${rel}`);
    stats.removed++;
    if (!DRY) fs.rmSync(path.join(DEST_ROOT, ...rel.split('/')));
  }

  if (!DRY) {
    removeEmptyDirs(DEST_ROOT);
    fs.mkdirSync(DEST_ROOT, { recursive: true });
    fs.writeFileSync(MANIFEST, JSON.stringify({ settings, files: nextFiles }, null, 1) + '\n');
    for (const rel of listDest()) stats.destBytes += fs.statSync(path.join(DEST_ROOT, ...rel.split('/'))).size;
  }

  for (const c of changes.slice(0, 60)) console.log('  ' + c);
  if (changes.length > 60) console.log(`  … 외 ${changes.length - 60}건`);
  console.log(
    `추가 ${stats.added} · 변경 ${stats.updated} · 삭제 ${stats.removed} · 그대로 ${stats.unchanged}` +
      (DRY ? '' : ` | 원본 ${mb(stats.srcBytes)} → 레포 ${mb(stats.destBytes)}`)
  );

  if (PUSH && !DRY) pushIfChanged();
}

function git(...a) {
  return execFileSync('git', a, { cwd: REPO_ROOT, encoding: 'utf-8' }).trim();
}

function pushIfChanged() {
  git('add', '-A', '--', 'public/content');
  const staged = git('diff', '--cached', '--name-only', '--', 'public/content');
  if (!staged) {
    console.log('변경 없음 — 커밋하지 않음');
    return;
  }
  const n = staged.split('\n').filter((l) => !l.endsWith('.sync-manifest.json')).length;
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  git('commit', '-m', `content: sync ${stamp} UTC (${n} files)`, '--', 'public/content');
  git('push');
  console.log(`커밋 + push 완료 (${n}개 파일) — Vercel이 자동 배포합니다`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
