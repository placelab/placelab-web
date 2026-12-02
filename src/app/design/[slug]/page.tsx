import { getProjects } from '@/lib/content';
import ProjectDetailPage from '@/components/ProjectDetailPage';

export function generateStaticParams() {
  const projects = getProjects('design');
  return projects.map((p) => ({ slug: p.slug }));
}

interface Props {
  params: { slug: string };
}

export default function DesignProjectPage({ params }: Props) {
  return <ProjectDetailPage category="design" slug={params.slug} />;
}
