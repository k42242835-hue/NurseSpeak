#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""널스픽 '='로 묶인 문장 카드를 개별 드릴 카드로 분리한다.

nursespeak/data/sentences.json 의 final 문자열에 " = "가 들어 있는 56건을 전수 확인해
- 실제 대체 문장·표현(40건) → 카드 분리 (첫 카드는 원래 no 유지, 뒤 카드는 32b·32c…)
- 괄호 안 약어·문장 내부 동등어, 약어 목록/용어 대응(15건) → 원문 유지
- 설명문 구조 1건(#1003) → '=' 대신 한 문장으로 정리
를 적용한다. 기존 문장(분리 대상이 아닌 1,016건)의 no·id·문구는 그대로 둔다.

사용 예:
    python3 scripts/build_sentences.py   # work/100c/data_v5.json → sentences.json (원문)
    python3 scripts/split_eq_cards.py    # '=' 카드 분리 적용 (이미 분리돼 있으면 건너뜀)
"""
import copy
import json
import os
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(ROOT, 'data', 'sentences.json')

# ---------------------------------------------------------------------------
# 1) 분리 카드 정의 (원문 no → 카드 목록, 첫 카드가 원문 no 유지)
#    note: 같은 한국어 뜻을 공유하는 카드끼리 헷갈리지 않도록 넣는 원문 참조·구분 메모
#    tips: 원문 팁 대신 쓸 팁 / tips_add: 원문 팁 뒤에 덧붙일 팁
# ---------------------------------------------------------------------------
SPLIT_CARDS = {
    27: [
        dict(final="My nursing background is ____.", kr="저는 ____ 관련 경력이 있습니다."),
        dict(final="I have experience in _____.", kr="____ 경험이 있어요."),
    ],
    32: [
        dict(final="I'm not really getting it.", kr="잘 이해가 안됩니다.",
             note="원문 #32 · '=' 3개 표현 중 1번째 — 가장 무난하게 쓰는 표현"),
        dict(final="I'm not really following you.", kr="잘 이해가 안됩니다.",
             note="원문 #32 · '=' 3개 표현 중 2번째 — 상대 말의 흐름을 못 따라가겠다는 느낌"),
        dict(final="You lost me.", kr="잘 이해가 안됩니다.",
             note="원문 #32 · '=' 3개 표현 중 3번째 — 캐주얼한 '못 알아듣겠어요'"),
    ],
    41: [
        dict(final="I'm sorry, can you repeat that again (please)?", kr="다시 설명해주시겠어요?",
             note="원문 #41 · '=' 3개 표현 중 1번째 — 가장 보편적인 다시 말해 달라는 부탁"),
        dict(final="(Can) I beg your pardon?", kr="다시 설명해주시겠어요?",
             note="원문 #41 · '=' 3개 표현 중 2번째 — 조금 더 격식 있는 표현"),
        dict(final="Pardon (me)?", kr="다시 설명해주시겠어요?",
             note="원문 #41 · '=' 3개 표현 중 3번째 — 짧게 되묻는 표현"),
    ],
    78: [
        dict(final="Thanks for always looking out for me.", kr="항상 절 신경써주셔서 감사합니다.",
             note="원문 #78 · '=' 2개 표현 중 1번째 — 날 챙겨줘서 고맙다는 표현"),
        dict(final="Thanks for having my back.", kr="항상 절 신경써주셔서 감사합니다.",
             note="원문 #78 · '=' 2개 표현 중 2번째 — '내 편이 되어줘서 고마워'라는 캐주얼한 표현"),
    ],
    87: [
        dict(final="Nothing for now, thank you.", kr="지금은 없습니다, 감사합니다.",
             note="원문 #87 · '=' 2개 표현 중 1번째"),
        dict(final="I'm good for now, thank you.", kr="지금은 없습니다, 감사합니다.",
             note="원문 #87 · '=' 2개 표현 중 2번째 — '지금은 괜찮아요'라는 캐주얼한 표현"),
    ],
    99: [
        dict(final="This is John Doe. He is 57 years old.", kr="(이 분은) John Doe 이고, 57세입니다.",
             note="원문 #99 · '=' 2개 표현 중 1번째 — 말로 풀어서 소개하는 표현"),
        dict(final="John Doe, a 57-year-old male.", kr="(이 분은) John Doe 이고, 57세입니다.",
             note="원문 #99 · '=' 2개 표현 중 2번째 — 인수인계·차팅에서 쓰는 축약형"),
    ],
    146: [
        dict(final="He is cranky.", kr="이 환자는 (좀) 까다롭고 신경질적이에요."),
        dict(final="He is (a bit) cuckoo / cray / crazy / insane / nuts / wacko.", kr="(좀) 돌았어요 / 미쳤어요.",
             note="원문 #146 · '=' 2개 표현 중 2번째 — 'He is (a bit) crazy.'처럼 하나만 골라 말해도 돼요",
             tips=["cuckoo · cray · crazy · insane · nuts · wacko 는 모두 '(좀) 돌았다'는 뜻의 캐주얼한 표현이에요."]),
    ],
    254: [
        dict(final="What should I call you?", kr="어떻게 불러드릴까요?",
             note="원문 #254 · '=' 2개 표현 중 1번째 — 가장 짧고 자연스러운 질문"),
        dict(final="What name do you go by?", kr="어떻게 불러드릴까요?",
             note="원문 #254 · '=' 2개 표현 중 2번째 — go by는 '~라고 불리다'라는 뜻"),
    ],
    255: [
        dict(final="So how are we doing today?", kr="오늘 컨디션은 어떠세요?",
             note="원문 #255 · '=' 2개 표현 중 1번째 — 간호사 특유의 따뜻한 말투 (표현 팁 참고)"),
        dict(final="How are you feeling today?", kr="오늘 컨디션은 어떠세요?",
             note="원문 #255 · '=' 2개 표현 중 2번째 — 가장 표준적인 컨디션 질문"),
    ],
    257: [
        dict(final="Where does it hurt?", kr="어디가 아프세요?"),
        dict(final="Where is your pain at?", kr="통증이 어디있으세요?"),
    ],
    267: [
        dict(final="Do you have any allergies to food or medications?", kr="음식이나 약 알러지 있으신가요?",
             note="원문 #267 · '=' 2개 표현 중 1번째 — 가장 보편적인 질문"),
        dict(final="Are you allergic to any food or medications?", kr="음식이나 약 알러지 있으신가요?",
             note="원문 #267 · '=' 2개 표현 중 2번째 — allergic를 써서 묻는 표현"),
    ],
    268: [
        dict(final="What happens when you take ___?", kr="___ 복용하면 어떤 증상이 나타나시나요?"),
        dict(final="What kind of reactions do you get with ___?", kr="___에 어떤 반응이 오시나요?"),
    ],
    269: [
        dict(final="Let me sit you up.", kr="앉을 수 있게 도와드릴게요.",
             note="원문 #269 · '=' 2개 표현 중 1번째 — 짧고 구어적인 표현"),
        dict(final="Let me help you sit up.", kr="앉을 수 있게 도와드릴게요.",
             note="원문 #269 · '=' 2개 표현 중 2번째 — help를 넣어 조금 더 부드러운 표현"),
    ],
    271: [
        dict(final="Let me help you up.", kr="일어나실 수 있게 도와드릴게요.",
             note="원문 #271 · '=' 2개 표현 중 1번째 — 짧고 구어적인 표현"),
        dict(final="Let me help you get up.", kr="일어나실 수 있게 도와드릴게요.",
             note="원문 #271 · '=' 2개 표현 중 2번째 — get up을 써서 조금 더 또렷한 표현"),
    ],
    281: [
        dict(final="How are you feeling?", kr="어떠세요?"),
        dict(final="Are you okay?", kr="괜찮으세요?"),
    ],
    283: [
        dict(final="Let me check your sugar.", kr="혈당 체크하겠습니다.",
             note="원문 #283 · '=' 2개 표현 중 1번째 — 가장 보편적인 표현"),
        dict(final="Let me do fingerstick real quick.", kr="혈당 체크하겠습니다.",
             note="원문 #283 · '=' 2개 표현 중 2번째 — fingerstick은 손가락 채혈이라는 뜻"),
    ],
    286: [
        dict(final="Do you have any preference?", kr="따로 원하시는 손가락 있으신가요?",
             note="원문 #286 · '=' 2개 표현 중 1번째 — 먼저 선호를 묻는 표현"),
        dict(final="Which finger do you want me to use?", kr="따로 원하시는 손가락 있으신가요?",
             note="원문 #286 · '=' 2개 표현 중 2번째 — 어느 손가락으로 찌를지 직접 묻는 표현"),
    ],
    323: [
        dict(final="I'm checking to see how you are doing.", kr="그냥 잘 계신가 보러 왔어요.",
             note="원문 #323 · '=' 2개 표현 중 1번째 — 조금 더 정중한 표현"),
        dict(final="I'm just checking up on you.", kr="그냥 잘 계신가 보러 왔어요.",
             note="원문 #323 · '=' 2개 표현 중 2번째 — 더 짧고 캐주얼한 표현"),
    ],
    327: [
        dict(final="What's your relationship to the patient?", kr="(표준) 환자분과 관계가 어떻게 되시나요?",
             note="원문 #327 · '=' 3개 표현 중 1번째 — 가장 표준적인 표현"),
        dict(final="How are you related to the patient?", kr="(표준) 환자분과 관계가 어떻게 되시나요?",
             note="원문 #327 · '=' 3개 표현 중 2번째 — 조금 더 부드러운 질문"),
        dict(final="How are you guys related?", kr="(표준) 환자분과 관계가 어떻게 되시나요?",
             note="원문 #327 · '=' 3개 표현 중 3번째 — 가장 캐주얼한 표현"),
    ],
    334: [
        dict(final="Visiting hours are 10am to 6pm.", kr="면회시간은 오전 10시부터 오후 6시입니다.",
             note="원문 #334 · '=' 2개 표현 중 1번째 — 가장 표준적인 안내"),
        dict(final="They start at 10 and end at 6.", kr="면회시간은 오전 10시부터 오후 6시입니다.",
             note="원문 #334 · '=' 2개 표현 중 2번째 — '10시에 시작해서 6시에 끝난다'는 쉬운 풀어쓰기"),
    ],
    374: [
        dict(final="Do you take any medications regularly?", kr="꾸준히 / 매일매일 복용하는 약들 있으신가요?",
             note="원문 #374 · '=' 2개 표현 중 1번째 — 가장 보편적인 질문"),
        dict(final="What medications are you taking on a regular / daily basis?", kr="꾸준히 / 매일매일 복용하는 약들 있으신가요?",
             note="원문 #374 · '=' 2개 표현 중 2번째 — 'regular / daily basis'는 모두 '꾸준히·매일'이라는 뜻"),
    ],
    488: [
        dict(final="May I ask who's calling?", kr="저와 지금 통화하고 계시는 분은 누구실까요? (Who is this? 는 너무 직설적이고 격식없는 말투입니다.)",
             note="원문 #488 · '=' 2개 표현 중 1번째 — 가장 흔한 표현"),
        dict(final="May I ask whom I'm speaking with?", kr="저와 지금 통화하고 계시는 분은 누구실까요? (Who is this? 는 너무 직설적이고 격식없는 말투입니다.)",
             note="원문 #488 · '=' 2개 표현 중 2번째 — whom을 쓴 조금 더 격식 있는 표현"),
    ],
    489: [
        dict(final="This is she / he.", kr="네, 저 맞습니다.",
             note="내 이름을 물어보며 찾을 때 · 원문 #489 · '=' 2개 표현 중 1번째 — 여성이면 This is she, 남성이면 This is he"),
        dict(final="Yup, that's me.", kr="네, 저 맞습니다.",
             note="내 이름을 물어보며 찾을 때 · 원문 #489 · '=' 2개 표현 중 2번째 — 캐주얼하게 '네, 저예요'라고 답하는 표현"),
    ],
    491: [
        dict(final="Can I take a message?", kr="메시지 남기시겠어요?",
             note="원문 #491 · '=' 2개 표현 중 1번째 — 내가 받겠다고 먼저 제안하는 표현"),
        dict(final="Would you like to leave a message?", kr="메시지 남기시겠어요?",
             note="원문 #491 · '=' 2개 표현 중 2번째 — '메모 남기실래요?'라고 묻는 표현"),
    ],
    503: [
        dict(final="I can't really hear you. You are going in and out.",
             kr="통화상태가 좋지 않아서 잘 안들립니다. 전화가 끊어집니다."),
        dict(final="You are breaking up.", kr="전화가 끊어집니다.",
             note="원문 #503 · '=' 2개 표현 중 2번째 — '전화가 끊어집니다'만 짧게 말하는 표현"),
    ],
    504: [
        dict(final="Can you please call back?", kr="다시 전화해줄 수 있나요?"),
        dict(final="I'm gonna call you back.", kr="다시 전화하겠습니다.",
             note="원문 #504에서 나눈 3개 표현 중 2번째 — 내가 다시 걸겠다는 표현"),
        dict(final="Let me call you back.", kr="다시 전화하겠습니다.",
             note="원문 #504에서 나눈 3개 표현 중 3번째 — 같은 뜻의 더 짧은 표현"),
    ],
    505: [
        dict(final="Sorry, I'm not following you.", kr="(무슨 말인지 잘 못 알아들었을 때) 죄송합니다만 제가 이해가 잘 되질 않네요.",
             note="원문 #505 · '=' 2개 표현 중 1번째 — 조금 더 정중한 표현"),
        dict(final="You lost me.", kr="(무슨 말인지 잘 못 알아들었을 때) 죄송합니다만 제가 이해가 잘 되질 않네요.",
             note="원문 #505 · '=' 2개 표현 중 2번째 — 짧고 캐주얼한 표현 ('못 알아듣겠어요')"),
    ],
    516: [
        dict(final="What time do you think you will be here by?", kr="도착 예정 시간이 어떻게 되시죠?",
             note="원문 #516 · '=' 2개 표현 중 1번째 — 길게 풀어서 묻는 표현",
             tips=[]),
        dict(final="What's your ETA?", kr="도착 예정 시간이 어떻게 되시죠?",
             note="원문 #516 · '=' 2개 표현 중 2번째 — ETA(Estimated Time of Arrival)를 쓴 짧은 질문",
             tips_add=[]),
    ],
    526: [
        dict(final="I will walk you through it.", kr="이해 되게 설명해줄게요."),
        dict(final="I will explain everything to you.", kr="설명 다 해드릴게요."),
    ],
    559: [
        dict(final="Can you waste with me?", kr="제 마약 진통제 같이 처리해주겠어요?"),
        dict(final="Can I get a waste, please?", kr="마약 진통제 같이 처리해주실 분?",
             note="원문 #559에서 나눈 3개 표현 중 2번째 — 'waste 하나 같이 해줄 수 있어요?'라는 부탁"),
        dict(final="Can someone waste with me?", kr="마약 진통제 같이 처리해주실 분?",
             note="원문 #559에서 나눈 3개 표현 중 3번째 — '같이 waste 해줄 분?'하고 주변에 묻는 표현"),
    ],
    567: [
        dict(final="We've run out of _____.", kr="_____(약이나 물품들) 다 떨어졌네요."),
        dict(final="We don't have any more _____.", kr="더 이상 _____이 없어요."),
    ],
    570: [
        dict(final="He's got rolling veins.", kr="혈관이 (멋대로) 막 움직여요.",
             note="원문 #570 · '=' 2개 표현 중 1번째 — 가장 흔히 쓰는 표현"),
        dict(final="His veins roll.", kr="혈관이 (멋대로) 막 움직여요.",
             note="원문 #570 · '=' 2개 표현 중 2번째 — 더 짧게 말하는 표현"),
    ],
    574: [
        dict(final="Can I get a witness?", kr="(수술/시술 동의서 등 증인이 필요한 서류에) 증인으로 서명 해줄 수 있어요?",
             note="보통 의사가 간호사에게 · 원문 #574 · '=' 2개 표현 중 1번째 — 가장 흔한 표현"),
        dict(final="Can you witness for me?", kr="(수술/시술 동의서 등 증인이 필요한 서류에) 증인으로 서명 해줄 수 있어요?",
             note="보통 의사가 간호사에게 · 원문 #574 · '=' 2개 표현 중 2번째 — 동사를 써서 '증인 서줄 수 있어요?'라고 묻는 표현"),
    ],
    578: [
        dict(final="Covid is ruled out.", kr="코로나 음성입니다.",
             note="원문 #578 · '=' 3개 표현 중 1번째 — '배제됐다'는 표현"),
        dict(final="He is negative for Covid.", kr="코로나 음성입니다.",
             note="원문 #578 · '=' 3개 표현 중 2번째 — negative를 쓴 표현"),
        dict(final="He is Covid negative.", kr="코로나 음성입니다.",
             note="원문 #578 · '=' 3개 표현 중 3번째 — 가장 짧은 차팅 표현"),
    ],
    579: [
        dict(final="He is positive for Covid.", kr="코로나 양성입니다.",
             note="원문 #579 · '=' 2개 표현 중 1번째"),
        dict(final="He is Covid positive.", kr="코로나 양성입니다.",
             note="원문 #579 · '=' 2개 표현 중 2번째 — 가장 짧은 차팅 표현"),
    ],
    582: [
        dict(final="You are getting an admission.", kr="네가 새 환자 받을 차례야.",
             note="원문 #582 · '=' 2개 표현 중 1번째 — 짧고 구어적인 표현"),
        dict(final="It's your turn to get an admission.", kr="네가 새 환자 받을 차례야.",
             note="원문 #582 · '=' 2개 표현 중 2번째 — '네 차례가 됐다'는 뜻을 풀어 쓴 표현"),
    ],
    607: [
        dict(final="It is not in scope of my practice.", kr="(간호사로서) 제 실무 범위에 속하지 않습니다.",
             note="원문 #607 · '=' 2개 표현 중 1번째 — not in scope로 말하는 표현"),
        dict(final="That is out of my scope of practice.", kr="(간호사로서) 제 실무 범위에 속하지 않습니다.",
             note="원문 #607 · '=' 2개 표현 중 2번째 — out of로 부정을 나타내는 표현"),
    ],
    610: [
        dict(final="My hands are full already.", kr="이미 최대치로 일하고 있습니다 / 여기서 더 일 추가로 못해요.",
             note="원문 #610 · '=' 2개 표현 중 1번째 — '손이 벌써 꽉 찼다'는 표현"),
        dict(final="I'm at my max capacity.", kr="이미 최대치로 일하고 있습니다 / 여기서 더 일 추가로 못해요.",
             note="원문 #610 · '=' 2개 표현 중 2번째 — '한계까지 찼다'는 뜻의 표현"),
    ],
    613: [
        dict(final="She is septic.", kr="패혈증 환자입니다.",
             note="원문 #613 · '=' 2개 표현 중 1번째 — 형용사 septic을 쓴 표현"),
        dict(final="She has sepsis.", kr="패혈증 환자입니다.",
             note="원문 #613 · '=' 2개 표현 중 2번째 — 명사 sepsis를 쓴 표현"),
    ],
    1004: [
        dict(final="We're expecting.", kr="우리 아기를 기다리고 있어요.",
             kw="🤰 expecting · 임신 중",
             note="원문 #1004 · '=' 3개 표현 중 1번째 — 임신을 알릴 때 쓰는 표현",
             tips=["누군가 'expecting' 한다고 말할 때는 아기를 갖게 될 거라는 뜻, 즉 임신했다는 뜻입니다."]),
        dict(final="They're “expecting” to have a baby.", kr="그분들은 아기를 갖게 될 거예요.",
             kw="🤰 expecting · 임신 중",
             note="원문 #1004 · '=' 3개 표현 중 2번째 — 'expecting'의 뜻을 풀어 쓴 표현"),
        dict(final="They are pregnant.", kr="그분들은 임신했어요.",
             kw="🤰 expecting · 임신 중",
             note="원문 #1004 · '=' 3개 표현 중 3번째 — 가장 직접적인 표현"),
    ],
}

# 2) '='로 뜻을 풀이한 설명문 구조라 카드로 나누지 않고 한 문장으로 정리 (1건)
REWRITE_CARDS = {
    1003: dict(
        final="When somebody says they're “trying,” they mean they're trying to get pregnant.",
        kr="누군가 'trying' 한다고 말할 때는 임신을 하려고 노력 중이라는 뜻입니다.",
        kw="🤰 trying · 임신 노력 중",
    ),
}

# 3) 원문 그대로 유지하는 예외 (참고·검증용 목록)
KEEP_EXCEPTIONS = {
    121: "용어 대응(차팅 표현) — 문장이 아니라 'syncopized = had a syncopal episode'처럼 단어·구 표현을 풀어 쓴 표제어",
    169: "괄호 안 약어 설명 — 'q3 (= q3h = every three hours)'는 문장 내부 약어 풀이",
    642: "병원 부서 약어 목록 — 'ED = ER', 'Psych = Psychiatry' 등 약어와 풀이를 나열한 용어 카드",
    644: "병원 약어 목록 — '2/2 = secondary to = due to = d/t' 약어와 동의 표현을 나열한 용어 카드",
    646: "병원 약어 목록 — 'BIBA / BIBEMS = Brought In By …' 약어 풀이 카드",
    647: "병원 약어 목록 — 'BRBPR = Bright Red Blood Per Rectum' 약어 풀이 카드",
    649: "병원 약어 목록 — 'c/o = complaining of' 약어 풀이 카드",
    650: "병원 약어 목록 — 'ETOH = Alcohol' 약어 풀이 카드",
    651: "병원 약어 목록 — 'gtt = IV drip' 약어 풀이 카드",
    653: "병원 약어 목록 — 'HOH = Hard of Hearing' 약어 풀이 카드",
    655: "병원 약어 목록 — 'NBNB = Nonbloody, nonbilious' 약어 풀이 카드",
    657: "병원 약어 목록 — 'PERRL (…)' 설명과 'POC = Plan of Care' 약어 풀이 카드",
    658: "병원 약어 목록 — 'PTA = Prior To Admission' 약어 풀이 카드",
    659: "병원 약어 목록 — 's/p = Status Post' 약어 풀이 카드",
    660: "병원 약어 목록 — 'VSS = Vital Signs Stable' 약어 풀이 카드",
}
# (참고) " = "(공백 등호) 없이 괄호 안에만 '='가 있는 문장 내부 약어 설명 2건도 원문 유지:
#   256 Let me check your vitals (= vital signs) first.
#   536 "Give 1 of Epi (= Epinephrine)." → Do you mean 1ml or 1mg of epi?


def _sub_no(no, i):
    if i == 0:
        return no
    suffix = chr(ord('b') + i - 1)  # 32b, 32c, ...
    return "%s%s" % (no, suffix)


def already_split(items):
    return any(isinstance(it.get('no'), str) for it in items)


def apply_split(data):
    """data(dict)를 제자리에서 분리 적용. 이미 분리돼 있으면 False."""
    items = data['items']
    if already_split(items):
        return False
    out = []
    for it in items:
        no = it['no']
        if no in REWRITE_CARDS:
            for k, v in REWRITE_CARDS[no].items():
                it[k] = v
        if no in SPLIT_CARDS:
            cards = SPLIT_CARDS[no]
            for i, c in enumerate(cards):
                new = copy.deepcopy(it)
                new['no'] = _sub_no(no, i)
                new['final'] = c['final']
                new['kr'] = c['kr']
                if 'note' in c:
                    new['note'] = c['note']
                if 'tips' in c:
                    new['tips'] = list(c['tips'])
                if 'tips_add' in c:
                    new['tips'] = list(new.get('tips') or []) + list(c['tips_add'])
                if 'kw' in c:
                    new['kw'] = c['kw']
                out.append(new)
        else:
            out.append(it)
    data['items'] = out
    cnt = Counter((it['part'], it['day']) for it in out)
    for d in data['days']:
        d['n'] = cnt.get((d['part'], d['day']), 0)
    return True


def main():
    with open(DATA_PATH, encoding='utf-8') as f:
        data = json.load(f)
    n_before = len(data['items'])
    if not apply_split(data):
        print('[split_eq_cards] already split — nothing to do (%d items)' % n_before)
        return 0
    with open(DATA_PATH, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    n_after = len(data['items'])
    print('[split_eq_cards] split %d items -> %d items (+%d cards)'
          % (n_before, n_after, n_after - n_before))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
