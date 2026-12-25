# 🎙️ 널스픽 (NurSpeak · 저장소 NurseSpeak) — 간호사 영어 스피킹 드릴

미국간호사멘토 소피아 **미숨영(899장)** + **100일 챌린지(204장)** 데이터를 스픽(Speak) 스타일의
**단어 수에 따라 2~5단계로 자동 조절되는 빈칸 스피킹 드릴 + 임상 시나리오 롤플레이**로 연습하는 정적 웹앱입니다.
GitHub Pages에서 그대로 동작하며, 진도·오답·즐겨찾기는 각 기기의 `localStorage`에만 저장됩니다.

- 라이브 주소: https://k42242835-hue.github.io/NurseSpeak/
- 저장소: `k42242835-hue/NurseSpeak` (public)
- 공유: 링크만 보내면 가족·동료도 바로 사용 가능 (진도는 기기별로 따로 저장)

## 파일 구성

```
index.html          앱 껍데기 (헤더/탭바는 app.js가 렌더) + manifest·PWA meta·SW 등록
styles.css          모바일 우선 스타일 (44px+ 터치 영역, 최대 760px 컬럼)
app.js              엔진(정규화·채점·빈칸·변형) + 저장소 + UI (vanilla JS, 의존성 없음) · DATA_VERSION 7
data/sentences.json 198 Day · 1,103장 + Day 꿀팁 (scripts/build_sentences.py → scripts/split_eq_cards.py로 data_v5.json에서 생성)
                    빈칸(___ / [...]) 문장 44문장(카드 47장 — '=' 분리 포함) 전부에 현장형 완성 문장 variants 3~5개(총 201개, 2026-12-25 확장) 포함
data/scenarios.json 임상 종합 실전 롤플레이 10개 시나리오 (48턴)
data/day_scenarios.json 미숨영 Day 001~132 롤플레이 132개 시나리오 (854턴 · 모범답안은 sentences.json 1차 카드 문장)
audio/en/{no}.mp3   신경망 음성 영어 (edge-tts en-US-AvaMultilingualNeural, rate -4%) · 빈칸 변형은 {no}_v{i}.mp3
audio/ko/{no}.mp3   신경망 음성 한국어 뜻 (edge-tts ko-KR-SunHiNeural) · 빈칸 변형은 {no}_v{i}.mp3
scripts/gen_audio.py 음성 MP3 생성기 (app.js와 같은 cleanForSpeech/cleanForKoreanSpeech 규칙 · 변형 포함 · 재개 가능)
scripts/split_eq_cards.py  '=' 문장 카드 분리 스크립트(첫 카드는 원래 no 유지, 뒤 카드는 32b·32c…)
manifest.webmanifest PWA 매니페스트 (이름·테마색·standalone·아이콘)
sw.js               서비스 워커 — 앱 셸/데이터는 network-first, 정적 자산은 SWR, audio/*는 런타임 cache-first
icon-192.png / icon-512.png / apple-touch-icon.png  앱 아이콘 (scripts/make_icons.py로 생성)
```

### PWA (홈 화면에 독립 앱처럼 설치)

안드로이드 크롬·삼성 인터넷에서 주소창 메뉴의 **"앱 설치" / "홈 화면에 추가"**로 설치하면 주소창 없이 standalone 앱처럼 열립니다.
- `sw.js`의 캐시 이름은 `nursespeak-v14`이며, `index.html`·`app.js`·`styles.css`·`data/*.json`은 **network-first**(온라인이면 항상 최신본, 실패 시에만 캐시)입니다.
- 음성 MP3(`audio/en|ko/{no}.mp3`, 빈칸 변형 `{no}_v{i}.mp3`)는 install 때 미리 받지 않고, 실제 재생 요청이 온 파일만 `nursespeak-audio-v5` 캐시에 담습니다(cache-first) — 한 번 들은 문장은 오프라인·재재생 시 즉시 나옵니다.
- 아이콘을 바꾸려면 `python3 scripts/make_icons.py`를 실행하세요.

### 음성 (신경망 음성 MP3)

