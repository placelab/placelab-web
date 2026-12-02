// ──────────────────────────────────────────────────────────────
// lib/content.ts
// 사이트 콘텐츠 접근 모듈.
//
// 콘텐츠 원본은 레포의 public/content/ 에 있고 (scripts/sync-content.mjs 가 채움),
// 빌드 전에 scripts/build-content.mjs 가 src/generated/content.json 으로 정리한다.
// 여기서는 그 JSON을 타입을 붙여 내보내기만 한다 — 실행 중 외부 저장소를 호출하지 않는다.
// ──────────────────────────────────────────────────────────────

import raw from '@/generated/content.json';
import type { ProjectData, MemberData, TagCount } from './types';

export interface NewsPost {
  mediaUrl: string;
  permalink?: string;
  caption?: string;
  timestamp: string;
}

type ProjectRecord = ProjectData & { gallery: string[]; abstract: string };

interface ContentData {
  hero: string[];
  projects: { research: ProjectRecord[]; design: ProjectRecord[] };
  members: { professors: MemberData[]; researchers: MemberData[]; labIntro: string };
  news: { archive: NewsPost[]; custom: NewsPost[] };
}

const data = raw as unknown as ContentData;

/** 목록용: 상세 전용 필드(gallery, abstract)를 뺀 프로젝트 정보 */
function toListItem(p: ProjectRecord): ProjectData {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { gallery, abstract, ...rest } = p;
  return rest;
}

// ─── 프로젝트 ────────────────────────────────────────────

export function getProjects(category: 'research' | 'design'): ProjectData[] {
  return data.projects[category].map(toListItem);
}

export function getAllProjects(): ProjectData[] {
  return [...getProjects('research'), ...getProjects('design')].sort((a, b) => b.year - a.year);
}

/** 단일 프로젝트 + 갤러리 이미지 전체 (gallery[0] 이 대표 이미지) */
export function getProjectWithGallery(
  category: 'research' | 'design',
  slug: string
): { project: ProjectData; gallery: string[]; abstract: string } | null {
  // 한글 주소는 인코딩된 채로 들어올 수 있다
  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    /* 그대로 사용 */
  }
  const norm = decoded.normalize('NFC');
  const found = data.projects[category].find((p) => p.slug === norm || p.slug === slug);
  if (!found) return null;
  return { project: toListItem(found), gallery: found.gallery, abstract: found.abstract };
}

// ─── 구성원 ──────────────────────────────────────────────

export function getMembers(): { professors: MemberData[]; researchers: MemberData[]; labIntro: string } {
  return data.members;
}

// ─── 첫 화면 / 소식 ──────────────────────────────────────

export function getHeroImages(): string[] {
  return data.hero;
}

/** 레포에 보관된 소식: 인스타그램 보관분 + News/Custom 글 */
export function getStoredNews(): { archive: NewsPost[]; custom: NewsPost[] } {
  return data.news;
}

// ─── 유틸리티 ────────────────────────────────────────────

export function extractTags(projects: ProjectData[]): TagCount[] {
  const tagMap = new Map<string, number>();
  for (const project of projects) {
    for (const tag of project.tags ?? []) {
      tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(tagMap.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count);
}
