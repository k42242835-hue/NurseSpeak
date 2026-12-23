#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""널스픽(NurSpeak) 신경망 음성 MP3 생성기 (edge-tts).

data/sentences.json 1,056문장(‘=’ 카드 분리 후 1,103장) → audio/en/{no}.mp3, audio/ko/{no}.mp3
+ 빈칸 문장의 랜덤 변형(variants) → audio/en/{no}_v{i}.mp3, audio/ko/{no}_v{i}.mp3

* 텍스트 규칙은 app.js의 cleanForSpeech / cleanForKoreanSpeech와 1:1로 같다.
  (자리표시자 ___ → blank / 빈칸 + 조사 교정, "/" 양쪽 다 읽기, BP 89/57 → 89 over 57)
* 음성: en-US-AvaMultilingualNeural (rate -4%), ko-KR-SunHiNeural
* 인코딩: edge-tts 기본 audio-24khz-48kbitrate-mono-mp3
* 이미 정상 크기(>1000B, MP3 헤더 OK)인 파일은 건너뛰어 중단 후 재개할 수 있다.
* 같은 텍스트(중복 문장·중복 변형)는 한 번만 합성해 복사한다.

사용 예:
    python3 scripts/gen_audio.py                      # 전부 생성/재개
    python3 scripts/gen_audio.py --lang en --only 1,2,32b
    python3 scripts/gen_audio.py --concurrency 8 --time-budget 270
