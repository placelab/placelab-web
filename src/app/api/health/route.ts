import { NextResponse } from 'next/server';
import { getProjects, getMembers, getHeroImages, getStoredNews } from '@/lib/content';

/** 배포된 콘텐츠 요약 — 동기화가 반영됐는지 확인용 */
export async function GET() {
  const news = getStoredNews();
  return NextResponse.json({
    content: {
      research: getProjects('research').length,
      design: getProjects('design').length,
      researchers: getMembers().researchers.length,
      hero: getHeroImages().length,
      news_archive: news.archive.length,
      news_custom: news.custom.length,
    },
    env: { BEHOLD_FEED_ID: !!process.env.BEHOLD_FEED_ID },
  });
}
