/* 널스픽(NurSpeak) 서비스 워커
 * - 앱 설치 조건 충족 + 오프라인 fallback + 빠른 재실행
 * - 앱 셸/데이터(index.html, app.js, styles.css, data/*.json)는 network-first:
 *   온라인이면 항상 최신본을 받고, 네트워크 실패 시에만 캐시를 사용한다.
 *   (자주 업데이트되는 웹앱이 캐시 때문에 구버전에 갇히지 않도록)
 * - 아이콘·manifest 같은 정적 자산은 stale-while-revalidate로 즉시 응답한다.
 * - 신경망 음성 MP3(audio/en|ko/{no}.mp3)는 install에서 미리 받지 않고,
 *   실제 재생 요청이 온 파일만 별도 캐시에 담아(cache-first) 한 번 들은 문장은
 *   오프라인·재재생 시 즉시 나오게 한다.
 */
const CACHE_NAME = 'nursespeak-v14';
// v5: 2026-12-25 data_v5 5문장 수정(no 62·311·460·465·466)으로 같은 경로의 MP3 10개(en·ko)가
//     교체되어 오래된 오디오 캐시를 새로 시작한다.
// v12: 드릴 화면 미니멀 개편(문장 카드 + 말하기 도크 + ☰ 도구 메뉴) — 앱 셸 캐시 새로 시작.
// v13: 2026-12-25 5문장 동기화(data v6) — 앱 셸 캐시 새로 시작.
// v14: 2026-12-25 빈칸 44문장 예시(variants) 확장(data v7) — sentences/day_scenarios 갱신, 앱 셸 캐시 새로 시작.
//      (새 변형 음성 {no}_v{i}.mp3 는 새 파일명이라 AUDIO_CACHE v5 그대로 사용)
const AUDIO_CACHE = 'nursespeak-audio-v5';

// scope 기준 상대 경로. 배포 위치가 바뀌어도 동작하도록 상대 경로로 관리한다.
const CORE_FILES = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
  'data/sentences.json',
  'data/scenarios.json',
  'data/day_scenarios.json'
];

// 항상 네트워크를 먼저 시도하는 파일 (쿼리스트링은 무시하고 경로로 판단)
const NETWORK_FIRST = new Set([
  '',
  'index.html',
  'app.js',
  'styles.css',
  'data/sentences.json',
  'data/scenarios.json',
  'data/day_scenarios.json'
]);

function scopeUrl(rel) {
  return new URL(rel, self.registration.scope).href;
}

function relativePath(pathname) {
  const scopePath = new URL(self.registration.scope).pathname;
  if (pathname === scopePath) return '';
  if (pathname.startsWith(scopePath)) return pathname.slice(scopePath.length);
  return null;
}

function cacheKey(rel) {
  // 쿼리스트링(?v=7, ?v=123&t=...)을 뺀 정규 키로 저장해 오프라인 fallback에서 찾기 쉽게 한다.
  return new Request(scopeUrl(rel));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(CORE_FILES.map(async (rel) => {
      try {
        const res = await fetch(cacheKey(rel), { cache: 'reload' });
        if (res && res.ok) await cache.put(cacheKey(rel), res);
      } catch (e) {
        // 일부 파일이 실패해도 설치는 계속 진행
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k !== CACHE_NAME && k !== AUDIO_CACHE && k.startsWith('nursespeak-'))
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

async function networkFirst(request, rel) {
  const cache = await caches.open(CACHE_NAME);
  const key = cacheKey(rel);
  try {
    const fresh = await fetch(request, { cache: 'no-cache' });
    if (fresh && fresh.ok) {
      cache.put(key, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch (e) {
    const cached = await cache.match(key);
    if (cached) return cached;
    // 페이지 이동 중 오프라인이면 index.html 캐시로 fallback
    if (request.mode === 'navigate') {
      const shell = await cache.match(cacheKey('index.html')) || await cache.match(cacheKey('./'));
      if (shell) return shell;
    }
    return new Response('오프라인 상태예요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

function staleWhileRevalidate(event, request, rel) {
  const key = cacheKey(rel);
  const networkPromise = (async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok) await cache.put(key, fresh.clone());
      return fresh;
    } catch (e) {
      return null;
    }
  })();

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(key);
    if (cached) {
      event.waitUntil(networkPromise.catch(() => {}));
      return cached;
    }
    const fresh = await networkPromise;
    if (fresh) return fresh;
    return new Response('', { status: 504, statusText: 'Offline' });
  })());
}

/* 신경망 음성 MP3: cache-first — 한 번 받은 파일은 캐시에서 즉시, 없으면 네트워크에서 받아 저장.
 * <audio>는 Range 헤더를 붙여 요청하고 서버(GitHub Pages)는 206으로 답하기 때문에
 * 206 응답은 Cache API에 저장할 수 없다. 그래서 Range 없는 전체 요청으로 받아 200을 저장·응답한다.
 * (지금은 항상 처음부터 재생하므로 전체 200 응답이면 충분하다) */
async function audioCacheFirst(event, request) {
  const cache = await caches.open(AUDIO_CACHE);
  const fullReq = new Request(request.url, { method: 'GET', credentials: 'same-origin' });
  const cached = await cache.match(fullReq);
  if (cached) return cached;
  try {
    const fresh = await fetch(fullReq);
    if (fresh && fresh.status === 200) {
      event.waitUntil(cache.put(fullReq, fresh.clone()).catch(() => {}));
    }
    return fresh;
  } catch (e) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 외부 API(사전 등)는 그대로 통과

  const rel = relativePath(url.pathname);
  if (rel === null) return; // scope 밖 경로는 브라우저 기본 처리

  // 오디오 MP3는 install precache 없이 실제 재생 요청만 런타임 캐시
  if (rel.startsWith('audio/')) {
    event.respondWith(audioCacheFirst(event, request));
    return;
  }

  if (request.mode === 'navigate' || NETWORK_FIRST.has(rel)) {
    event.respondWith(networkFirst(request, rel === '' ? './' : rel));
  } else {
    staleWhileRevalidate(event, request, rel);
  }
});
