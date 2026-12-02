#!/usr/bin/env node
/**
 * scripts/build-content.mjs
 *
 * public/content/ 를 읽어 사이트가 쓰는 데이터 파일 src/generated/content.json 을 만든다.
 * `npm run dev` / `npm run build` 전에 자동 실행된다 (predev / prebuild).
 *
 * 폴더 규칙 (기존 Dropbox 구조와 동일):
 *   Hero/                       첫 화면 배경 이미지들
 *   Projects/Research|Design/   프로젝트별 폴더 — 이미지, info.json(선택), 00-abstract.docx(선택)
 *                               "00-main" 이 들어간 이미지가 대표 이미지, 폴더명 앞 "1." 같은 숫자는 순서
 *   Members/Professor/          사진, Profile.docx, placelab.docx, bio.json(선택)
 *   Members/Researchers/이름/   사진, bio.docx (1=이름 2=연도 3=과정 4=소속 5+=소개)
 *   News/Custom/                이미지 + 같은 이름의 .json { caption, date, link }
 *   News/instagram-posts.json   보관된 인스타그램 글 목록
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_ROOT = path.join(REPO_ROOT, 'public', 'content');
const OUT_FILE = path.join(REPO_ROOT, 'src', 'generated', 'content.json');

const IMAGE_RE = /\.(jpg|jpeg|png|gif|webp|avif)$/i;
const byName = (a, b) => a.localeCompare(b, 'ko', { numeric: true, sensitivity: 'base' });

// ─── 파일 접근 (경로는 content 루트 기준, '/'로 시작) ─────────────
const abs = (p) => path.join(CONTENT_ROOT, ...p.split('/').filter(Boolean));

function list(p, wantDir) {
  const dir = abs(p);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') && (wantDir ? e.isDirectory() : e.isFile()))
    .map((e) => e.name)
    .sort(byName)
    .map((name) => `${p}/${name}`);
}
const listFolders = (p) => list(p, true);
const listFiles = (p) => list(p, false);
const baseName = (p) => p.split('/').pop() ?? '';

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(abs(p), 'utf-8'));
  } catch {
    return null;
  }
}

async function docxToHtml(p) {
  try {
    const result = await mammoth.convertToHtml({ buffer: fs.readFileSync(abs(p)) });
    return result.value.trim();
  } catch (e) {
    console.warn(`⚠️  docx 변환 실패: ${p} (${e.message})`);
    return '';
  }
}

async function docxToLines(p) {
  try {
    const { value } = await mammoth.extractRawText({ buffer: fs.readFileSync(abs(p)) });
    return value.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  } catch (e) {
    console.warn(`⚠️  docx 읽기 실패: ${p} (${e.message})`);
    return [];
  }
}

/**
 * content 경로 → 브라우저용 URL (/content/…).
 * 쉼표·& 같은 문자는 인코딩하지 않는다 — Next의 정적 파일 조회가 encodeURI 방식으로 이름을 비교하므로
 * encodeURIComponent 로 만든 %2C, %26 주소는 404가 된다. 주소 구조를 깨는 ? 와 # 만 따로 인코딩한다.
 */
function imageUrl(p) {
  const seg = (s) => encodeURI(s).replace(/[?#]/g, (c) => encodeURIComponent(c));
  return '/content' + p.split('/').map(seg).join('/');
}

function pickMainImage(files) {
  const images = files.filter((f) => IMAGE_RE.test(f));
  return { images, main: images.find((f) => baseName(f).includes('00-main')) ?? images[0] ?? '' };
}

// ─── 프로젝트 ───────────────────────────────────────────
function slugOf(rawName) {
  const norm = rawName.normalize('NFC');
  return norm.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9가-힣-]/g, '') || norm;
}