기본 음성 엔진은 브라우저 기계음(`speechSynthesis`) 대신 Microsoft Neural TTS(`edge-tts`)로 만든 MP3입니다.
- 영어: `en-US-AvaMultilingualNeural` (rate `-4%`) · 한국어: `ko-KR-SunHiNeural` · 24kHz 48kbps mono (총 2,608파일 — 기본 1,103장×2 + 빈칸 변형 201개×2, 약 64MB)
- 텍스트는 `app.js`의 `cleanForSpeech`(밑줄 → blank, `/` 양쪽 다 읽기, `BP 89/57` → `89 over 57`) · `cleanForKoreanSpeech`(밑줄 → 빈칸 + 조사 교정)와 같은 규칙으로 변환해 생성합니다.
- 브라우저 음성 폴백: ① 설정에서 '브라우저 음성'을 켰을 때 ② 프로필 이름이 바뀐 문장(Gaeun 등) ③ MP3 없음/로드 실패 ④ 단어 탭(IPA 단어 듣기).
- 드릴은 `no` 기준 MP3를 재생하고(빈칸 문장은 이번 세션에 고른 옵션의 `{no}_v{i}.mp3` 우선), Day별 롤플레이 모범답안은 같은 `no`(또는 `{no}_v{i}`)의 MP3를 재사용하며, 종합 시나리오(48턴)는 브라우저 음성으로 폴백합니다.
- 문장 데이터를 고친 뒤에는 `python3 scripts/gen_audio.py`로 다시 생성하세요(이미 정상인 파일은 건너뛰어 중단 후 재개 가능, 병렬도 8).

### 데이터 갱신 방법

`work/100c/data_v5.json`에서 `python3 scripts/build_sentences.py`로 원문 `data/sentences.json`을 만든 뒤,
`python3 scripts/split_eq_cards.py`로 `'='`로 묶인 문장 카드를 분리합니다(이미 분리된 파일이면 건너뜀).
빈칸 문장의 랜덤 변형(`variants`)은 `data/sentences.json`의 각 아이템(3~5개 완성 문장 `{en, ko}`)과
`data/day_scenarios.json`의 해당 턴(`{model, modelKr, mission, keywords, passAt}`)에 들어 있습니다.
(개인 전화번호·이메일 등 민감 정보는 들어가지 않습니다.)

```bash
python3 scripts/build_sentences.py    # work/100c/data_v5.json → data/sentences.json
python3 scripts/split_eq_cards.py     # '=' 카드 분리 (첫 카드는 no 유지, 뒤 카드는 32b·32c…)
python3 ../work/nurspeak_eq_split/build_variants.py  # 빈칸 문장 variants를 sentences·day_scenarios에 다시 붙임
python3 scripts/gen_audio.py          # 오디오: {no}.mp3 + 빈칸 변형 {no}_v{i}.mp3 (정상 파일은 건너뜀)
```

### 시나리오 추가·수정

`data/scenarios.json`의 `scenarios` 배열에 항목을 추가하면 됩니다.
각 턴은 `npc.en/kr`(상대 대사), `mission`(한국어 미션, `**강조**` 지원),
`keywords`(동의어 배열의 배열, 하나라도 포함되면 그 키워드 통과), `passAt`(통과 비율),
`model`/`modelKr`(모범 답안)으로 이루어집니다. 문장 속 `Seongje`/`성제`는 프로필 이름으로 자동 치환됩니다.

## 기능 요약

### 1. 스피킹 드릴 (단어 수에 따라 2~5단계 자동 구성)

| 단어 수(공백 기준, 괄호 제외) | 단계 수 | 단계별 빈칸 비율 · 음성 |
|---|---|---|
| **1~2단어** | 2단계 | `0%` 영어(en-US) → `100%` 한국어(ko-KR) |
| **3~9단어** | 3단계 | `0%` 영어 → `40%` 빈칸 → `100%` 한국어 |
| **10~13단어** | 4단계 | `0%` 영어 → `25%` 빈칸 → `60%` 빈칸 → `100%` 한국어 |
| **14단어 이상** | 5단계 | `0%` 영어 → `20%` 빈칸 → `45%` 빈칸 → `70%` 빈칸 → `100%` 한국어 |

