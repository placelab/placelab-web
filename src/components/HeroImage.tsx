'use client';

import { useEffect, useState } from 'react';

/**
 * 첫 화면 배경. 방문할 때마다 Hero 이미지 중 하나를 무작위로 고른다.
 * 페이지 자체는 정적으로 만들어지므로, 고르는 일은 브라우저에서 한다.
 */
export default function HeroImage({ images }: { images: string[] }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (images.length > 0) setSrc(images[Math.floor(Math.random() * images.length)]);
  }, [images]);

  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="placeLab"
      // 캐시된 이미지는 onLoad 가 붙기 전에 이미 끝나 있을 수 있다
      ref={(el) => {
        if (el?.complete) setLoaded(true);
      }}
      onLoad={() => setLoaded(true)}
      className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
        loaded ? 'opacity-90' : 'opacity-0'
      }`}
    />
  );
}
