import { getProjects } from '@/lib/content';
import ProjectDetailPage from '@/components/ProjectDetailPage';

export function generateStaticParams() {
  const projects = getProjects('research');
  return projects.map((p) => ({ slug: p.slug }));
}

interface Props {
  params: { slug: string };
}

export default function ResearchProjectPage({ params }: Props) {
  return <ProjectDetailPage category="research" slug={params.slug} />;
}
