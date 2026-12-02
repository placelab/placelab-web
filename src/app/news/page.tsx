import Image from 'next/image';
import { getStoredNews, type NewsPost } from '@/lib/content';

// 인스타그램 최신 글은 Behold 피드에서 1시간마다 다시 가져온다
export const revalidate = 3600;

type Post = NewsPost;

interface BeholdPost {
  mediaUrl: string;
  thumbnailUrl?: string;
  caption?: string;
  timestamp: string;
  permalink: string;
  sizes?: { small?: { mediaUrl: string }; medium?: { mediaUrl: string } };
}

/** Behold 피드의 최신 인스타그램 글 (BEHOLD_FEED_ID 미설정·오류 시 빈 목록) */
async function getLiveInstagramPosts(): Promise<Post[]> {
  const feed = process.env.BEHOLD_FEED_ID;
  if (!feed) return [];
  const url = feed.startsWith('http') ? feed : `https://feeds.behold.so/${feed}`;
  try {
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) return [];
    const data = await res.json();
    const posts: BeholdPost[] = Array.isArray(data) ? data : Array.isArray(data?.posts) ? data.posts : [];
    return posts
      .filter((p) => p?.permalink)
      .map((p) => ({
        mediaUrl: p.sizes?.medium?.mediaUrl ?? p.sizes?.small?.mediaUrl ?? p.thumbnailUrl ?? p.mediaUrl,
        permalink: p.permalink,
        caption: p.caption,
        timestamp: p.timestamp,
      }));
  } catch {
    return [];
  }
}

export default async function NewsPage() {
  const { archive, custom: customPosts } = getStoredNews();
  const live = await getLiveInstagramPosts();

  // 최신 피드 + 보관분 (같은 글은 한 번만, 피드 쪽 정보 우선)
  const seen = new Set<string>();
  const instagramPosts = [...live, ...archive].filter((p) => {
    if (!p.permalink) return true;
    if (seen.has(p.permalink)) return false;
    seen.add(p.permalink);
    return true;
  });

  // 날짜 내림차순 정렬
  const allPosts = [...instagramPosts, ...customPosts].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return (
    <section>
      <div className="section-wrapper pt-24 pb-24">
        {allPosts.length === 0 ? (
          <div className="py-20 text-center">
            <p className="text-lab-400 text-sm mb-3">피드를 불러올 수 없습니다.</p>
            <a
              href="https://www.instagram.com/y_placelab/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-lab-700 underline underline-offset-4"
            >
              @y_placelab Instagram 바로가기
            </a>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 lg:gap-6">
            {allPosts.map((post, i) => {
              const date = (() => {
                try {
                  return new Date(post.timestamp).toLocaleDateString('ko-KR', {
                    year: 'numeric', month: 'long', day: 'numeric',
                  });
                } catch { return ''; }
              })();

              const inner = (
                <>
                  <div className="relative aspect-square bg-lab-100 overflow-hidden rounded-sm mb-3">
                    <Image
                      src={post.mediaUrl}
                      alt={post.caption?.slice(0, 60) ?? ''}
                      fill
                      unoptimized
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                  <p className="text-xs text-lab-400 font-mono mb-1">{date}</p>
                  {post.caption && (
                    <p className="text-xs text-lab-700 leading-relaxed line-clamp-3">
                      {post.caption}
                    </p>
                  )}
                </>
              );

              return post.permalink ? (
                <a
                  key={i}
                  href={post.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group block"
                >
                  {inner}
                </a>
              ) : (
                <div key={i} className="group block">
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