- **미니멀 드릴 화면**: 화면에는 `[←]` · Day 제목과 `1/9` 진행 · `[≡]` 도구 메뉴, 단계 진행 막대, 문장 카드(영어 문장 · 한국어 뜻 · ☆ 즐겨찾기 · 단계/반복 배지 · 조용한 듣기/힌트 도구), 하단 말하기 도크(`‹ 이전` · `🎤 말하기` · `다음 ›`)만 둡니다.
  단계 배지(예: `2/5 · 20% 빈칸`, 통과 후 `✓ 잘했어요! 92%`)는 문장 카드 왼쪽 위에 표시되고, 상단의 얇은 단계 막대를 탭하면 그 단계로 바로 이동합니다.
  나머지 기능은 모두 오른쪽 위 **≡ 드릴 도구 메뉴**(바텀시트)에서 한 번에 연다: 단계 이동 · 표현 팁 · Day 꿀팁 · 상대 대답 · 상황 메모 · 약점 표시 · 🎲 예시 바꾸기 · 텍스트로 체크 · 영어로 듣기 · 알아요/다시 · 반복 모드 · 다크/라이트 모드 · 듣기 속도 · 한국어 음성 안내 · 자동 듣기 · 타이머 · 처음부터 다시.
- 첫 단계는 전체 문장 + 영어 음성(en-US) 자동 재생 후 끝나면 마이크가 자동으로 대기하고, 나머지 단계는 **한국어 뜻 음성(ko-KR)을 먼저 듣고**
  안내가 끝나면 마이크가 자동으로 대기합니다. (🇰🇷 한국어 안내 ON/OFF 토글, 작은 🔊 영어 힌트 듣기 버튼)
- 빈칸은 핵심 구문 뒤쪽부터 앞으로 연속 확장되고, 같은 순서를 공유해 단계가 올라갈수록 앞 단계 빈칸을 포함하며 점진적으로 늘어납니다.
- 문장이 `/`·`=`로 여러 대안일 때(예: `Where do I clock in? / Where's the time clock?`)는 어느 단계에서든 원문 전체를 보여 주고,
  빈칸 단계에서는 대안 문장마다 같은 비율로 핵심 단어를 가립니다. 채점도 앞문장만·뒷문장만·둘 다 말한 경우를 모두 정답으로 인정하고,
  결과 화면에는 말한 부분은 초록, 틀린 부분은 빨강, 말하지 않은 다른 대안은 흐리게 표시합니다.
- 마지막 단계(100% 가림)는 한국어 뜻만 보고 말하며, **첫 글자 힌트 · 정답 보기**를 제공합니다.
- 마이크 채점: 단어 단위 LCS 비교, 맞은 단어 초록 / 빠진 단어 빨강, 일치율 80% 이상 통과.
  말이 끝난 뒤 침묵 자동 채점: 드릴 **1초** · 롤플레이 **1.6초**.
  - 대소문자·구두점·괄호 `(I'm)` 선택 어구·축약형·숫자(`78` ↔ `seventy-eight`, `38.4` ↔ `thirty eight point four`)·
    임상 동의어(`BP`↔`blood pressure`, `HR`↔`heart rate`, `SpO2`↔`oxygen saturation` 등)·`/`·`=` 대안 표현을 유연하게 처리.
- 기본 TTS 음성(`자동(추천)`)은 듣기 편한 **여성 보이스**를 먼저 고릅니다(Ava·Aria·Jenny·Emma·Samantha·Zira·Google US English / SunHi·Yuna·Sora·Heami·Google 한국의 등).
  흔한 남성 보이스 이름은 감점해 여성 보이스가 없을 때만 사용하고, 설정 탭에서 원하는 음성을 직접 고를 수도 있습니다.
- **빈칸 랜덤 변형**: `I can't find ____.` 처럼 빈칸(___ / [...])이 있는 44문장(카드 47장)은 Day 흐름·롤플레이 대사에 맞는 현장형 완성 문장 3~5개(예: `the supply room`, `Tylenol`, `0.5`)를 가지며,
  드릴 세션·롤플레이 턴이 시작될 때마다 하나를 랜덤으로 고릅니다(이전에 쓴 옵션은 피함, `localStorage`의 `variantLast`).
  화면 영어·한국어 뜻(+조사)·한국어 음성·MP3(`{no}_v{i}.mp3`)·롤플레이 지시문·핵심 키워드가 모두 그 옵션으로 함께 바뀌고, `이어하기` 저장에도 선택한 옵션이 함께 복원됩니다.
  드릴에서는 `≡` 메뉴의 `🎲 예시 바꾸기`에서 `지금 2/4`처럼 현재 옵션을 확인하고 다른 예시를 바로 고를 수 있습니다.
- **반복 횟수 자동 조정**: 8단어 이하 1회 · 9~13단어 2회 · 14단어 이상 3회 (마지막 단계 통과 횟수).
  문장 카드 위에 `반복 1/2`가 조용히 표시되고, `≡` 메뉴의 `🔁 반복 모드`를 끄면 마지막 단계도 한 번 통과하면 완료됩니다. 언제든 하단 도크의 `다음 ›`로 다음 문장으로 건너뜁니다.
