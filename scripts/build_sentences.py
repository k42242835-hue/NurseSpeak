#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""work/100c/data_v5.json(최종 검증본) -> nursespeak/data/sentences.json"""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT.parent / 'work' / '100c' / 'data_v5.json'

def main():
    d = json.loads(DATA.read_text(encoding='utf-8'))
    out = {
        'version': 1,
        'parts': [
            {'id': 1, 'name': '미숨영', 'short': '미숨영'},
            {'id': 2, 'name': '100일 챌린지', 'short': '100챌'},
        ],
        'days': [
            {'part': x['part'], 'day': x['day'], 'title': x['title'], 'n': x['n'], 'tips': x.get('day_tips', [])}
            for x in d['days']
        ],
        'items': [
            {
                'no': it['no'], 'part': it['part'], 'day': it['day'], 'dayTitle': it['day_title'],
                'final': it['final'], 'kr': it['kr'], 'note': it.get('note', ''), 'group': it.get('group', ''),
                'kw': it.get('kw', ''), 'speaker': it.get('speaker', ''), 'resp': it.get('resp', False),
                'respHeader': it.get('resp_header', ''), 'tips': it.get('tips', []),
            }
            for it in d['items']
        ],
    }
    (ROOT / 'data' / 'sentences.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('sentences.json:', len(out['days']), 'days,', len(out['items']), 'items,', (ROOT / 'data' / 'sentences.json').stat().st_size, 'bytes')

if __name__ == '__main__':
    main()
