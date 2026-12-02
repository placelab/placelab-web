# placeLab 홈페이지 — 구조와 콘텐츠 업데이트

Next.js 사이트이며 Vercel이 `main` 브랜치를 자동 배포한다.
콘텐츠(프로젝트·구성원·소식·첫 화면 이미지)는 이 레포의 `public/content/`에 들어 있다.

## 콘텐츠가 사이트에 반영되는 흐름

```
원본 폴더 (Synology)          레포                         Vercel
Hero/ Members/                public/content/              빌드 시
News/ Projects/   ──sync──▶   (이미지는 웹용으로 축소)  ──push──▶  content.json 생성 → 배포
```

1. 원본 폴더에 파일을 넣거나 고친다.
2. `node scripts/sync-content.mjs <원본폴더> --push` 가 바뀐 파일만 `public/content/`에 반영하고 커밋·푸시한다.
3. Vercel이 새 커밋을 빌드한다. 빌드 전에 `scripts/build-content.mjs`가 `public/content/`를 읽어
   `src/generated/content.json`을 만들고, 페이지는 이 파일만 읽는다.

사이트는 실행 중에 외부 저장소를 호출하지 않는다. 예외는 소식 페이지의 인스타그램 최신 글(Behold 피드)뿐이다.

## 원본 폴더 규칙

| 폴더 | 내용 |
|---|---|
| `Hero/` | 첫 화면 배경 이미지. 방문할 때마다 하나가 무작위로 나온다 |
| `Projects/Research/프로젝트명/` `Projects/Design/프로젝트명/` | 이미지, `info.json`(선택), `00-abstract.docx`(선택) |
| `Members/Professor/` | 사진, `Profile.docx`(교수 소개), `placelab.docx`(연구실 소개), `bio.json`(선택) |
| `Members/Researchers/이름/` | 사진, `bio.docx` (1줄=이름, 2=연도, 3=과정, 4=소속, 5줄부터=소개) |
| `News/Custom/` | 이미지 + 같은 이름의 `.json` `{ "caption", "date", "link" }` |

프로젝트 폴더:

- 파일명에 `00-main`이 들어간 이미지가 대표 이미지다. 없으면 이름순 첫 이미지.
- 폴더명 앞의 `1.` 같은 숫자는 정렬 순서이며 제목에서는 빠진다.
- `info.json` 항목: `title`, `subtitle`, `description`, `year`, `tags`, `thumbnail`, `order`,
  `visible`(false면 숨김), `team`, `keywords`, `abstract`.

동기화 대상은 이미지(jpg, png, webp, gif, avif)와 `.json`, `.docx`뿐이다. PDF 등 다른 파일과
`*-template.docx`는 무시된다.

## 스크립트

| 명령 | 하는 일 |
|---|---|
| `npm run sync -- <원본폴더> [--push] [--dry-run]` | 원본 → `public/content/` 동기화. 이미지는 긴 변 2000px로 축소 |
| `npm run content` | `public/content/` → `src/generated/content.json` (dev·build 전에 자동 실행) |
| `npm run dev` / `npm run build` | 개발 서버 / 빌드 |

원본에서 지운 파일은 다음 동기화 때 사이트에서도 지워진다. 원본 폴더에 `Projects/`가 없으면
(드라이브 미연결 등) 동기화는 아무것도 하지 않고 중단한다.

## 인스타그램

- `.github/workflows/instagram-archive.yml`이 매일 Behold 피드의 새 글을 보관한다 (레포 Secrets의 `BEHOLD_FEED_ID` 필요).
  글 목록은 `public/content/News/instagram-posts.json`, 사진은 `public/content/News/Instagram/`에 저장된다.
  둘 다 레포가 관리하며 동기화가 덮어쓰거나 지우지 않는다.
- 소식 페이지는 보관분을 보여주고, 아직 보관되지 않은 최신 글만 Behold 피드에서 1시간마다 가져와 덧붙인다
  (Vercel 환경변수 `BEHOLD_FEED_ID`).
- 과거 글 전체는 인스타그램 "내 정보 다운로드"(JSON 형식) 폴더로 한 번에 가져올 수 있다:
  `node scripts/import-instagram-export.mjs <내보내기 폴더>`. 내보내기에는 글 주소가 없어 링크 없이 들어간다.

## 주요 파일

```
scripts/sync-content.mjs       원본 폴더 → public/content
scripts/build-content.mjs      public/content → src/generated/content.json
scripts/archive-instagram.mjs  인스타그램 새 글·사진 보관
scripts/import-instagram-export.mjs  인스타그램 내보내기 폴더 → 보관분
src/lib/content.ts             페이지가 쓰는 데이터 접근 함수
src/app/                       페이지 (/, /research, /design, /about, /news)
public/content/                콘텐츠 (동기화 결과물 — 직접 고치지 말 것)
```
