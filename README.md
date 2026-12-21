# 🎙️ NurseSpeak — 간호사 영어 스피킹 드릴

미국간호사멘토 소피아 **미숨영(854문장)** + **100일 챌린지(202문장)** 데이터를 스픽(Speak) 스타일의
**4단계 빈칸 스피킹 드릴 + 임상 시나리오 롤플레이**로 연습하는 정적 웹앱입니다.
GitHub Pages에서 그대로 동작하며, 진도·오답·즐겨찾기는 각 기기의 `localStorage`에만 저장됩니다.

- 라이브 주소: https://k42242835-hue.github.io/NurseSpeak/
- 저장소: `k42242835-hue/NurseSpeak` (public)
- 공유: 링크만 보내면 가족·동료도 바로 사용 가능 (진도는 기기별로 따로 저장)

## 파일 구성

```
index.html          앱 껍데기 (헤더/탭바는 app.js가 렌더)
styles.css          모바일 우선 스타일 (44px+ 터치 영역, 최대 760px 컬럼)
app.js              엔진(정규화·채점·빈칸) + 저장소 + UI (vanilla JS, 의존성 없음)
data/sentences.json 198 Day · 1,056문장 + Day 꿀팁
data/scenarios.json 임상 롤플레이 10개 시나리오 (48턴)
```

### 데이터 갱신 방법

`work/100c/data_v5.json`에서 아래 스크립트로 `data/sentences.json`을 다시 만듭니다.
(개인 전화번호·이메일 등 민감 정보는 들어가지 않습니다.)

```bash
python3 - <<'EOF'
import json
src = json.load(open('work/100c/data_v5.json'))
items = [{
    "no": x["no"], "part": x["part"], "day": x["day"], "dayTitle": x["day_title"],
    "final": x["final"], "kr": x["kr"], "note": x.get("note","") or "",
    "group": x.get("group","") or "", "kw": x.get("kw","") or "",
    "speaker": x.get("speaker","") or "", "resp": bool(x.get("resp", False)),
    "respHeader": x.get("resp_header","") or "", "tips": x.get("tips") or [],
} for x in src['items']]
days = [{"part": d["part"], "day": d["day"], "title": d["title"],
         "n": sum(1 for i in items if i["part"]==d["part"] and i["day"]==d["day"]),
         "tips": d.get("day_tips") or []} for d in src['days']]
json.dump({"version": 1, "days": days, "items": items},
          open('nursespeak/data/sentences.json','w',encoding='utf-8'),
          ensure_ascii=False, separators=(',',':'))
EOF
```

### 시나리오 추가·수정

`data/scenarios.json`의 `scenarios` 배열에 항목을 추가하면 됩니다.
각 턴은 `npc.en/kr`(상대 대사), `mission`(한국어 미션, `**강조**` 지원),
`keywords`(동의어 배열의 배열, 하나라도 포함되면 그 키워드 통과), `passAt`(통과 비율),
`model`/`modelKr`(모범 답안)으로 이루어집니다. 문장 속 `Seongje`/`성제`는 프로필 이름으로 자동 치환됩니다.

## 기능 요약

### 1. 스피킹 드릴 (4단계)
| 단계 | 표시 | 음성 | 비고 |
|---|---|---|---|
| 1단계 | 0% 빈칸 (전체 문장) | 영어 `en-US` 자동 재생 | 따라 말하기 |
| 2단계 | 약 25~30% 빈칸 (1~2개) | 한국어 뜻 `ko-KR` 안내 → 자동 마이크 대기 | 힌트 보기 토글 |
| 3단계 | 약 55~65% 빈칸 | 한국어 뜻 `ko-KR` 안내 → 자동 마이크 대기 | 힌트 보기 토글 |
| 4단계 | 100% 가림 (한국어 뜻만) | 한국어 뜻 `ko-KR` 안내 → 자동 마이크 대기 | 첫 글자 힌트 · 정답 보기 |

- 3단계 빈칸은 2단계 빈칸을 포함하도록 셔플 순서를 공유합니다(점진적 난이도).
- 2~4단계에는 작은 **🔊 영어 힌트 듣기** 버튼과 **🇰🇷 한국어 안내 ON/OFF** 토글이 있습니다.
- 마이크 채점: 단어 단위 LCS 비교, 맞은 단어 초록 / 빠진 단어 빨강, 일치율 80% 이상 통과.
  - 대소문자·구두점·괄호 `(I'm)` 선택 어구·축약형·숫자(`78` ↔ `seventy-eight`, `38.4` ↔ `thirty eight point four`)·
    임상 동의어(`BP`↔`blood pressure`, `HR`↔`heart rate`, `SpO2`↔`oxygen saturation` 등)·`/`·`=` 대안 표현을 유연하게 처리.
- **반복 횟수 자동 조정**: 8단어 이하 1회 · 9~13단어 2회 · 14단어 이상 3회 (최종 단계 통과 횟수).
  `🔁 반복 1/2` 배지 표시, 언제든 `⏭ 건너뛰기`로 다음 문장으로 이동.
- 폴백: `✅ 알아요 / 🔁 다시` 스스로 체크, `⌨️ 텍스트로 체크`(입력 채점), 선택적 `⏱ 타이머`.
- 구간 선택: Part(미숨영/100챌) · Day 목록(완료율) · 키워드 검색(한/영) · 약점·오답 · 즐겨찾기 · 이어서 하기.
- 진행 중 **Day 꿀팁 카드**(`days[].day_tips`), **표현 팁**(`items[].tips`), **상황 메모**(`note`),
  **주제 배지**(`kw`), **상대 대답 안내**(`resp`/`resp_header`)를 카드·배지로 표시.
- 상단에 현재 문장의 `day_title`·`speaker`·`note`·`group` 상황 바를 항상 표시.

### 2. 임상 시나리오 롤플레이 (10개)
의사 노티(SBAR 저혈압·산소포화도 저하·발열), 간호사 인계, 프리셉터 첫날 체크인, 통증 사정·약물 설명,
보호자 상태 설명·면회 안내, Rapid Response/CPR, 입실 환자 초기 사정, 퇴원 교육.

- 각 턴: 상대 대사(영어 + 한국어 토글, TTS 자동/수동) → 미션(한국어) + 핵심 키워드 힌트 토글 + 모범 답안 보기/듣기
  → 마이크(또는 텍스트/스스로 체크) → 핵심 키워드 포함 여부로 통과/재시도 → 다음 턴.

### 3. 이름 전환
상단 프로필(또는 설정 탭)에서 `Seongje` / `Gaeun` / 직접 입력을 고르면 문장·시나리오 속 이름이 바뀝니다.
(예: 가은 님은 `Gaeun` 선택 → `Hi, I'm Gaeun—I'll be your nurse today till 7pm.`)

## 로컬 실행

```bash
cd nursespeak
python3 -m http.server 8000
# http://localhost:8000
```

> 마이크 음성 인식(`SpeechRecognition`)은 HTTPS 또는 localhost에서만 동작합니다.
> Chrome(Android/PC)에서 가장 잘 동작하며, 지원하지 않는 브라우저에서는 텍스트·스스로 체크 폴백을 안내합니다.
