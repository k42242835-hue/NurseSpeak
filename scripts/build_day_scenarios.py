#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""널스픽 미숨영(Part 1) Day 001~132 롤플레이 데이터 생성 스크립트.

입력:
  - data/sentences.json  (미숨영·100챌 문장, Day 제목·꿀팁)
  - scripts/day_scenarios_src/batch_*.txt  (Day별 상대방(NPC) 대사 소스)
      #D <day>|<emoji>|<npcName>|<npcRole>|<setting>
      <no>|<npc.en>|<npc.kr>

출력:
  - data/day_scenarios.json  (132개 Day별 롤플레이 시나리오)

원칙:
  - 각 턴의 model 은 sentences.json 의 final 문자열을 글자 하나까지 그대로 사용한다.
  - keywords 는 final 의 내용어(기능어 제외, /·= 대안 표기 병합)로 자동 생성한다.
  - mission 은 kr(한국어 뜻)을 바탕으로 만든다.
"""
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = Path(__file__).resolve().parent / 'day_scenarios_src'

# ---------------------------------------------------------------------------
# 주제 필터 (app.js 의 TOPIC_FILTERS 와 동일한 용어 사전)
# ---------------------------------------------------------------------------
TOPIC_FILTERS = [
    ('noti-sbar', '노티·SBAR', ['노티', 'sbar', '페이지', 'paged', 'page dr', 'page the', 'notify', 'md aware', '의사에게', '의사한테', '의사 선생님께', '의사와', 'call the doctor', 'call dr', 'let the doctor know', 'update the doctor', 'keep me posted', 'report to', 'report the', 'sbaring', '오더', 'order', 'put in an order', '처방 요청', '컨설트', 'consult']),
    ('handover', '인계', ['인계', '인수인계', 'handover', 'handoff', 'hand off', 'hand-off', 'report sheet', 'give me report', 'report on', 'report for', 'sign out', 'sign-off', 'report your patients', 'receive report', 'shift report']),
    ('med-iv', '약물·IV', ['iv', 'ivf', 'med', 'meds', 'medication', 'medicine', 'pill', 'dose', 'mg', '수액', 'bolus', 'drip', 'gtt', 'infusion', 'infuse', '투약', '처방약', 'morphine', 'norepinephrine', 'levophed', 'antibiotic', '항생제', '진통제', 'pain medicine', '약물', '약 주', '약 드', '약 먹', '약 받', '약국', '처방', 'med pass', 'syringe', '주사']),
    ('patient-pain', '환자·통증', ['통증', 'pain', '아프', '아파', '아팠', 'hurt', 'ache', 'sore', 'nausea', 'nauseous', '메스꺼', '사정', 'assessment', 'vitals', '활력징후', 'vital signs', 'dizzy', '어지러', '기침', 'cough', 'fever', '열이', '체온', '호흡', 'breath', '숨이', '숨을']),
    ('family-explain', '보호자·설명', ['보호자', 'family', '면회', 'visiting', 'daughter', 'wife', 'husband', '가족', 'guardian', '아내', '남편', '아들', '딸', '설명 드', '설명드', 'explain to', '안내해 드', '안내드', '보호자분', '면담', '퇴원 교육', '교육', '안내할게요', '말씀해 주세요']),
    ('emergency-code', '응급·Code', ['code blue', 'rapid response', 'cpr', 'code status', 'full code', 'dnr', 'dni', '응급', 'emergency', 'stat', 'arrest', 'crash cart', 'defibrillat', '수혈', 'transfusion', '출혈', 'bleeding', 'code team', 'coding', 'intubat', 'resuscitat', 'compressions']),
    ('orientation', '출근·적응', ['출근', '오리엔테이션', 'orientation', '첫날', '첫 주', '첫주', '프리셉터', 'preceptor', 'badge', '사원증', '출입증', 'clock in', 'clock out', 'shift', '동료', '매니저', 'manager', 'new nurse', 'first day', 'first week']),
    ('phone', '전화', ['전화', 'phone', 'calling', 'call back', 'speaking', 'message', 'page out', 'on the line', 'direct number']),
]

# Day별 주제(첫 항목이 대표 category). 드릴 탭 7개 주제 + 롤플레이 전용 '전화' 주제.
_C = {
    1: 'orientation', 2: 'orientation', 3: 'orientation', 4: 'orientation', 5: 'orientation', 6: 'orientation', 7: 'orientation',
    8: 'orientation', 9: 'orientation', 10: 'orientation', 11: 'orientation', 12: 'orientation', 13: 'orientation', 14: 'orientation',
    15: 'orientation', 16: 'orientation', 17: 'orientation', 18: 'handover', 19: 'emergency-code', 20: 'handover', 21: 'handover',
    22: 'handover', 23: 'handover', 24: 'handover', 25: 'handover', 26: 'handover', 27: 'handover', 28: 'handover', 29: 'handover',
    30: 'handover', 31: 'handover', 32: 'handover', 33: 'handover', 34: 'handover', 35: 'handover', 36: 'med-iv', 37: 'handover',
    38: 'handover', 39: 'med-iv', 40: 'med-iv', 41: 'handover', 42: 'handover', 43: 'handover', 44: 'handover', 45: 'patient-pain',
    46: 'patient-pain', 47: 'patient-pain', 48: 'patient-pain', 49: 'patient-pain', 50: 'patient-pain', 51: 'med-iv', 52: 'med-iv',
    53: 'med-iv', 54: 'patient-pain', 55: 'patient-pain', 56: 'family-explain', 57: 'family-explain', 58: 'family-explain',
    59: 'patient-pain', 60: 'patient-pain', 61: 'patient-pain', 62: 'patient-pain', 63: 'med-iv', 64: 'patient-pain', 65: 'patient-pain',
    66: 'patient-pain', 67: 'patient-pain', 68: 'patient-pain', 69: 'med-iv', 70: 'med-iv', 71: 'patient-pain', 72: 'patient-pain',
    73: 'patient-pain', 74: 'patient-pain', 75: 'patient-pain', 76: 'noti-sbar', 77: 'noti-sbar', 78: 'noti-sbar', 79: 'noti-sbar',
    80: 'phone', 81: 'phone', 82: 'phone', 83: 'phone', 84: 'family-explain', 85: 'phone', 86: 'emergency-code', 87: 'emergency-code',
    88: 'emergency-code', 89: 'emergency-code', 90: 'emergency-code', 91: 'handover', 92: 'patient-pain', 93: 'patient-pain',
    94: 'orientation', 95: 'orientation', 96: 'orientation', 97: 'orientation', 98: 'med-iv', 99: 'med-iv', 100: 'orientation',
    101: 'orientation', 102: 'orientation', 103: 'handover', 104: 'handover', 105: 'orientation', 106: 'orientation', 107: 'med-iv',
    108: 'patient-pain', 109: 'patient-pain', 110: 'patient-pain', 111: 'patient-pain', 112: 'phone', 113: 'patient-pain',
    114: 'patient-pain', 115: 'patient-pain', 116: 'family-explain', 117: 'med-iv', 118: 'patient-pain', 119: 'patient-pain',
    120: 'med-iv', 121: 'med-iv', 122: 'med-iv', 123: 'patient-pain', 124: 'patient-pain', 125: 'med-iv', 126: 'patient-pain',
    127: 'patient-pain', 128: 'patient-pain', 129: 'patient-pain', 130: 'patient-pain', 131: 'emergency-code', 132: 'family-explain',
}
_EXTRA = {
    12: ['orientation'], 19: ['handover'], 23: ['patient-pain'], 27: ['patient-pain'], 28: ['patient-pain'], 29: ['patient-pain'],
    30: ['patient-pain'], 31: ['patient-pain'], 35: ['med-iv', 'patient-pain'], 38: ['noti-sbar'], 39: ['handover'], 40: ['handover'],
    42: ['med-iv'], 43: ['family-explain'], 46: ['med-iv'], 50: ['med-iv'], 51: ['patient-pain'], 57: ['patient-pain'],
    58: ['patient-pain'], 61: ['family-explain'], 63: ['patient-pain'], 70: ['patient-pain'], 71: ['med-iv'], 73: ['family-explain'],
    78: ['phone'], 84: ['phone'], 91: ['med-iv'], 92: ['med-iv'], 99: ['family-explain'], 100: ['family-explain'],
    104: ['patient-pain'], 107: ['patient-pain'], 108: ['noti-sbar'], 110: ['family-explain'], 112: ['handover', 'noti-sbar'],
    113: ['med-iv'], 115: ['med-iv'], 116: ['orientation'], 117: ['patient-pain'], 122: ['patient-pain'], 123: ['med-iv'],
    124: ['med-iv'], 125: ['patient-pain'], 126: ['family-explain'], 128: ['med-iv'], 130: ['family-explain'], 131: ['patient-pain'],
    132: ['patient-pain', 'orientation'],
}
DAY_TOPICS = {d: ([_C[d]] + _EXTRA.get(d, [])) for d in _C}

# ---------------------------------------------------------------------------
# 키워드 추출 (app.js 의 normalizeTokens / isContentToken 규칙과 맞춤)
# ---------------------------------------------------------------------------
FUNCTION_WORDS = set((
    'a an the this that these those my your his her its our their some any no every each another such '
    'i you he she it we they me him us them myself yourself himself herself itself ourselves yourselves themselves '
    'who whom whose which what when where why how whatever whoever something anything nothing someone anyone everyone somebody nobody everything '
    'am is are was were be been being have has had do does did will would shall should can could may might must ought need dare '
    'let us in on at to for of with from by about as into onto over under up down out off after before between through during without within against along across around near than like per until since while if whether though although '
    'and or but so because then also too just very really quite still already even only not yes yeah okay ok please thanks thank hello hi hey oh wow well hmm uh um ah alright'
).split())
CLINICAL_SHORT = set(['iv', 'bp', 'hr', 'rr', 'ns', 'po', 'pr', 'im', 'mg', 'ml', 'ct', 'ekg', 'cr', 'bun', 'wbc', 'rbc'])

CONTRACTIONS = [
    (r"\bcan['’]t\b", 'can not'), (r'\bcannot\b', 'can not'), (r"\bwon['’]t\b", 'will not'),
    (r"\bshan['’]t\b", 'shall not'), (r"\blet['’]s\b", 'let us'), (r"\bo['’]clock\b", 'o clock'),
    (r"\bi['’]m\b", 'i am'), (r"\bi['’]ve\b", 'i have'), (r"\bi['’]ll\b", 'i will'), (r"\bi['’]d\b", 'i would'),
    (r"\b(you|we|they)['’]re\b", r'\1 are'), (r"\b(you|we|they)['’]ve\b", r'\1 have'),
    (r"\b(you|we|they)['’]ll\b", r'\1 will'), (r"\b(you|we|they)['’]d\b", r'\1 would'),
    (r"\b(he|she|it)['’]s\b", r'\1 is'), (r"\b(he|she|it)['’]ll\b", r'\1 will'), (r"\b(he|she|it)['’]d\b", r'\1 would'),
    (r"\b(that|there|what|where|who|how|here)['’]s\b", r'\1 is'),
    (r"\bisn['’]t\b", 'is not'), (r"\baren['’]t\b", 'are not'), (r"\bwasn['’]t\b", 'was not'), (r"\bweren['’]t\b", 'were not'),
    (r"\bdon['’]t\b", 'do not'), (r"\bdoesn['’]t\b", 'does not'), (r"\bdidn['’]t\b", 'did not'),
    (r"\bhasn['’]t\b", 'has not'), (r"\bhaven['’]t\b", 'have not'), (r"\bhadn['’]t\b", 'had not'),
    (r"\bshouldn['’]t\b", 'should not'), (r"\bwouldn['’]t\b", 'would not'), (r"\bcouldn['’]t\b", 'could not'),
    (r"\bmustn['’]t\b", 'must not'), (r"\bneedn['’]t\b", 'need not'), (r"\bmightn['’]t\b", 'might not'),
    (r'\bgonna\b', 'going to'), (r'\bwanna\b', 'want to'), (r'\bgotta\b', 'got to'),
    (r'\bkinda\b', 'kind of'), (r'\bsorta\b', 'sort of'), (r'\blemme\b', 'let me'), (r'\bgimme\b', 'give me'),
    (r"\by['’]all\b", 'you all'), (r"\b['’]cause\b", 'because'), (r'\bcuz\b', 'because'),
]


def is_content(w):
    if re.match(r'^\d', w):
        return True
    if re.match(r'^[a-z]+$', w):
        if w in FUNCTION_WORDS:
            return False
        if len(w) >= 3:
            return True
        return w in CLINICAL_SHORT
    return False


def split_top_level(s, sep):
    out, cur, depth = [], '', 0
    for i, c in enumerate(s):
        if c == '(':
            depth += 1
        elif c == ')' and depth > 0:
            depth -= 1
        if c == sep and depth == 0:
            if sep == '/' and not (i > 0 and re.match(r'\s', s[i - 1]) and i + 1 < len(s) and re.match(r'\s', s[i + 1])):
                cur += c
                continue
            out.append(cur)
            cur = ''
            continue
        cur += c
    out.append(cur)
    return out


def alternatives(final):
    res = []
    for p in split_top_level(final, '='):
        for q in split_top_level(p, '/'):
            t = q.strip()
            if t:
                res.append(t)
    return res or [final.strip()]


def content_words(alt):
    t = re.sub(r'\([^)]*\)', ' ', alt)
    t = t.replace('’', "'")
    for pat, rep in CONTRACTIONS:
        t = re.sub(pat, rep, t, flags=re.I)
    t = t.lower().replace("'", '')
    t = re.sub(r'_+', ' ', t)
    t = re.sub(r'[-–—]', ' ', t)
    toks = re.findall(r'[a-z]+|\d+(?:\.\d+)?', t)
    return [w for w in toks if is_content(w)]


def build_keywords(final):
    alts = alternatives(final)
    cw_lists = [content_words(a) for a in alts]
    if not any(cw_lists):
        # 내용어가 없는 짧은 문장(예: "She's with it." / "Do you need anything?")은 문장 전체를 하나의 키워드로
        return [[a.strip()] for a in alts[:3]]
    base_idx = max(range(len(alts)), key=lambda i: len(cw_lists[i]))
    base = cw_lists[base_idx]
    groups = [[w] for w in base]
    for k, cw in enumerate(cw_lists):
        if k == base_idx or not cw:
            continue
        n, m = len(base), len(cw)
        for j, w in enumerate(cw):
            gi = int(round(j * (n - 1) / (m - 1))) if m > 1 else 0
            gi = max(0, min(n - 1, gi))
            if w not in groups[gi]:
                groups[gi].append(w)
    # 같은 그룹 중복 제거
    seen, uniq = set(), []
    for g in groups:
        key = tuple(g)
        if key not in seen:
            seen.add(key)
            uniq.append(g)
    groups = uniq
    if len(groups) > 8:
        def score(i):
            g = groups[i]
            has_digit = any(ch.isdigit() for ch in g[0])
            max_len = max(len(x) for x in g)
            return (0 if has_digit else 1, -max_len, i)
        ordered = sorted(range(len(groups)), key=score)
        keep, digits = [], 0
        for i in ordered:
            is_digit = any(ch.isdigit() for ch in groups[i][0])
            if is_digit and digits >= 4:
                continue  # 숫자 그룹은 최대 4개까지만 (수치 + 핵심 단어 균형)
            keep.append(i)
            if is_digit:
                digits += 1
            if len(keep) == 8:
                break
        for i in ordered:
            if len(keep) >= 8:
                break
            if i not in keep:
                keep.append(i)
        keep.sort()
        groups = [groups[i] for i in keep]
    return groups


def pass_at_for(groups):
    n = len(groups)
    return 0.5 if n <= 4 else 0.55


def build_mission(item):
    kr = (item.get('kr') or '').strip()
    final = item.get('final') or ''
    group = (item.get('group') or '').strip()
    parts = []
    if item.get('resp'):
        parts.append('🎧 원문에선 상대가 건넨 말이에요. 듣고 그대로 따라 말해 보세요.')
        if kr:
            parts.append('**%s**' % kr)
        return '\n'.join(parts)
    if not kr:
        if item['no'] == 197:
            return '병원 식이 종류(diet type)를 영어로 나열해 보세요.\n**NPO, Clear liquids, Full liquids, Regular, Low-fiber, Diabetic, Cardiac**'
        return '문장을 그대로 말해 보세요.'
    if group:
        parts.append('상황: %s' % group)
    parts.append('**%s**' % kr)
    parts.append('→ 이렇게 물어보세요.' if '?' in final else '→ 이 뜻을 영어로 말해 보세요.')
    return '\n'.join(parts)


def match_topics(hay):
    matched = []
    for tid, label, terms in TOPIC_FILTERS:
        hit = 0
        for term in terms:
            if re.match(r"^[A-Za-z0-9 .'\-]+$", term):
                if re.search(r'(^|[^A-Za-z])' + re.escape(term) + r'($|[^A-Za-z])', hay, re.I):
                    hit += 1
            elif term.lower() in hay.lower():
                hit += 1
        if hit:
            matched.append((tid, label, hit))
    return matched


def main():
    data = json.loads((ROOT / 'data' / 'sentences.json').read_text(encoding='utf-8'))
    items = [it for it in data['items'] if it['part'] == 1]
    days = [d for d in data['days'] if d['part'] == 1]
    by_day = {}
    for it in items:
        by_day.setdefault(it['day'], []).append(it)

    meta, npc = {}, {}
    for f in sorted(SRC_DIR.glob('batch_*.txt')):
        for ln, raw in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            line = raw.rstrip('\n')
            if not line.strip() or line.lstrip().startswith('//'):
                continue
            if line.startswith('#D'):
                p = [x.strip() for x in line[2:].split('|', 4)]
                if len(p) != 5:
                    raise SystemExit('bad #D line %s:%d: %r' % (f.name, ln, raw))
                day = int(p[0])
                if day in meta:
                    raise SystemExit('duplicate day meta %d' % day)
                meta[day] = {'emoji': p[1], 'npcName': p[2], 'npcRole': p[3], 'setting': p[4]}
            else:
                p = line.split('|', 2)
                if len(p) != 3:
                    raise SystemExit('bad npc line %s:%d: %r' % (f.name, ln, raw))
                no = int(p[0])
                if no in npc:
                    raise SystemExit('duplicate npc no %d' % no)
                npc[no] = {'en': p[1].strip(), 'kr': p[2].strip()}

    # ── 검증 ──────────────────────────────────────────────────────────────
    missing_days = [d['day'] for d in days if d['day'] not in meta]
    if missing_days:
        raise SystemExit('missing day meta: %s' % missing_days)
    missing_npc = [it['no'] for it in items if it['no'] not in npc]
    if missing_npc:
        raise SystemExit('missing npc for nos: %s' % missing_npc[:20])
    empty = [no for no, v in npc.items() if not v['en'] or not v['kr']]
    if empty:
        raise SystemExit('empty npc text: %s' % empty[:20])
    extra_npc = [no for no in npc if no not in {it['no'] for it in items}]
    if extra_npc:
        raise SystemExit('extra npc nos: %s' % extra_npc[:20])

    scenarios = []
    topic_day_counts = {tid: 0 for tid, _, _ in TOPIC_FILTERS}
    labels = {tid: label for tid, label, _ in TOPIC_FILTERS}
    unmatched_days = []
    for d in days:
        day = d['day']
        its = sorted(by_day.get(day, []), key=lambda x: x['no'])
        m = meta[day]
        # 주제 매칭: Day의 문장들 기준
        topic_hits = {tid: 0 for tid, _, _ in TOPIC_FILTERS}
        labels = {tid: label for tid, label, _ in TOPIC_FILTERS}
        for it in its:
            hay = '%s || %s || %s || %s || %s || %s || %s' % (
                d.get('title', ''), it.get('kw', ''), it.get('note', ''), it.get('group', ''),
                it.get('speaker', ''), it.get('final', ''), it.get('kr', ''))
            for tid, label, hit in match_topics(hay):
                topic_hits[tid] += hit
        topics = DAY_TOPICS.get(day) or (['phone'] if topic_hits['phone'] > 0 else [])
        if not topics:
            unmatched_days.append(day)
            topics = ['orientation']
        primary = topics[0]
        for t in topics:
            topic_day_counts[t] += 1
        turns = []
        for it in its:
            n = npc[it['no']]
            kws = build_keywords(it['final'])
            if it['no'] in (350, 351):
                # "... one, two, three"처럼 숫자 단어가 연달아 오면 normalizeTokens 가 하나로 합쳐져
                # ('three one two three' -> '9', 'one two three' -> '6' 등) 숫자 키워드가 어긋난다.
                kws = [['going'], ['do'], ['three', 'three one two three', 'one two three', 'two three', 'nine', 'six', 'five', '9', '6', '5']]
            tip = ''
            if it.get('tips'):
                tip = it['tips'][0].strip()
                if len(tip) > 150:
                    tip = tip[:149].rstrip() + '…'
            turns.append({
                'no': it['no'],
                'npc': {'en': n['en'], 'kr': n['kr']},
                'mission': build_mission(it),
                'tip': tip,
                'keywords': kws,
                'passAt': pass_at_for(kws),
                'model': it['final'],
                'modelKr': it['kr'],
            })
        scenarios.append({
            'id': 'day-%03d' % day,
            'kind': 'day',
            'part': 1,
            'day': day,
            'emoji': m['emoji'],
            'category': labels[primary],
            'topics': topics,
            'title': 'Day %03d · %s' % (day, d['title']),
            'dayTitle': d['title'],
            'subtitle': '미숨영 원문 %d문장' % len(turns),
            'npcName': m['npcName'],
            'npcRole': m['npcRole'],
            'setting': m['setting'],
            'turns': turns,
        })

    out = {'version': 1, 'source': 'sentences.json Part 1 (미숨영) Day 001~132', 'scenarios': scenarios}
    (ROOT / 'data' / 'day_scenarios.json').write_text(
        json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    print('days:', len(scenarios), 'turns:', sum(len(s['turns']) for s in scenarios))
    print('unmatched days (fallback -> orientation):', unmatched_days)
    print('topic day counts:', topic_day_counts)
    print('size bytes:', (ROOT / 'data' / 'day_scenarios.json').stat().st_size)


if __name__ == '__main__':
    main()