"""
import argparse
import asyncio
import json
import os
import re
import shutil
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(ROOT, 'data', 'sentences.json')
AUDIO_ROOT = os.path.join(ROOT, 'audio')

EN_VOICE = 'en-US-AvaMultilingualNeural'
KO_VOICE = 'ko-KR-SunHiNeural'
EN_RATE = '-4%'      # 조금 차분하고 따뜻한 속도
KO_RATE = None       # SunHi 기본 속도
MIN_BYTES = 1000


# ---------- app.js 와 동일한 텍스트 정리 규칙 ----------
JOSA = {'를': '을', '는': '은', '가': '이', '와': '과', '로': '으로'}


def clean_for_korean_speech(raw):
    s = '' if raw is None else str(raw)
    s = re.sub(r'_{2,}(를|는|가|와|로)?',
               lambda m: '빈칸' + (JOSA[m.group(1)] if m.group(1) else ''), s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s


def _paren_sub(m):
    t = (m.group(1) or '').strip()
    if not t:
        return ' '
    if t[0] in '=~':
        return ' '
    if re.search(r'[가-힣]', t) and not re.search(r'[A-Za-z]', t):
        return ' '
    return ' ' + re.sub(r'[=~]', ' ', t) + ' '


def clean_for_speech(raw):
    s = '' if raw is None else str(raw)
    s = re.sub(r'\(([^)]*)\)', _paren_sub, s)
    s = re.sub(r'_{2,}', ' blank ', s)
    s = re.sub(r"\bblank\s+'s\b", "blank's", s)
    s = re.sub(r'\[병동\]', ' the unit ', s)
    s = re.sub(r'\[([^\]]*)\]', ' the medication ', s)
    s = re.sub(r'[~\s]*[가-힣]+(?:[~\s]*[가-힣]+)*', ' ', s)
    s = re.sub(r'\bs/he\b', lambda m: 'He or she' if m.group(0)[0] == 'S' else 'he or she', s, flags=re.I)
    s = re.sub(r'\bhim/her\b', 'him or her', s, flags=re.I)
    s = re.sub(r'(\d)\s*/\s*(\d)', r'\1 over \2', s)
    s = re.sub(r'([.?!])\s*/\s*', r'\1 ', s)
    s = re.sub(r'([.?!])\s*=\s*', r'\1 ', s)
    s = re.sub(r'\s*/\s*', ', ', s)
    s = re.sub(r'\s*[—–]\s*', ', ', s)
    s = re.sub(r'\s*=\s*', ', ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\s+([.,!?;:])', r'\1', s)
    s = re.sub(r'([.?!]),', r'\1', s)
    s = re.sub(r'[,;:]+(?=[.?!])', '', s)
    s = re.sub(r'([,;:])(?:\s*[,;:])+', r'\1', s)
    s = re.sub(r'[,;:\s]+$', '', s)
    return s


# ---------- 유효성 검사 ----------
def valid_mp3(path):
    try:
        if os.path.getsize(path) < MIN_BYTES:
            return False
        with open(path, 'rb') as f:
            b = f.read(4)
        return b[:3] == b'ID3' or (len(b) >= 2 and b[0] == 0xFF and (b[1] & 0xE0) == 0xE0)
    except OSError:
        return False


def build_jobs(items):
    """(lang, text) -> [file key, ...] 그룹 목록. 키는 '{no}' 또는 빈칸 변형 '{no}_v{i}'."""
    groups = {}
    for it in items:
        no = str(it['no'])
        en = clean_for_speech(it.get('final', ''))
        ko = clean_for_korean_speech(it.get('kr', ''))
        if en:
            groups.setdefault(('en', en), []).append(no)
        if ko:
            groups.setdefault(('ko', ko), []).append(no)
        for i, v in enumerate(it.get('variants') or []):
            key = '%s_v%d' % (no, i)
            ven = clean_for_speech(v.get('en', ''))
            vko = clean_for_korean_speech(v.get('ko', ''))
            if ven:
                groups.setdefault(('en', ven), []).append(key)
            if vko:
                groups.setdefault(('ko', vko), []).append(key)
    return groups


async def run(args):
    items = json.load(open(DATA_PATH, encoding='utf-8'))['items']
    if args.only:
        wanted = {x.strip() for x in args.only.split(',') if x.strip()}
        items = [it for it in items if str(it['no']) in wanted]
    langs = ['en', 'ko'] if args.lang == 'both' else [args.lang]
    groups = build_jobs(items)
    groups = {k: v for k, v in groups.items() if k[0] in langs}

    for lang in langs:
        os.makedirs(os.path.join(AUDIO_ROOT, lang), exist_ok=True)

    todo = []
    already = 0
    for (lang, text), keys in groups.items():
        targets = [os.path.join(AUDIO_ROOT, lang, '%s.mp3' % key) for key in keys]
        missing = [p for p in targets if not valid_mp3(p)]
        if not missing:
            already += len(targets)
            continue
        todo.append((lang, text, missing))

    total_targets = sum(len(v) for v in groups.values())
    todo_files = sum(len(j[2]) for j in todo)
    print(f'[gen_audio] targets={total_targets} already_ok={already} todo_files={todo_files} '
          f'unique_texts_todo={len(todo)}', flush=True)
    if not todo:
        return 0

    import edge_tts

    deadline = time.time() + args.time_budget if args.time_budget else None
    sem = asyncio.Semaphore(args.concurrency)
    stats = {'done': 0, 'failed': 0, 'deferred': 0, 'files': 0}
    start = time.time()

    async def synth_text(lang, text):
        voice, rate = (EN_VOICE, EN_RATE) if lang == 'en' else (KO_VOICE, KO_RATE)
        kw = {}
        if rate:
            kw['rate'] = rate
        last_err = None
        for attempt in range(args.retries):
            try:
                comm = edge_tts.Communicate(text, voice, **kw)
                tmp = os.path.join(AUDIO_ROOT, lang, f'.tmp_{os.getpid()}_{abs(hash((lang, text))) % 10**8}.mp3')
                await comm.save(tmp)
                if not valid_mp3(tmp):
                    size = os.path.getsize(tmp) if os.path.exists(tmp) else 0
                    raise RuntimeError(f'bad audio ({size}B)')
                return tmp
            except Exception as e:  # noqa: BLE001
                last_err = e
                try:
                    if os.path.exists(tmp):
                        os.remove(tmp)
                except OSError:
                    pass
                delay = min(30.0, 1.5 * (2 ** attempt)) + 0.15 * attempt
                await asyncio.sleep(delay)
        raise RuntimeError(f'retries exhausted: {last_err!r}')

    async def job(lang, text, missing):
        if deadline and time.time() > deadline:
            stats['deferred'] += len(missing)
            return
        async with sem:
            if deadline and time.time() > deadline:
                stats['deferred'] += len(missing)
                return
            try:
                tmp = await synth_text(lang, text)
            except Exception as e:  # noqa: BLE001
                stats['failed'] += len(missing)
                print(f'[FAIL] {lang} {missing}: {e!r} | text={text[:70]!r}', flush=True)
                return
            try:
                for p in missing[:-1]:
                    shutil.copyfile(tmp, p + '.part')
                    os.replace(p + '.part', p)
                os.replace(tmp, missing[-1])
            except OSError as e:
                print(f'[WRITE FAIL] {missing}: {e!r}', flush=True)
                stats['failed'] += len(missing)
                return
            stats['done'] += 1
            stats['files'] += len(missing)
            n = stats['done']
            if n % 25 == 0 or n == len(todo):
                el = time.time() - start
                rate_n = n / el if el > 0 else 0
                eta = (len(todo) - n) / rate_n if rate_n > 0 else 0
                print(f'[progress] {n}/{len(todo)} texts · files {stats["files"]}/{todo_files} · '
                      f'{el:.0f}s elapsed · ETA {eta:.0f}s', flush=True)

    await asyncio.gather(*[job(*j) for j in todo])
    print(f'[gen_audio] done_texts={stats["done"]} files_written={stats["files"]} '
          f'failed={stats["failed"]} deferred={stats["deferred"]} elapsed={time.time()-start:.0f}s', flush=True)
    return 1 if stats['failed'] else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--lang', choices=['en', 'ko', 'both'], default='both')
    ap.add_argument('--only', default='', help='쉼표로 구분한 문장 번호 (예: 1,2,3)')
    ap.add_argument('--concurrency', type=int, default=8)
    ap.add_argument('--retries', type=int, default=6)
    ap.add_argument('--time-budget', type=float, default=0, help='초. 0이면 제한 없음')
    args = ap.parse_args()
    sys.exit(asyncio.run(run(args)))


if __name__ == '__main__':
    main()