async function loadProjects(category) {
  const folderName = category === 'research' ? 'Research' : 'Design';
  const out = [];
  const slugs = new Set();

  for (const folderPath of listFolders(`/Projects/${folderName}`)) {
    const rawName = baseName(folderPath);
    const info = readJson(`${folderPath}/info.json`);
    if (info?.visible === false) continue;

    const files = listFiles(folderPath);
    const { images, main } = pickMainImage(files);
    const orderMatch = rawName.match(/^(\d+)[.\s]/);

    // 목록용 썸네일: info.json의 thumbnail 지정이 우선
    const thumbFile =
      info?.thumbnail && files.includes(`${folderPath}/${info.thumbnail}`) ? `${folderPath}/${info.thumbnail}` : main;

    const abstractFile = files.find((f) => /00-abstract\.docx$/i.test(baseName(f)));
    const abstract = info?.abstract ?? (abstractFile ? await docxToHtml(abstractFile) : '');

    let slug = slugOf(rawName);
    if (slugs.has(slug)) {
      console.warn(`⚠️  주소(slug) 중복: ${folderPath} → ${slug}`);
      slug = `${slug}-${slugs.size}`;
    }
    slugs.add(slug);

    out.push({
      slug,
      category,
      title: info?.title ?? rawName.replace(/^\d+[.\s]/, '').trim(),
      subtitle: info?.subtitle,
      description: info?.description ?? '',
      year: info?.year ?? new Date().getFullYear(),
      tags: info?.tags ?? [],
      thumbnail: thumbFile ? imageUrl(thumbFile) : '',
      // 상세 페이지: 대표 이미지가 맨 앞, 나머지는 이름순
      gallery: [...(main ? [main] : []), ...images.filter((f) => f !== main)].map(imageUrl),
      order: info?.order ?? (orderMatch ? parseInt(orderMatch[1], 10) : 999),
      team: info?.team,
      keywords: info?.keywords,
      abstract,
    });
  }
  return out.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

// ─── 구성원 ─────────────────────────────────────────────
function roleFromProgram(program) {
  const p = program.toLowerCase().replace(/\s/g, '');
  if (p.includes('m.s./ph.d') || p.includes('ms/phd') || p.includes('m.s/ph.d')) return 'ms-phd';
  if (p.includes('ph.d') || p.includes('phd')) {
    return p.includes('graduate') || p.includes('alumni') ? 'phd-alumni' : 'phd';
  }
  if (p.includes('m.s') || p.includes('ms') || p.includes('master')) {
    return p.includes('graduate') || p.includes('alumni') ? 'master-alumni' : 'master';
  }
  if (p.includes('undergraduate') || p.includes('intern')) return 'undergraduate-intern';
  return 'alumni';
}

async function loadMembers() {
  // 교수: /Members/Professor/ 에 파일이 바로 있음
  const profFiles = listFiles('/Members/Professor');
  const profImage = profFiles.find((f) => /\.(jpg|jpeg|png|gif|webp)$/i.test(f));
  const profBio = readJson('/Members/Professor/bio.json');

  // 파일명에서 이름 추출 (예: "m_이재민-.jpg" → "이재민")
  let nameFromFile = '';
  if (profImage) {
    const filename = baseName(profImage).replace(/\.[^.]+$/, '');
    nameFromFile = filename.replace(/^[a-zA-Z_]+/, '').replace(/[-_\s]+$/, '').trim();
  }

  const labIntroFile = profFiles.find((f) => /placelab\.docx$/i.test(baseName(f)));
  const labIntro = labIntroFile ? await docxToHtml(labIntroFile) : '';

  const profDocx = profFiles.find((f) => /profile.*\.docx$/i.test(baseName(f)));
  const profHtml = profDocx ? await docxToHtml(profDocx) : '';

  const professor = {
    name: profBio?.name ?? (nameFromFile || '교수'),
    role: 'professor',
    photo: profImage ? imageUrl(profImage) : '',
    bio: profHtml || profBio?.bio || '',
    ...(profBio ?? {}),
    // Profile.docx가 있으면 bio.json의 bio보다 우선
    ...(profHtml ? { bio: profHtml } : {}),
  };

  // 연구원: /Members/Researchers/ 아래 사람별 폴더
  const researchers = [];
  for (const folderPath of listFolders('/Members/Researchers')) {
    const rawName = baseName(folderPath);
    const fallbackName = rawName.replace(/^\d+[.\s]/, '').trim();
    const files = listFiles(folderPath);
    const { main } = pickMainImage(files);

    let parsed = { name: fallbackName, role: 'phd' };
    const bioDocx = files.find((f) => /bio\.docx$/i.test(baseName(f)));
    if (bioDocx) {
      const lines = await docxToLines(bioDocx);
      const program = lines[2] || undefined;
      const extra = lines.slice(4);
      parsed = {
        name: lines[0] || fallbackName,
        year: lines[1] || undefined,
        program,
        affiliation: lines[3] || undefined,
        bio: extra.length > 0 ? extra.join('\n') : undefined,
        role: program ? roleFromProgram(program) : 'phd',
      };
    }
    researchers.push({ ...parsed, photo: main ? imageUrl(main) : '' });
  }

  return { professors: [professor], researchers, labIntro };
}

// ─── 소식 ───────────────────────────────────────────────
function loadNews() {
  const archiveRaw = readJson('/News/instagram-posts.json');
  const archive = Array.isArray(archiveRaw) ? archiveRaw : [];

  const files = listFiles('/News/Custom');
  const custom = files
    .filter((f) => IMAGE_RE.test(f))
    .map((img) => {
      const meta = readJson(img.replace(/\.[^.]+$/, '.json'));
      const date = meta?.date ? new Date(meta.date) : null;
      return {
        mediaUrl: imageUrl(img),
        permalink: meta?.link,
        caption: meta?.caption ?? baseName(img).replace(/\.[^.]+$/, ''),
        timestamp: date && !isNaN(date.getTime()) ? date.toISOString() : new Date(0).toISOString(),
      };
    });

  return { archive, custom };
}

// ─── 실행 ───────────────────────────────────────────────
async function main() {
  if (!fs.existsSync(CONTENT_ROOT)) {
    console.warn(`⚠️  ${path.relative(REPO_ROOT, CONTENT_ROOT)} 폴더가 없습니다 — 빈 사이트로 빌드됩니다.`);
  }

  const [research, design, members] = await Promise.all([loadProjects('research'), loadProjects('design'), loadMembers()]);
  const data = {
    hero: listFiles('/Hero').filter((f) => IMAGE_RE.test(f)).map(imageUrl),
    projects: { research, design },
    members,
    news: loadNews(),
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(data, null, 1) + '\n');
  console.log(
    `content.json 생성: research ${research.length} · design ${design.length} · ` +
      `researchers ${members.researchers.length} · hero ${data.hero.length} · ` +
      `news ${data.news.archive.length + data.news.custom.length}`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
