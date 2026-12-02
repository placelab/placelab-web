import { getAllProjects, extractTags, getHeroImages } from '@/lib/content';
import ProjectGrid from '@/components/ProjectGrid';
import FeaturedCarousel from '@/components/FeaturedCarousel';
import HeroImage from '@/components/HeroImage';

export default function HomePage() {
  const projects = getAllProjects();
  const heroImages = getHeroImages();
  const tags = extractTags(projects);

  const featured = projects.slice(0, 5);
  const rest = projects.slice(5);

  return (
    <section>
      {/* ─── 히어로 ─── */}
      <div className="relative w-full h-screen overflow-hidden bg-lab-900">
        {/* Hero 폴더 이미지 중 하나를 방문할 때마다 무작위로 */}
        <HeroImage images={heroImages} />
        {/* 상→하 그라디언트 — 텍스트 가독성 */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/70" />

        <div className="relative z-10 flex flex-col justify-end h-full section-wrapper pb-16 md:pb-24">
          <h1 className="text-[5.1rem] md:text-[7.65rem] font-sans font-semibold text-white/65 leading-none tracking-tight mb-4">
            placeLab
          </h1>
          <p className="text-xl md:text-[1.9rem] text-white/65 font-sans">
            연세대학교 도시공학과 도시설계 연구실
          </p>
        </div>
      </div>

      {/* ─── 최근 프로젝트 캐러셀 ─── */}
      {featured.length > 0 && (
        <FeaturedCarousel projects={featured} />
      )}

      {/* ─── 나머지 프로젝트 그리드 ─── */}
      <div className="section-wrapper pb-24 pt-6">
        {rest.length > 0 ? (
          <ProjectGrid projects={rest} tags={tags} />
        ) : projects.length === 0 ? (
          <div className="py-20">
            <p className="text-lab-400 text-sm font-mono">
              콘텐츠 폴더의 Projects/Research 및 Projects/Design 에 프로젝트를 추가하세요.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
