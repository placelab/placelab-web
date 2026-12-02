import { getProjects, extractTags } from '@/lib/content';
import ProjectGrid from '@/components/ProjectGrid';

export default function DesignPage() {
  const projects = getProjects('design');
  const tags = extractTags(projects);

  return (
    <section>
      <div className="section-wrapper pt-24 pb-24">
        <ProjectGrid projects={projects} tags={tags} />
      </div>
    </section>
  );
}