- 폴백: `✅ 알아요 / 🔁 다시` 스스로 체크, `⌨️ 텍스트로 체크`(입력 채점), 선택적 `⏱ 타이머`, 모두 `≡` 메뉴에서 열 수 있습니다.
- 구간 선택: Part(미숨영/100챌) · Day 목록(완료율) · 키워드 검색(한/영) · 약점·오답 · 즐겨찾기 · 이어서 하기.
- **Day 꿀팁**(`days[].day_tips`), **표현 팁**(`items[].tips`), **상황 메모**(`note`/`group`/`kw`/`speaker`),
  **상대 대답 안내**(`resp`/`resp_header`)는 `≡` 메뉴에서 카드·시트로 열립니다.

### 2. 롤플레이 — 종합 실전(10개) + 미숨영 Day별(132일)
의사 노티(SBAR 저혈압·산소포화도 저하·발열), 간호사 인계, 프리셉터 첫날 체크인, 통증 사정·약물 설명,
보호자 상태 설명·면회 안내, Rapid Response/CPR, 입실 환자 초기 사정, 퇴원 교육.

- **미숨영 Day별 롤플레이**: `data/day_scenarios.json` (Day 001~132, 854턴). 각 턴의 모범 답안(`model`)은
  `data/sentences.json` 의 미숨영 원문 `final` 문장 그대로이고, 상대방(NPC) 대사는 미션으로 이어지는 짧은 리드인입니다.
  Day 카드에는 `Day 004 · 프리셉터 찾기·첫 인사`, `미숨영 원문 7문장`, 상대방 배지(`프리셉터`/`환자`/`의사` …)가 표시됩니다.
- **검색·필터**: 롤플레이 탭 상단 검색창에서 Day 번호(`004`, `4`), 주제·키워드(`프리셉터`, `인수인계`, `통증`, `SBAR`, `전화`)를 검색하고,
  칩(`전체` / `🏆 종합 실전` / `#노티·SBAR` `#인계` `#약물·IV` `#환자·통증` `#보호자·설명` `#응급·Code` `#출근·적응` `#전화`)으로 주제별로 모아 봅니다.
  Day별 데이터는 롤플레이 탭에 처음 들어갈 때 **lazy load** 합니다.
- 각 턴: 상대 대사(영어 + 한국어 토글, TTS 자동/수동) → 미션(한국어 뜻 + 상황 + 표현 팁) + 핵심 키워드 힌트 토글 + 모범 답안 보기/듣기
  → 마이크(또는 텍스트/스스로 체크) → 핵심 키워드 포함 여부로 통과/재시도 → 다음 턴.
  Day별 턴은 핵심 키워드가 조금 모자라도 **원문 문장(대안 포함)과 80% 이상 비슷하면 통과** 처리합니다.
- `data/day_scenarios.json` 재생성: `python3 scripts/build_day_scenarios.py` (NPC 대사 소스: `scripts/day_scenarios_src/batch_*.txt`).

### 3. 이름 전환 · 화면 테마
- 상단 프로필(또는 설정 탭)에서 `Seongje` / `Gaeun` / 직접 입력을 고르면 문장·시나리오 속 이름이 바뀝니다.
  (예: 가은 님은 `Gaeun` 선택 → `Hi, I'm Gaeun—I'll be your nurse today till 7pm.`)
- **라이트 / 다크 모드**: 기본은 기기(시스템) 설정 `prefers-color-scheme`을 따르고, 상단 달/해 아이콘이나 설정 탭(`자동 · 라이트 · 다크`)으로 바꿀 수 있습니다(`localStorage` 저장).
  다크 모드는 배경 `#0f1419` / 카드 `#171d24` 에 흰색·연회색 텍스트로 본문·보조 텍스트 모두 4.5:1 이상 대비를 유지합니다.

## 로컬 실행

```bash
cd nursespeak
python3 -m http.server 8000
# http://localhost:8000
```

> 마이크 음성 인식(`SpeechRecognition`)은 HTTPS 또는 localhost에서만 동작합니다.
> Chrome(Android/PC)에서 가장 잘 동작하며, 지원하지 않는 브라우저에서는 텍스트·스스로 체크 폴백을 안내합니다.
