'use strict';
/* =========================================================================
   NurseSpeak · 간호사 영어 스피킹 드릴
   - Engine  : 문장 정규화 · 3단계 채점 · 빈칸 생성 (순수 함수)
   - Store   : localStorage (기기별 저장)
   - UI      : vanilla JS 렌더 + 이벤트 위임
   ========================================================================= */

const PASS_RATE = 80;
const MAX_STAGES = 5; // 단어 수에 따라 2~5단계로 자동 조절 (1~2어:2 · 3~9어:3 · 10~13어:4 · ≥14어:5)
const DATA_VERSION = 5;
const STORE_KEY = 'nursespeak_v1';

/* =========================================================================
   1. ENGINE (pure)
   ========================================================================= */

/* ---------- seeded RNG ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ---------- contractions ---------- */
const CONTRACTIONS = [
  [/\bcan['’]t\b/gi, 'can not'], [/\bcannot\b/gi, 'can not'], [/\bwon['’]t\b/gi, 'will not'],
  [/\bshan['’]t\b/gi, 'shall not'], [/\blet['’]s\b/gi, 'let us'],
  [/\bo['’]clock\b/gi, 'o clock'],
  [/\bi['’]m\b/gi, 'i am'], [/\bi['’]ve\b/gi, 'i have'], [/\bi['’]ll\b/gi, 'i will'], [/\bi['’]d\b/gi, 'i would'],
  [/\b(you|we|they)['’]re\b/gi, '$1 are'], [/\b(you|we|they)['’]ve\b/gi, '$1 have'],
  [/\b(you|we|they)['’]ll\b/gi, '$1 will'], [/\b(you|we|they)['’]d\b/gi, '$1 would'],
  [/\b(he|she|it)['’]s\b/gi, '$1 is'], [/\b(he|she|it)['’]ll\b/gi, '$1 will'], [/\b(he|she|it)['’]d\b/gi, '$1 would'],
  [/\b(that|there|what|where|who|how|here)['’]s\b/gi, '$1 is'],
  [/\bisn['’]t\b/gi, 'is not'], [/\baren['’]t\b/gi, 'are not'], [/\bwasn['’]t\b/gi, 'was not'], [/\bweren['’]t\b/gi, 'were not'],
  [/\bdon['’]t\b/gi, 'do not'], [/\bdoesn['’]t\b/gi, 'does not'], [/\bdidn['’]t\b/gi, 'did not'],
  [/\bhasn['’]t\b/gi, 'has not'], [/\bhaven['’]t\b/gi, 'have not'], [/\bhadn['’]t\b/gi, 'had not'],
  [/\bshouldn['’]t\b/gi, 'should not'], [/\bwouldn['’]t\b/gi, 'would not'], [/\bcouldn['’]t\b/gi, 'could not'],
  [/\bmustn['’]t\b/gi, 'must not'], [/\bneedn['’]t\b/gi, 'need not'], [/\bmightn['’]t\b/gi, 'might not'],
  [/\bgonna\b/gi, 'going to'], [/\bwanna\b/gi, 'want to'], [/\bgotta\b/gi, 'got to'],
  [/\bkinda\b/gi, 'kind of'], [/\bsorta\b/gi, 'sort of'], [/\blemme\b/gi, 'let me'], [/\bgimme\b/gi, 'give me'],
  [/\by['’]all\b/gi, 'you all'], [/\b['’]cause\b/gi, 'because'], [/\bcuz\b/gi, 'because']
];

/* ---------- number words -> digits ---------- */
const NUM_SMALL = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const NUM_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

function collapseNumbers(toks) {
  const out = [];
  let i = 0;
  const isNumWord = (w) => (w in NUM_SMALL) || (w in NUM_TENS) || w === 'hundred' || w === 'thousand';
  while (i < toks.length) {
    if (isNumWord(toks[i])) {
      let total = 0, current = 0, consumed = false, dec = null;
      let j = i;
      while (j < toks.length) {
        const t = toks[j];
        if (t in NUM_SMALL) { current += NUM_SMALL[t]; consumed = true; j++; }
        else if (t in NUM_TENS) { current += NUM_TENS[t]; consumed = true; j++; }
        else if (t === 'hundred') { current = (current || 1) * 100; consumed = true; j++; }
        else if (t === 'thousand') { total += (current || 1) * 1000; current = 0; consumed = true; j++; }
        else break;
      }
      if (consumed && j < toks.length && toks[j] === 'point' && j + 1 < toks.length && (toks[j + 1] in NUM_SMALL)) {
        j++; dec = '';
        while (j < toks.length && ((toks[j] in NUM_SMALL) || toks[j] === 'oh' || toks[j] === 'o')) {
          dec += (toks[j] === 'oh' || toks[j] === 'o') ? '0' : String(NUM_SMALL[toks[j]]);
          j++;
        }
      }
      if (consumed) { out.push(String(total + current) + (dec ? '.' + dec : '')); i = j; continue; }
    }
    out.push(toks[i]); i++;
  }
  return out;
}

/* ---------- normalized clinical synonyms (both target & spoken) ---------- */
const TOKEN_SYNONYMS = {
  bp: ['blood', 'pressure'], hr: ['heart', 'rate'], rr: ['respiratory', 'rate'],
  temp: ['temperature'], med: ['medication'], meds: ['medications'],
  sat: ['saturation'], sats: ['saturation'],
  hgb: ['hemoglobin'], hb: ['hemoglobin'],
  spo2: ['oxygen', 'saturation'], o2: ['oxygen']
};
function expandSynonyms(toks) {
  const out = [];
  for (const t of toks) {
    const syn = TOKEN_SYNONYMS[t];
    if (syn) { for (const s of syn) out.push(s); } else out.push(t);
  }
  return out;
}

/* ---------- normalize text -> tokens ---------- */
function normalizeTokens(text, opts) {
  if (text == null) return [];
  let s = String(text);
  s = s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  s = s.replace(/\bx[-\s]?ray\b/gi, 'xray'); // keep x-ray as one token (not a wildcard "x")
  for (const [re, rep] of CONTRACTIONS) s = s.replace(re, rep);
  s = s.toLowerCase();
  s = s.replace(/[’']/g, ''); // patient's -> patients
  s = s.replace(/_+/g, ' blankplaceholder ');
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1');
  s = s.replace(/[-–—]/g, ' ');
  const toks = s.match(/[a-z]+|\d+(?:\.\d+)?/g) || [];
  const nums = collapseNumbers(toks);
  return (opts && opts.raw) ? nums : expandSynonyms(nums);
}

/* ---------- token similarity ---------- */
function withinOneEdit(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (la > lb) i++;
    else if (lb > la) j++;
    else { i++; j++; }
  }
  if (i < la || j < lb) diff++;
  return diff <= 1;
}

function tokMatch(t, s) {
  if (t === s) return true;
  if (t.length >= 3 && s.length >= 3 && /^[a-z]+$/.test(t) && /^[a-z]+$/.test(s)) {
    if (t + 's' === s || s + 's' === t) return true;
    if (t + 'es' === s || s + 'es' === t) return true;
    if (withinOneEdit(t, s)) return true;
  }
  return false;
}

/* ---------- alternative splitting (=,  / ) ---------- */
function splitTopLevel(str, sepChar) {
  const out = []; let depth = 0, cur = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '(') depth++;
    else if (c === ')' && depth > 0) depth--;
    if (c === sepChar && depth === 0) {
      if (sepChar === '/' && !(/\s/.test(str[i - 1] || '') && /\s/.test(str[i + 1] || ''))) { cur += c; continue; }
      out.push(cur); cur = ''; continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

function getAlternatives(raw) {
  const str = String(raw == null ? '' : raw);
  const first = splitTopLevel(str, '=');
  const alts = [];
  for (const p of first) {
    const sl = splitTopLevel(p, '/');
    for (const q of sl) { const t = q.trim(); if (t) alts.push(t); }
  }
  return alts.length ? alts : [str.trim()];
}

/* 채점용 대안 확장: 문장 중간의 소문자 / 대안(e.g. "my fit test / drug screen")을
   앞 구절과 합친 형태도 만들어 준다 ("I'm here for my drug screen").
   또 여러 대안(문장 대안 · 단어/구문 대안)을 이어서 모두 말한 경우("Where do I clock in?
   Where's the time clock?" / "my fit test drug screen")도 여분 단어로 처리하지 않도록
   순서대로 이어 붙인 조합 대안을 함께 넣는다. */
function getGradedAlternatives(raw) {
  const base = getAlternatives(raw);
  const out = base.slice();
  const str = String(raw == null ? '' : raw);
  const eqParts = splitTopLevel(str, '=');
  for (const eq of eqParts) {
    const sl = splitTopLevel(eq, '/').map(s => s.trim()).filter(Boolean);
    if (sl.length < 2) continue;
    for (let i = 1; i < sl.length; i++) {
      const right = sl[i];
      if (!/^[a-z0-9(]/.test(right)) continue; // 대문자로 시작하는 문장 대안은 이미 base에 있음
      const leftWords = sl[i - 1].split(/\s+/).filter(Boolean);
      const maxN = Math.min(4, leftWords.length - 1);
      for (let n = 1; n <= maxN; n++) {
        const prefix = leftWords.slice(0, leftWords.length - n).join(' ');
        if (!prefix) continue;
        const merged = (prefix + ' ' + right).replace(/\s+/g, ' ').trim();
        if (out.indexOf(merged) < 0) out.push(merged);
      }
    }
  }
  // 대안이 5개 이상이면 조합이 너무 많아지므로 2~4개일 때만 이어 말한 조합을 만든다.
  if (base.length >= 2 && base.length <= 4) {
    const n = base.length;
    for (let mask = 1; mask < (1 << n); mask++) {
      let cnt = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) cnt++;
      if (cnt < 2) continue;
      const parts = [];
      for (let i = 0; i < n; i++) if (mask & (1 << i)) parts.push(base[i]);
      const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined && out.indexOf(joined) < 0) out.push(joined);
    }
  }
  return out;
}

/* ---------- parse alternative display into chunks + normalized tokens ---------- */
function parseDisplay(alt) {
  const str = String(alt == null ? '' : alt).replace(/\s+/g, ' ').trim();
  const optSpans = [];
  let depth = 0, start = -1;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '(') { if (depth === 0) start = i; depth++; }
    else if (str[i] === ')' && depth > 0) { depth--; if (depth === 0 && start >= 0) { optSpans.push([start, i]); start = -1; } }
  }
  const chunks = [];
  const tokens = [];
  // em/en 대시는 앞 단어에 붙인 채로 토막내 시선 처리·빈칸 단위를 더 촘촘하게
  const re = /[^\s—–]+[—–]?/g; let m;
  while ((m = re.exec(str))) {
    const raw = m[0]; const s0 = m.index;
    const optional = optSpans.some(([a, b]) => s0 >= a && s0 <= b);
    const text = raw.replace(/[()]/g, '');
    if (!text) continue;
    const isWild = /_/.test(raw) || /^x[.,!?;:'"]*$/i.test(text);
    const ck = { text, raw, optional, wildcard: isWild, tStart: tokens.length, tEnd: tokens.length };
    if (isWild) {
      tokens.push({ w: '__wild__', optional, wildcard: true, chunk: chunks.length });
      ck.tEnd = tokens.length;
    } else {
      const ws = normalizeTokens(text);
      for (const w of ws) tokens.push({ w, optional, wildcard: (w === 'x' || w === 'blankplaceholder'), chunk: chunks.length });
      ck.tEnd = tokens.length;
    }
    chunks.push(ck);
  }
  return { str, chunks, tokens };
}

/* ---------- LCS alignment ---------- */
function alignTokens(targetTokens, spoken) {
  const n = targetTokens.length, m = spoken.length;
  const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      let best = dp[i + 1][j] > dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      const t = targetTokens[i];
      const match = t.wildcard ? true : tokMatch(t.w, spoken[j]);
      if (match) { const v = 1 + dp[i + 1][j + 1]; if (v > best) best = v; }
      dp[i][j] = best;
    }
  }
  const matched = new Array(n).fill(false);
  const matchedSpoken = new Array(m).fill(false);
  let i = 0, j = 0;
  while (i < n && j < m) {
    const t = targetTokens[i];
    const match = t.wildcard ? true : tokMatch(t.w, spoken[j]);
    if (match && dp[i][j] === 1 + dp[i + 1][j + 1]) { matched[i] = true; matchedSpoken[j] = true; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return { matched, matchedSpoken };
}

/* 원문(대안 전체) 토큰에 변형(variant, 채점에 쓰인 대안) 토큰을 대응시킨다.
   같은 단어가 여러 대안에 반복돼도(예: Where ... / Where's ...) 지금 이어지는 위치를
   우선하도록 '연속 보너스'가 가장 큰 대응을 고른다. */
function mapVariantTokensToFull(vToks, fToks) {
  const n = vToks.length, m = fToks.length;
  const map = new Array(n).fill(-1);
  if (!n || !m) return map;
  const NEG = -1e9;
  const dp = [], back = [];
  for (let i = 0; i < n; i++) { dp.push(new Array(m).fill(NEG)); back.push(new Array(m).fill(-1)); }
  for (let i = 0; i < n; i++) {
    const vt = vToks[i];
    if (vt.wildcard) continue;
    for (let j = 0; j < m; j++) {
      const ft = fToks[j];
      if (ft.wildcard || ft.w !== vt.w) continue;
      if (i === 0) { dp[i][j] = 1; continue; }
      let best = NEG, bestK = -1;
      for (let k = 0; k < j; k++) {
        if (dp[i - 1][k] <= NEG / 2) continue;
        const sc = dp[i - 1][k] + (k === j - 1 ? 2 : 0);
        if (sc > best) { best = sc; bestK = k; }
      }
      if (bestK >= 0) { dp[i][j] = best + 1; back[i][j] = bestK; }
    }
  }
  // 마지막 비-wildcard 변형 토큰에서 최고 점수 위치를 찾고 역추적
  let lastI = n - 1;
  while (lastI >= 0 && vToks[lastI].wildcard) lastI--;
  if (lastI < 0) return map;
  let endJ = -1, endScore = NEG;
  for (let j = 0; j < m; j++) { const sc = dp[lastI][j]; if (sc > endScore) { endScore = sc; endJ = j; } }
  if (endJ < 0 || endScore <= NEG / 2) return map;
  let i = lastI, j = endJ;
  while (i >= 0) {
    if (vToks[i].wildcard) { i--; continue; }
    map[i] = j;
    j = back[i][j];
    i--;
  }
  return map;
}

/* 채점 결과 화면용: 원문 전체(대안 포함)를 청크별 상태로 계산한다.
   ok = 말한 대안에서 맞게 말한 부분 / miss = 말했는데 틀린 부분
   alt = 말하지 않은 다른 대안(중립) / opt = 괄호 선택어 / sep = " / " " = " 구분자 */
function buildGradeDisplay(rawTarget, variantParsed, variantAlign) {
  const fullParsed = parseDisplay(rawTarget);
  const status = fullParsed.chunks.map(() => '');
  if (!variantParsed || !variantAlign) return { parsed: fullParsed, status };
  const fToks = fullParsed.tokens;
  const map = mapVariantTokensToFull(variantParsed.tokens, fToks);
  const active = new Array(fToks.length).fill(false);
  const matched = new Array(fToks.length).fill(false);
  for (let i = 0; i < variantParsed.tokens.length; i++) {
    const fi = map[i];
    if (fi < 0) continue;
    active[fi] = true;
    if (variantAlign.matched && variantAlign.matched[i]) matched[fi] = true;
  }
  fullParsed.chunks.forEach((ck, ci) => {
    const idxs = [];
    for (let i = ck.tStart; i < ck.tEnd; i++) idxs.push(i);
    if (!idxs.length) { status[ci] = 'sep'; return; }
    if (ck.wildcard || idxs.every(i => fToks[i].wildcard)) { status[ci] = 'wild'; return; }
    const req = idxs.filter(i => !fToks[i].optional && !fToks[i].wildcard);
    if (!req.length) {
      const optToks = idxs.filter(i => !fToks[i].wildcard);
      const actOpt = optToks.filter(i => active[i]);
      status[ci] = (actOpt.length && actOpt.every(i => matched[i])) ? 'ok' : 'opt';
      return;
    }
    const act = req.filter(i => active[i]);
    if (!act.length) { status[ci] = 'alt'; return; }
    status[ci] = act.some(i => !matched[i]) ? 'miss' : 'ok';
  });
  return { parsed: fullParsed, status };
}

/* 후보 대안 선택: 통과하는 대안을 우선하되, 통과하는 대안이 여러 개면
   말한 단어를 더 많이 설명하는(여분 단어가 적은) 대안을 고른다.
   예) "where do I clock in where's the time clock" → 앞문장 100% 대신 두 문장 조합 대안(10/10).
       두 문장을 말하다가 한 단어가 빠져도 조합 대안이 이겨 빨간 단어로 표시된다. */
function betterGradedCandidate(cand, best) {
  const thr = PASS_RATE / 100 - 1e-9;
  const cp = cand.ratio >= thr, bp = best.ratio >= thr;
  if (cp !== bp) return cp;
  if (cp) {
    if (cand.matchedReq !== best.matchedReq) return cand.matchedReq > best.matchedReq;
    return cand.ratio > best.ratio + 1e-9;
  }
  if (cand.ratio > best.ratio + 1e-9) return true;
  if (best.ratio > cand.ratio + 1e-9) return false;
  return cand.matchedReq > best.matchedReq;
}

/* ---------- grade a drill sentence ---------- */
function gradeDrill(rawTarget, spokenText) {
  const spoken = normalizeTokens(spokenText || '');
  const alts = getGradedAlternatives(rawTarget);
  let best = null;
  for (const alt of alts) {
    const parsed = parseDisplay(alt);
    const reqIdx = [];
    parsed.tokens.forEach((t, idx) => { if (!t.optional && !t.wildcard) reqIdx.push(idx); });
    if (!reqIdx.length) continue;
    const al = alignTokens(parsed.tokens, spoken);
    let matchedReq = 0;
    for (const idx of reqIdx) if (al.matched[idx]) matchedReq++;
    const ratio = matchedReq / reqIdx.length;
    const cand = { alt, parsed, align: al, matchedReq, reqCount: reqIdx.length, ratio };
    if (!best || betterGradedCandidate(cand, best)) best = cand;
  }
  if (!best) {
    const parsed = parseDisplay(rawTarget);
    const al = alignTokens(parsed.tokens, spoken);
    return { ratio: 0, exactRatio: 0, pass: false, alt: String(rawTarget), parsed, align: al, display: buildGradeDisplay(rawTarget, parsed, al), spoken, extra: spoken, matchedReq: 0, reqCount: 0 };
  }
  const extra = spoken.filter((_, j) => !best.align.matchedSpoken[j]);
  const exactRatio = best.ratio;
  return {
    ratio: Math.round(exactRatio * 100), exactRatio, pass: exactRatio >= PASS_RATE / 100 - 1e-9,
    alt: best.alt, parsed: best.parsed, align: best.align, display: buildGradeDisplay(rawTarget, best.parsed, best.align), spoken, extra,
    matchedReq: best.matchedReq, reqCount: best.reqCount
  };
}

/* ---------- content words / blanks ---------- */
const FUNCTION_WORDS = new Set((
  'a an the this that these those my your his her its our their some any no every each another such ' +
  'i you he she it we they me him us them myself yourself himself herself itself ourselves yourselves themselves ' +
  'who whom whose which what when where why how whatever whoever something anything nothing someone anyone everyone somebody nobody everything ' +
  'am is are was were be been being have has had do does did will would shall should can could may might must ought need dare ' +
  'let us in on at to for of with from by about as into onto over under up down out off after before between through during without within against along across around near than like per until since while if whether though although ' +
  'and or but so because then also too just very really quite still already even only not yes yeah okay ok please thanks thank hello hi hey oh wow well hmm uh um ah alright'
).split(' '));
const CLINICAL_SHORT = new Set(['iv', 'bp', 'hr', 'rr', 'ns', 'po', 'pr', 'im', 'mg', 'ml', 'ct', 'ekg', 'cr', 'bun', 'wbc', 'rbc']);

function isContentToken(w) {
  if (/^\d/.test(w)) return true;
  if (/^[a-z]+$/.test(w)) {
    if (FUNCTION_WORDS.has(w)) return false;
    if (w.length >= 3) return true;
    return CLINICAL_SHORT.has(w);
  }
  return false;
}

function isContentChunk(ck, tokens) {
  if (ck.optional || ck.wildcard) return false;
  const ts = tokens.slice(ck.tStart, ck.tEnd);
  if (!ts.length) return false;
  return ts.some(t => !t.wildcard && isContentToken(t.w));
}

/* ---------- 빈칸 마스킹: 의미 핵심 구문(청크) 단위로 연속 가림 ---------- */
const QUESTION_WORDS = new Set(['where', 'when', 'what', 'why', 'who', 'whom', 'whose', 'which', 'how']);
const AUX_CUES = new Set(['do', 'does', 'did', 'is', 'are', 'am', 'was', 'were', 'can', 'could', 'would', 'will', 'should', 'may', 'might', 'shall', 'have', 'has', 'had']);
const CLAUSE_BREAK_BEFORE = new Set(['and', 'but', 'or', 'because', 'so', 'then', 'if', 'while', 'until', 'unless', 'although', 'though']);
const PREP_BREAK_BEFORE = new Set(['to', 'for', 'with', 'of', 'in', 'on', 'at', 'from', 'by', 'about', 'into', 'onto', 'over', 'under', 'after', 'before', 'between', 'through', 'during', 'without', 'within', 'against', 'along', 'across', 'around', 'near', 'like', 'per', 'than']);

/* 문장 앞쪽의 도입부·인사말·호칭(Excuse me, / Hi, / Sorry, / Actually, / By the way, / Dr. Kim,)을 찾아
   초반 단계에서는 뼈대로 남긴다. */
function openerChunkCount(parsed) {
  const chunks = parsed.chunks || [];
  const GREET = /^(excuse me|hi|hello|hey|sorry|actually|by the way|good morning|good afternoon|good evening|well|okay|ok|yes|yeah|oh|um|uh|alright|right|so|and|thanks|thank you)$/;
  const TITLE = /^(dr|doctor|mr|mrs|ms|miss|nurse)\.?\s+([a-z]+)$/;
  const norm = (s) => s.replace(/[()]/g, '').replace(/[,.;:!?—–"'“”]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  let best = 0;
  const maxK = Math.min(chunks.length - 1, 4);
  for (let k = 1; k <= maxK; k++) {
    const t = norm(chunks.slice(0, k).map(c => c.text).join(' '));
    if (!t) continue;
    const tm = t.match(TITLE);
    // 'Nurse in Korea' 처럼 호칭+기능어는 이름 호칭(Dr. Kim / Nurse Kim)이 아니므로 도입부로 보지 않는다
    if (GREET.test(t) || (tm && !FUNCTION_WORDS.has(tm[2]))) best = k;
  }
  return best;
}

function chunkTokenWords(ck, tokens) {
  return tokens.slice(ck.tStart, ck.tEnd).map(t => t.w).filter(w => w && w !== '__wild__');
}

/* 구두점·접속사·전치사 경계로 '의미 구문 덩어리'를 나눈다. */
function maskableChunk(ck, tokens) {
  if (ck.optional || ck.wildcard) return false;
  return chunkTokenWords(ck, tokens).length > 0; // "/" "=" 같은 구분자·한글 주석 청크는 제외
}

function segmentMaskPhrases(chunks, from, to, tokens) {
  const out = [];
  let cur = [];
  const flush = () => { if (cur.length) { out.push(cur); cur = []; } };
  for (let i = from; i < to; i++) {
    const ck = chunks[i];
    if (ck.optional || ck.wildcard) continue;
    const ws = chunkTokenWords(ck, tokens);
    if (!ws.length) { flush(); continue; } // "/"·"=" 같은 대안 구분자에서 구문을 끊는다
    const first = ws[0] || '';
    const ends = /[,.;:!?]["')\]]*$/.test(ck.text) || /[—–]$/.test(ck.text);
    if (cur.length >= 2 && cur.length <= 8 && CLAUSE_BREAK_BEFORE.has(first)) flush();
    else if (cur.length >= 4 && PREP_BREAK_BEFORE.has(first) && (to - i) > 1) flush();
    cur.push(i);
    if (ends || cur.length >= 8) flush();
  }
  flush();
  return out;
}

/* 구문 덩어리의 의미 전달 비중: 의문사·조동사·수치·임상 약어·긴 내용어일수록 높다. */
function scoreMaskPhrase(idxs, chunks, tokens) {
  let w = 0, isQ = false, firstWord = '';
  idxs.forEach((ci, n) => {
    const ck = chunks[ci];
    const ws = chunkTokenWords(ck, tokens);
    if (n === 0 && ws.length) firstWord = ws[0];
    ws.forEach(t => {
      if (/^\d/.test(t)) w += 2.5;
      else if (QUESTION_WORDS.has(t)) { w += 3.2; isQ = true; }
      else if (AUX_CUES.has(t)) w += 1.2;
      else if (CLINICAL_SHORT.has(t)) w += 2.2;
      else if (FUNCTION_WORDS.has(t)) w += 0.25;
      else if (/^[a-z]+$/.test(t)) w += t.length >= 6 ? 2.2 : (t.length >= 4 ? 1.8 : 1.4);
      else w += 0.5;
    });
    if (/\?\s*["')\]]*$/.test(ck.text)) isQ = true;
  });
  if (isQ || (idxs.length >= 2 && AUX_CUES.has(firstWord))) w += 2.5;
  return w;
}

/* 토큰 하나의 빈칸 우선순위 — 내용어(수치·의문사·임상용어·3자 이상 비기능어)는
   조동사(1.2)·기능어·대명사(0.25)보다 항상 높다. */
function tokenMaskWeight(t) {
  if (/^\d/.test(t)) return 2.5;
  if (QUESTION_WORDS.has(t)) return 3.2;
  if (CLINICAL_SHORT.has(t)) return 2.2;
  if (AUX_CUES.has(t)) return 1.2;
  if (FUNCTION_WORDS.has(t)) return 0.25;
  if (/^[a-z]+$/.test(t)) return t.length >= 6 ? 2.2 : (t.length >= 4 ? 1.8 : 1.4);
  return 0.5;
}
/* 청크(단어) 하나의 빈칸 우선순위: 그 안에서 가장 중요한 토큰 기준 */
function chunkMaskWeight(ck, tokens) {
  const ws = chunkTokenWords(ck, tokens);
  let best = 0;
  ws.forEach(t => { const w = tokenMaskWeight(t); if (w > best) best = w; });
  return best;
}

/* 대안 구분자(= · /)로 최상위 조각을 나눈다. (조각 뒤에 온 구분자도 함께 보관) */
function topLevelAltSegments(str) {
  const out = []; let depth = 0, cur = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '(') depth++;
    else if (c === ')' && depth > 0) depth--;
    const isSep = depth === 0 && (c === '=' || (c === '/' && /\s/.test(str[i - 1] || '') && /\s/.test(str[i + 1] || '')));
    if (isSep) { out.push({ text: cur.trim(), sep: c }); cur = ''; continue; }
    cur += c;
  }
  out.push({ text: cur.trim(), sep: '' });
  return out;
}

/* "/"·"="로 나뉜 대안 중 '문장 단위 대안'끼리 묶는다.
   e.g. "Where do I clock in? / Where's the time clock?" → ["Where do I clock in?", "Where's the time clock?"]
        "I'm here for my fit test / drug screen." → ["I'm here for my fit test / drug screen."] (구문 대안은 한 문장 안에 둠) */
function splitSentenceGroups(raw) {
  const str = String(raw == null ? '' : raw).trim();
  const segs = topLevelAltSegments(str).filter(s => s.text);
  if (segs.length <= 1) return str ? [str] : [];
  const groups = [];
  let cur = segs[0].text;
  for (let i = 1; i < segs.length; i++) {
    const prev = segs[i - 1];
    const left = prev.text, right = segs[i].text;
    const sentenceEnd = /[.?!]["')\]]*$/.test(left);
    const capStart = /^["'(\[]?[A-Z]/.test(right) && left.split(/\s+/).length >= 3;
    if (sentenceEnd || capStart) { groups.push(cur); cur = right; }
    else cur = cur + ' ' + (prev.sep === '=' ? '=' : '/') + ' ' + right;
  }
  groups.push(cur);
  return groups;
}

function makeBlanks(rawPrimary, seed, pct, opts) {
  const raw = String(rawPrimary == null ? '' : rawPrimary).trim();
  const p = Math.max(0, Math.min(95, Number(pct) || 25));
  const groups = splitSentenceGroups(raw);
  if (groups.length <= 1) return makeBlanksSingle(raw, seed, pct, opts);
  // 문장 대안이 여러 개면(예: "Where do I clock in? / Where's the time clock?") 각 대안 문장에
  // 같은 비율로 빈칸을 만들어, 뒷문장까지 함께 그리고 빠짐없이 가린다.
  const parsed = parseDisplay(raw);
  const chosen = new Set();
  let eligibleCount = 0, ptr = 0;
  for (const grp of groups) {
    const gp = parseDisplay(grp);
    const sub = makeBlanksSingle(grp, seed, pct, opts);
    eligibleCount += sub.eligibleCount;
    for (let gi = 0; gi < gp.chunks.length; gi++) {
      while (ptr < parsed.chunks.length && parsed.chunks[ptr].text !== gp.chunks[gi].text) ptr++;
      if (ptr >= parsed.chunks.length) break;
      if (sub.chosen.has(gi)) chosen.add(ptr);
      ptr++;
    }
  }
  return { parsed, chosen, eligibleCount, blankCount: chosen.size, pct: p };
}

function makeBlanksSingle(rawPrimary, seed, pct, opts) {
  // pct: 이 단계에서 가릴 분량(%). 무작위로 띄엄띄엄 고르지 않고
  // 1) 문장 앞 도입부·인사말은 뼈대로 남기고
  // 2) 핵심 내용어(동사·명사·형용사·부사·수치·임상용어) 청크를 기능어·대명사·조동사보다 먼저 가리며
  // 3) 같은 우선순위 순서를 쓰므로 단계가 올라가면 이전 빈칸은 그대로 유지된 채 확장된다.
  const parsed = parseDisplay(rawPrimary);
  const chunks = parsed.chunks, tokens = parsed.tokens;
  const p = Math.max(0, Math.min(95, Number(pct) || 25));
  const openerEnd = openerChunkCount(parsed);
  const core = segmentMaskPhrases(chunks, openerEnd, chunks.length, tokens)
    .map(idxs => ({ idx: idxs, weight: scoreMaskPhrase(idxs, chunks, tokens) }));
  const openerIdx = [];
  for (let i = 0; i < openerEnd; i++) { if (maskableChunk(chunks[i], tokens)) openerIdx.push(i); }

  // 1) 구문 우선순위: 가장 중요한 구문(뒤쪽 동점 우선)에서 시작해 이웃 구문으로 확장(앞쪽 우선)
  const order = [];
  if (core.length) {
    let seedI = 0;
    for (let i = 1; i < core.length; i++) {
      if (core[i].weight >= core[seedI].weight - 1e-9) seedI = i;
    }
    let L = seedI, R = seedI;
    order.push({ ph: core[seedI], dir: -1 }); // 핵심 구문은 뒤에서 앞으로
    while (L > 0 || R < core.length - 1) {
      const left = L > 0 ? core[L - 1] : null;
      const right = R < core.length - 1 ? core[R + 1] : null;
      if (left && right) {
        if (left.weight >= right.weight - 1e-9) { L--; order.push({ ph: core[L], dir: -1 }); } // 앞쪽 우선
        else { R++; order.push({ ph: core[R], dir: 1 }); }
      } else if (left) { L--; order.push({ ph: core[L], dir: -1 }); }
      else { R++; order.push({ ph: core[R], dir: 1 }); }
    }
  }

  // 2) 펼치기: 내용어 청크를 기능어·대명사(me·it·you 등)·조동사보다 항상 먼저 가린다.
  //    점수가 같으면 1)의 구문 확장 순서와 구문 안 방향(뒤→앞 / 앞→뒤)을 따른다.
  const seq = [];
  const expanded = [];
  order.forEach((o, ri) => {
    for (const ci of o.ph.idx) expanded.push({ ci, ri, dir: o.dir });
  });
  expanded.sort((a, b) => {
    const wa = chunkMaskWeight(chunks[a.ci], tokens);
    const wb = chunkMaskWeight(chunks[b.ci], tokens);
    if (Math.abs(wb - wa) > 1e-9) return wb - wa;
    if (a.ri !== b.ri) return a.ri - b.ri;
    return a.dir < 0 ? b.ci - a.ci : a.ci - b.ci;
  });
  for (const x of expanded) seq.push(x.ci);
  // 도입부·인사말(Excuse me, / Hi, 등)은 핵심 구문 뒤 맨 마지막에 가린다.
  if (openerIdx.length) {
    const op = openerIdx.slice().sort((a, b) => b - a);
    for (const ci of op) seq.push(ci);
  }
  const total = seq.length;
  if (!total) return { parsed, chosen: new Set(), eligibleCount: 0, blankCount: 0, pct: p };

  // 3) 단계별 가림 수: 이 단계 비율(%)만큼 가린다.
  //    짧은 문장(3~5단어)도 핵심 단어부터 40%가량 가려 중간 빈칸 단계가 생기고,
  //    3단계 이상에서는 직전 단계보다 최소 2단어 이상 더 가려 누적 확장된다.
  const kForStage = (s, pctS, prev) => {
    let k = Math.max(1, Math.round(total * pctS / 100));
    if (s >= 3) k = Math.max(k, prev + 2);
    return Math.min(total, k);
  };
  let k;
  if (opts && opts.stage && opts.plan) {
    let prevK = 0;
    for (const pl of opts.plan) {
      if (pl.kind !== 'blank' || pl.stage > opts.stage) continue;
      prevK = kForStage(pl.stage, pl.pct, prevK);
    }
    k = prevK;
  } else {
    k = kForStage(2, p, 0);
  }
  const chosen = new Set(seq.slice(0, k));
  return { parsed, chosen, eligibleCount: total, blankCount: chosen.size, pct: p };
}

/* 빈칸 뒤에 붙어 있던 마침표·쉼표·물음표 등은 빈칸 밖에 남겨 문장부호가 사라지지 않게 한다. */
function splitTrailingPunct(text) {
  const s = String(text == null ? '' : text);
  const m = s.match(/^([\s\S]*?)([.,!?;:…]+["')\]]*)$/);
  if (!m || !m[1]) return { core: s, tail: '' };
  return { core: m[1], tail: m[2] };
}

function firstLetterHint(alt) {
  const parsed = parseDisplay(alt);
  return parsed.chunks.map(ck => {
    if (ck.wildcard) return '____';
    return ck.text.replace(/[A-Za-z]+/g, w => w[0] + '·'.repeat(Math.max(1, w.length - 1)));
  }).join(' ');
}

/* ---------- 단어 수 기반 가변 단계 (2~5단계) + 목표 반복 횟수 ---------- */
function actualWordCount(finalRaw) {
  // 공백 기준, 괄호 제외 실제 단어 수 (—/– 로 붙은 단어는 나눠서 셈, ___ 빈칸 자리표시자는 제외)
  const alts = getAlternatives(finalRaw);
  let s = String(alts[0] == null ? '' : alts[0]);
  s = s.replace(/_[_']*s?/g, ' ');
  s = s.replace(/\([^)]*\)/g, ' ');
  const parts = [];
  s.split(/\s+/).forEach(tok => {
    tok.split(/[—–]/).forEach(part => {
      const clean = part.replace(/[^A-Za-z0-9가-힣]/g, '');
      if (clean) parts.push(clean);
    });
  });
  return parts.length;
}
function wordCountForItem(finalRaw) {
  return actualWordCount(finalRaw);
}
function stageTemplateForWords(n) {
  // 단계별 빈칸 비율(%) — 첫 단계는 0%(영어 음성), 마지막은 100%(한국어 음성·100% 가림)
  // 1~2단어 초단문만 빈칸 단계 없이 2단계, 3단어 이상은 모두 핵심 빈칸 단계를 거친다.
  if (n <= 2) return [0, 100];                              // 2단계 (1~2단어 초단문)
  if (n <= 9) return [0, 40, 100];                           // 3단계 (3~9단어)
  if (n <= 13) return [0, 25, 60, 100];                      // 4단계 (10~13단어)
  return [0, 20, 45, 70, 100];                              // 5단계 (14단어 이상)
}
function stagePlanOf(item) {
  const words = item ? actualWordCount(item.stageBase || item.final) : 0;
  const pcts = stageTemplateForWords(words);
  return pcts.map((pct, i) => ({
    stage: i + 1, total: pcts.length, pct,
    kind: i === 0 ? 'full' : (pct >= 100 ? 'korean' : 'blank')
  }));
}
function stageInfo(st, plan) {
  const total = plan.length;
  const pct = plan[Math.min(Math.max(st, 1), total) - 1].pct;
  if (st <= 1) return { short: '따라 말하기', tab: '따라말하기', badge: `1/${total}단계 · 0% 빈칸 (따라 말하기)` };
  if (st >= total) return { short: '실전 인출', tab: '실전 인출', badge: `${total}/${total}단계 · 100% 가림 (실전 인출)` };
  return { short: `${pct}% 빈칸`, tab: `${pct}% 빈칸`, badge: `${st}/${total}단계 · ${pct}% 빈칸` };
}
function repTargetForWords(n) {
  if (n <= 8) return 1;   // 짧은 문장: 1회 통과
  if (n <= 13) return 2;  // 중간 문장: 2회 반복
  return 3;               // 긴 문장: 3회 반복
}
function repTargetOf(item) {
  if (!item) return 1;
  return repTargetForWords(actualWordCount(item.stageBase || item.final));
}
/* 반복 모드(설정)까지 반영한 실제 목표 반복 횟수 — 반복 모드 OFF면 마지막 단계도 1회 통과면 완료 */
function repTargetActive(item) {
  if (!item) return 1;
  const base = repTargetOf(item);
  return (store && store.settings && store.settings.repeatMode === false) ? 1 : base;
}
function itemComplete(no) {
  const p = store.progress[no];
  if (!p) return false;
  const it = byNo.get(no);
  if (!it) return p.best >= MAX_STAGES;
  return p.best >= stagePlanOf(it).length;
}

/* ---------- roleplay keyword matching ---------- */
function phraseMatches(spoken, phraseToks) {
  if (!phraseToks.length) return false;
  for (let i = 0; i + phraseToks.length <= spoken.length; i++) {
    let ok = true;
    for (let j = 0; j < phraseToks.length; j++) {
      if (!tokMatch(phraseToks[j], spoken[i + j])) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function matchKeywordGroups(spokenText, keywords, passAt) {
  const spoken = normalizeTokens(spokenText || '');
  const matched = keywords.map(group => group.some(alt => phraseMatches(spoken, normalizeTokens(alt))));
  const matchedCount = matched.filter(Boolean).length;
  const total = keywords.length;
  const ratio = total ? matchedCount / total : 0;
  const pa = passAt == null ? 0.6 : passAt;
  const need = Math.max(1, Math.ceil(total * pa - 1e-9));
  return { matched, matchedCount, total, ratio, need, pass: matchedCount >= need };
}

/* ---------- TTS text cleanup ---------- */
function cleanForKoreanSpeech(raw) {
  // 한국어 TTS(ko-KR)가 빈칸 표시(_, __, ___ 등)를 "밑줄밑줄…"로 읽지 않도록 "빈칸"으로 읽는다.
  // 바로 뒤에 붙은 조사는 받침 있는 "빈칸"에 맞춰 바꾼다. (예: "____를" → "빈칸을", "____와" → "빈칸과")
  let s = String(raw == null ? '' : raw);
  const JOSA = { '를': '을', '는': '은', '가': '이', '와': '과', '로': '으로' };
  s = s.replace(/_{2,}(를|는|가|와|로)?/g, (m, j) => '빈칸' + (j ? JOSA[j] : ''));
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}
function cleanForSpeech(raw) {
  // 화면에 보이는 문장 전체를 끝까지 읽는다.
  // (예전에는 getAlternatives(s)[0]만 남겨 "/"·"=" 뒤 대안이 통째로 잘렸다.)
  let s = String(raw == null ? '' : raw);
  // 괄호: 대안(=...)·한글 주석은 버리고, 말에 필요한 괄호 속 단어는 자연스럽게 살린다
  // ex) "Hello, (I'm) sorry" → "Hello, I'm sorry" / "q3 (= q3h = every three hours)" → 버림
  s = s.replace(/\(([^)]*)\)/g, (m, inner) => {
    const t = String(inner || '').trim();
    if (!t) return ' ';
    if (/^[=~]/.test(t)) return ' ';
    if (/[가-힣]/.test(t) && !/[A-Za-z]/.test(t)) return ' ';
    return ' ' + t.replace(/[=~]/g, ' ') + ' ';
  });
  // 빈칸 표시(___ 등)는 글자로 읽히지 않도록 "blank"로 읽는다 (한국어 TTS의 "빈칸"과 짝)
  s = s.replace(/_{2,}/g, ' blank ');
  s = s.replace(/\bblank\s+'s\b/g, "blank's");
  s = s.replace(/\[병동\]/g, ' the unit ');
  s = s.replace(/\[([^\]]*)\]/g, ' the medication ');
  // 영어 음성(en-US)이 읽을 수 없는 한국어 뜻·주석은 걷어낸다
  s = s.replace(/[~\s]*[가-힣]+(?:[~\s]*[가-힣]+)*/g, ' ');
  // "s/he", "him/her" 같은 표기는 읽기 좋게 풀어 쓴다
  s = s.replace(/\bs\/he\b/gi, m => (m[0] === 'S' ? 'He or she' : 'he or she'));
  s = s.replace(/\bhim\/her\b/gi, 'him or her');
  // 숫자/숫자(혈압 89/57 등)는 "over"
  s = s.replace(/(\d)\s*\/\s*(\d)/g, '$1 over $2');
  // 앞이 . ? ! 로 끝난 뒤의 "/"·"="는 쉼표가 아니라 문장 구분으로 끊는다
  // ex) "Where do I clock in? / Where's the time clock?" → "Where do I clock in? Where's the time clock?"
  s = s.replace(/([.?!])\s*\/\s*/g, '$1 ');
  s = s.replace(/([.?!])\s*=\s*/g, '$1 ');
  // 나머지 "/"·"="·줄표는 쉼표로 끊어 끝까지 이어 읽는다
  // ex) "I'm here for my fit test / drug screen." → "I'm here for my fit test, drug screen."
  s = s.replace(/\s*\/\s*/g, ', ');
  s = s.replace(/\s*[—–]\s*/g, ', ');
  s = s.replace(/\s*=\s*/g, ', ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/\s+([.,!?;:])/g, '$1');
  s = s.replace(/([.?!]),/g, '$1');             // "?," ".". "!," 중복 쉼표 방지
  s = s.replace(/[,;:]+(?=[.?!])/g, '');        // "." 앞에 남은 쉼표·콜론 제거
  s = s.replace(/([,;:])(?:\s*[,;:])+/g, '$1'); // 빈 대안이 남긴 , , : 정리
  s = s.replace(/[,;:\s]+$/, '');              // 끝에 남은 쉼표·콜론 제거
  return s;
}

/* ---------- 단어 탭 → 미국식 발음기호(IPA) + 단어 듣기 ---------- */
const IPA_MAP = {
  // 약물·임상 핵심어
  'penicillin': '/ˌpɛnɪˈsɪlɪn/', 'acetaminophen': '/əˌsiːtəˈmɪnəfən/', 'ibuprofen': '/ˌaɪbjuˈproʊfən/',
  'heparin': '/ˈhɛpərɪn/', 'insulin': '/ˈɪnsəlɪn/', 'morphine': '/ˈmɔːrfiːn/', 'fentanyl': '/ˈfɛntənɪl/',
  'norepinephrine': '/ˌnɔːrɛpɪˈnɛfrɪn/', 'epinephrine': '/ˌɛpɪˈnɛfrɪn/', 'levophed': '/ˈlɛvoʊfɛd/',
  'amiodarone': '/əˈmɪoʊdəroʊn/', 'vancomycin': '/ˌvæŋkoʊˈmaɪsɪn/', 'lasix': '/ˈleɪsɪks/',
  'furosemide': '/fjʊˈroʊsəmaɪd/', 'atropine': '/ˈætrəpiːn/', 'dopamine': '/ˈdoʊpəmiːn/',
  'dobutamine': '/doʊˈbjuːtəmiːn/', 'propofol': '/ˈproʊpəfɔːl/', 'midazolam': '/mɪˈdæzəˌlæm/',
  'ondansetron': '/ɑːnˈdænsətrɑːn/', 'dilaudid': '/daɪˈlɔːdɪd/', 'hydromorphone': '/ˌhaɪdroʊˈmɔːrfoʊn/',
  'vasopressor': '/ˌveɪzoʊˈprɛsər/', 'anticoagulant': '/ˌæntikoʊˈæɡjələnt/', 'antibiotic': '/ˌæntibaɪˈɑːtɪk/',
  'antihypertensive': '/ˌæntihaɪpərˈtɛnsɪv/', 'analgesic': '/ˌænəlˈdʒiːzɪk/', 'antipyretic': '/ˌæntipaɪˈrɛtɪk/',
  'laxative': '/ˈlæksətɪv/', 'diuretic': '/ˌdaɪjʊˈrɛtɪk/', 'sedation': '/sɪˈdeɪʃən/',
  'antibiotics': '/ˌæntibaɪˈɑːtɪks/', 'medications': '/ˌmɛdɪˈkeɪʃənz/', 'medication': '/ˌmɛdɪˈkeɪʃən/',
  // 신체·활력징후·호흡→심장
  'hypertension': '/ˌhaɪpərˈtɛnʃən/', 'hypotension': '/ˌhaɪpoʊˈtɛnʃən/', 'tachycardia': '/ˌtækɪˈkɑːrdiə/',
  'bradycardia': '/ˌbrædɪˈkɑːrdiə/', 'arrhythmia': '/əˈrɪðmiə/', 'fibrillation': '/ˌfɪbrɪˈleɪʃən/',
  'defibrillator': '/diːˈfɪbrɪleɪtər/', 'syncope': '/ˈsɪŋkəpi/', 'seizure': '/ˈsiːʒər/',
  'respiration': '/ˌrɛspəˈreɪʃən/', 'respiratory': '/ˈrɛspərətɔːri/', 'saturation': '/ˌsætʃəˈreɪʃən/',
  'oxygen': '/ˈɑːksɪdʒən/', 'pneumonia': '/nuːˈmoʊnjə/', 'dyspnea': '/dɪspˈniːə/',
  'apnea': '/ˈæpniə/', 'tachypnea': '/ˌtækɪpˈniːə/', 'orthopnea': '/ɔːrˈθɑːpniə/',
  'ventilation': '/ˌvɛntɪˈleɪʃən/', 'intubation': '/ˌɪntuˈbeɪʃən/', 'extubation': '/ˌɛkstuˈbeɪʃən/',
  'tracheostomy': '/ˌtreɪkiˈɑːstəmi/', 'bronchoscopy': '/brɑːŋˈkɑːskəpi/', 'spirometer': '/spaɪˈrɑːmɪtər/',
  'nebulizer': '/ˈnɛbjəlaɪzər/', 'wheezing': '/ˈwiːzɪŋ/', 'crackles': '/ˈkrækəlz/',
  'auscultation': '/ˌɔːskəlˈteɪʃən/', 'auscultate': '/ˈɔːskəlteɪt/', 'palpation': '/pælˈpeɪʃən/',
  'edema': '/ɪˈdiːmə/', 'ascites': '/əˈsaɪtiːz/', 'cyanosis': '/ˌsaɪəˈnoʊsɪs/',
  'diaphoresis': '/ˌdaɪəfəˈriːsɪs/', 'erythema': '/ˌɛrɪˈθiːmə/', 'ischemia': '/ɪˈskiːmiə/',
  'infarction': '/ɪnˈfɑːrkʃən/', 'embolism': '/ˈɛmbəˌlɪzəm/', 'thrombosis': '/θrɑːmˈboʊsɪs/',
  // 검사·시술·접근
  'catheter': '/ˈkæθətər/', 'catheterization': '/ˌkæθətərɪˈzeɪʃən/', 'infusion': '/ɪnˈfjuːʒən/',
  'injection': '/ɪnˈdʒɛkʃən/', 'cannula': '/ˈkænjələ/', 'peripheral': '/pəˈrɪfərəl/',
  'intravenous': '/ˌɪntrəˈviːnəs/', 'intramuscular': '/ˌɪntrəˈmʌskjələr/', 'subcutaneous': '/ˌsʌbkjuˈteɪniəs/',
  'oral': '/ˈɔːrəl/', 'topical': '/ˈtɑːpɪkəl/', 'phlebotomy': '/flɪˈbɑːtəmi/',
  'venipuncture': '/ˈvɛnɪpʌŋktʃər/', 'colonoscopy': '/ˌkoʊləˈnɑːskəpi/', 'endoscopy': '/ɛnˈdɑːskəpi/',
  'procedure': '/prəˈsiːdʒər/', 'anesthesia': '/ˌænəsˈθiːʒə/', 'anesthetic': '/ˌænəsˈθɛtɪk/',
  'surgery': '/ˈsɜːrdʒəri/', 'postoperative': '/ˌpoʊstˈɑːpərətɪv/', 'preoperative': '/ˌpriːˈɑːpərətɪv/',
  'specimen': '/ˈspɛsɪmən/', 'laboratory': '/ˈlæbrətɔːri/', 'urinalysis': '/ˌjʊrəˈnæləsɪs/',
  'prescription': '/prɪˈskrɪpʃən/', 'dosage': '/ˈdoʊsɪdʒ/', 'refill': '/ˈriːfɪl/',
  'hemoglobin': '/ˈhiːməɡloʊbɪn/', 'hematocrit': '/hɪˈmætəkrɪt/', 'potassium': '/pəˈtæsiəm/',
  'sodium': '/ˈsoʊdiəm/', 'magnesium': '/mæɡˈniːziəm/', 'calcium': '/ˈkælsiəm/',
  'glucose': '/ˈɡluːkoʊs/', 'chloride': '/ˈklɔːraɪd/', 'bicarbonate': '/baɪˈkɑːrbənət/',
  'creatinine': '/kriˈætəniːn/', 'albumin': '/ælˈbjuːmɪn/', 'bilirubin': '/ˌbɪlɪˈruːbɪn/',
  // 증상·질환·손상
  'allergy': '/ˈælərdʒi/', 'allergies': '/ˈælərdʒiz/', 'nausea': '/ˈnɔːziə/', 'nauseous': '/ˈnɔːʃəs/',
  'diarrhea': '/ˌdaɪəˈriːə/', 'vomiting': '/ˈvɑːmɪtɪŋ/', 'vomit': '/ˈvɑːmɪt/',
  'dehydration': '/ˌdiːhaɪˈdreɪʃən/', 'constipation': '/ˌkɑːnstəˈpeɪʃən/', 'incontinence': '/ɪnˈkɑːntɪnəns/',
  'hemorrhage': '/ˈhɛmərɪdʒ/', 'sepsis': '/ˈsɛpsɪs/', 'septic': '/ˈsɛptɪk/', 'infection': '/ɪnˈfɛkʃən/',
  'inflammation': '/ˌɪnfləˈmeɪʃən/', 'fracture': '/ˈfræktʃər/', 'dislocation': '/ˌdɪsləˈkeɪʃən/',
  'laceration': '/ˌlæsəˈreɪʃən/', 'contusion': '/kənˈtuːʒən/', 'hematoma': '/ˌhiːməˈtoʊmə/',
  'symptom': '/ˈsɪmptəm/', 'diagnosis': '/ˌdaɪəɡˈnoʊsɪs/', 'prognosis': '/prɑːɡˈnoʊsɪs/',
  'assessment': '/əˈsɛsmənt/', 'admission': '/ədˈmɪʃən/', 'discharge': '/ˈdɪstʃɑːrdʒ/',
  // 병원·행정·일상
  'schedule': '/ˈskɛdʒuːl/', 'emergency': '/ɪˈmɜːrdʒənsi/', 'ambulance': '/ˈæmbjələns/',
  'orientation': '/ˌɔːriɛnˈteɪʃən/', 'preceptor': '/prɪˈsɛptər/', 'residency': '/ˈrɛzɪdənsi/',
  'resident': '/ˈrɛzɪdənt/', 'physician': '/fɪˈzɪʃən/', 'pharmacist': '/ˈfɑːrməsɪst/',
  'pharmacy': '/ˈfɑːrməsi/', 'insurance': '/ɪnˈʃʊrəns/', 'authorization': '/ˌɔːθərɪˈzeɪʃən/',
  'consent': '/kənˈsɛnt/', 'comfortable': '/ˈkʌmftərbəl/', 'restroom': '/ˈrɛstruːm/',
  'cafeteria': '/ˌkæfəˈtɪriə/', 'elevator': '/ˈɛləveɪtər/', 'temperature': '/ˈtɛmprətʃər/',
  'pressure': '/ˈprɛʃər/', 'breathing': '/ˈbriːðɪŋ/', 'rhythm': '/ˈrɪðəm/',
  // 일상·병동 기본어
  'please': '/pliːz/', 'sorry': '/ˈsɑːri/', 'excuse': '/ɪkˈskjuːz/', 'thank': '/θæŋk/', 'thanks': '/θæŋks/',
  'hello': '/həˈloʊ/', 'today': '/təˈdeɪ/', 'tomorrow': '/təˈmɑːroʊ/', 'minute': '/ˈmɪnɪt/', 'minutes': '/ˈmɪnɪts/',
  'water': '/ˈwɔːtər/', 'doctor': '/ˈdɑːktər/', 'nurse': '/nɜːrs/', 'patient': '/ˈpeɪʃənt/', 'room': '/ruːm/',
  'pain': '/peɪn/', 'blood': '/blʌd/', 'hear': '/hɪr/', 'understand': '/ˌʌndərˈstænd/', 'repeat': '/rɪˈpiːt/',
  'again': '/əˈɡɛn/', 'moment': '/ˈmoʊmənt/', 'question': '/ˈkwɛstʃən/', 'answer': '/ˈænsər/', 'phone': '/foʊn/',
  'first': '/fɜːrst/', 'work': '/wɜːrk/', 'hour': '/aʊər/', 'morning': '/ˈmɔːrnɪŋ/', 'night': '/naɪt/',
  'shift': '/ʃɪft/', 'unit': '/ˈjuːnɪt/', 'floor': '/flɔːr/', 'chair': '/tʃɛr/', 'check': '/tʃɛk/',
  'result': '/rɪˈzʌlt/', 'chart': '/tʃɑːrt/', 'order': '/ˈɔːrdər/', 'dose': '/doʊs/', 'line': '/laɪn/',
  'vein': '/veɪn/', 'wound': '/wuːnd/', 'dressing': '/ˈdrɛsɪŋ/', 'bandage': '/ˈbændɪdʒ/', 'breath': '/brɛθ/',
  'cough': '/kɔːf/', 'fever': '/ˈfiːvər/', 'headache': '/ˈhɛdeɪk/', 'dizzy': '/ˈdɪzi/', 'sleep': '/sliːp/',
  'bathroom': '/ˈbæθruːm/', 'bedpan': '/ˈbɛdpæn/', 'walker': '/ˈwɔːkər/', 'wheelchair': '/ˈwiːltʃɛr/',
  'stretcher': '/ˈstrɛtʃər/', 'monitor': '/ˈmɑːnɪtər/', 'alarm': '/əˈlɑːrm/',
  'year': '/jɪr/', 'old': '/oʊld/', 'years': '/jɪrz/', 'follow': '/ˈfɑːloʊ/',
  // 축약형
  "it's": '/ɪts/', "that's": '/ðæts/', "what's": '/wʌts/', "i'm": '/aɪm/', "don't": '/doʊnt/',
  "can't": '/kænt/', "you're": '/jʊr/', "we're": '/wɪr/', "i'll": '/aɪl/', "he's": '/hiz/',
  "she's": '/ʃiz/', "there's": '/ðɛrz/', "where's": '/wɛrz/', "how's": '/haʊz/', "let's": '/lɛts/',
  "won't": '/woʊnt/', "isn't": '/ˈɪzənt/', "aren't": '/ɑːrnt/', "didn't": '/ˈdɪdənt/', "doesn't": '/ˈdʌzənt/'
};
let ipaCache = {};
try { if (typeof localStorage !== 'undefined') ipaCache = JSON.parse(localStorage.getItem('nursespeak_ipa_v1') || '{}') || {}; } catch (e) { ipaCache = {}; }
function saveIpaCache() { try { if (typeof localStorage !== 'undefined') localStorage.setItem('nursespeak_ipa_v1', JSON.stringify(ipaCache)); } catch (e) {} }
function normalizeWord(raw) {
  let w = String(raw == null ? '' : raw).toLowerCase().replace(/[’]/g, "'").replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');
  if (!w) return '';
  const keepContraction = /^(it|that|what|he|she|there|where|how|who|here|let|when|why|this)'s$/.test(w);
  if (/[a-z]'s$/.test(w) && !keepContraction) w = w.slice(0, -2);
  return w;
}
function localIpaFor(w) {
  if (!w) return '';
  if (IPA_MAP[w]) return IPA_MAP[w];
  const tries = [];
  if (/s$/.test(w)) tries.push(w.slice(0, -1));
  if (/es$/.test(w)) tries.push(w.slice(0, -2));
  if (/ies$/.test(w)) tries.push(w.slice(0, -3) + 'y');
  if (/ing$/.test(w)) { tries.push(w.slice(0, -3)); tries.push(w.slice(0, -3) + 'e'); }
  if (/ed$/.test(w)) { tries.push(w.slice(0, -2)); tries.push(w.slice(0, -1)); }
  for (const t of tries) { if (IPA_MAP[t]) return IPA_MAP[t]; }
  return '';
}
function fmtIpa(s) {
  let t = String(s || '').trim();
  if (!t) return '';
  t = t.replace(/^\/+|\/+$/g, '');
  return '/' + t + '/';
}
async function lookupIPA(word) {
  const w = normalizeWord(word);
  if (!w) return '';
  const local = localIpaFor(w);
  if (local) return local;
  if (ipaCache[w]) return ipaCache[w];
  // 1) datamuse (IPA는 tags의 ipa_pron: 값으로 온다)
  try {
    const r2 = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(w)}&md=r&ipa=1&max=1`);
    if (r2.ok) {
      const j2 = await r2.json();
      const item = Array.isArray(j2) ? j2[0] : null;
      let raw = item ? (item.pron || item.ipa || item.pronunciation || '') : '';
      if (!raw && item && Array.isArray(item.tags)) {
        const tg = item.tags.find(x => /^ipa_pron:/i.test(String(x)));
        if (tg) raw = String(tg).replace(/^ipa_pron:/i, '');
      }
      const ipa = fmtIpa(raw);
      if (ipa) { ipaCache[w] = ipa; saveIpaCache(); return ipa; }
    }
  } catch (e) {}
  // 2) dictionaryapi.dev
  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`);
    if (r.ok) {
      const j = await r.json();
      let ipa = '';
      if (Array.isArray(j)) {
        for (const e of j) {
          if (e && e.phonetic) { ipa = e.phonetic; break; }
          const hit = ((e && e.phonetics) || []).find(p => p && p.text);
          if (hit) { ipa = hit.text; break; }
        }
      }
      ipa = fmtIpa(ipa);
      if (ipa) { ipaCache[w] = ipa; saveIpaCache(); return ipa; }
    }
  } catch (e) {}
  return '';
}
function tapWords(text) {
  return String(text == null ? '' : text).split(/([A-Za-z][A-Za-z'’]*)/g).map(part => {
    if (/^[A-Za-z][A-Za-z'’]*$/.test(part)) {
      return `<span class="word-tap" data-action="word-info" data-word="${esc(normalizeWord(part))}" data-surface="${esc(part)}">${esc(part)}</span>`;
    }
    return esc(part);
  }).join('');
}
function openWordInfo(surface, word) {
  const w = normalizeWord(word || surface);
  if (!w) return;
  const local = localIpaFor(w) || ipaCache[w] || '';
  state.word = { word: w, surface: surface || word || w, ipa: local, loading: !local, error: '' };
  state.sheet = 'word';
  if (!local) {
    lookupIPA(w).then(ipa => {
      if (!state.word || state.word.word !== w) return;
      state.word.loading = false;
      state.word.ipa = ipa || '';
      state.word.error = ipa ? '' : 'notfound';
      if (state.sheet === 'word') render();
    }).catch(() => {
      if (!state.word || state.word.word !== w) return;
      state.word.loading = false; state.word.error = 'notfound';
      if (state.sheet === 'word') render();
    });
  }
  render();
}

/* =========================================================================
   2. STORE + STATE
   ========================================================================= */
const DEFAULT_STORE = () => ({
  v: 1,
  profile: 'Seongje', // Seongje | Gaeun | custom
  customName: '',
  theme: 'auto', // auto | light | dark
  settings: { timer: false, rate: 0.95, autoSpeak: true, koGuide: true, voiceEn: '', voiceKo: '', browserVoice: false, repeatMode: true },
  progress: {},  // no -> {best, attempts, lastMatch, wrong, fav, ts}
  scenario: {},  // id -> {done, reached, ts}
  lastSession: null, // {key, kind, title, nos, idx, stage, cleared, reps, results, meta, variants, ts}
  drillProgress: {},  // key(day:P1:002 등) -> 드릴 중간 저장 스냅샷(없으면 빈 객체)
  variantLast: {}    // 빈칸 변형(no -> 마지막으로 쓴 옵션 idx) — 연속으로 같은 옵션이 나오지 않게
});

let store = loadStore();
let DATA = null;
let SCEN = null;
let DAY_SCEN = null;          // 미숨영 Day별 롤플레이 (롤플레이 탭 진입 시 lazy load)
let dayScenPromise = null;
let dayScenError = '';
const byNo = new Map();
const dayIndex = new Map(); // 'part-day' -> [nos]
const dayMap = new Map();   // 'part-day' -> day record (title, tips)
const scnMap = new Map();

let state = {
  tab: 'drill',      // drill | roleplay | settings
  drill: null,
  roleplay: null,
  partFilter: 0,
  topic: '',         // 활성 주제 필터 id (복습용 빠른 칩)
  search: '',
  rpSearch: '',      // 롤플레이 검색어
  rpFilter: '',      // 롤플레이 필터 ('': 전체, 'comprehensive': 종합 실전, 그 외 주제 id)
  autoKey: '',
  autoKoKey: '',
  listening: false,
  liveTranscript: '',
  micNotice: '',
  sheet: null,       // 드릴·롤플레이 중 열린 바텀시트 (daytips | tips | resp | context | setting | word)
  word: null         // 단어 IPA 팝업 { word, surface, ipa, loading, error }
};

function isFocusScreen() {
  return (state.tab === 'drill' && state.drill && !state.drill.done) ||
         (state.tab === 'roleplay' && state.roleplay && !state.roleplay.done);
}

function loadStore() {
  const base = DEFAULT_STORE();
  try {
    if (typeof localStorage === 'undefined') return base;
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return base;
    const obj = JSON.parse(raw);
    base.profile = obj.profile || base.profile;
    base.customName = typeof obj.customName === 'string' ? obj.customName : '';
    base.theme = (obj.theme === 'light' || obj.theme === 'dark') ? obj.theme : 'auto';
    base.settings = Object.assign(base.settings, obj.settings || {});
    base.progress = (obj.progress && typeof obj.progress === 'object') ? obj.progress : {};
    base.scenario = (obj.scenario && typeof obj.scenario === 'object') ? obj.scenario : {};
    base.lastSession = (obj.lastSession && typeof obj.lastSession === 'object') ? obj.lastSession : null;
    base.drillProgress = (obj.drillProgress && typeof obj.drillProgress === 'object' && !Array.isArray(obj.drillProgress)) ? obj.drillProgress : {};
    base.variantLast = (obj.variantLast && typeof obj.variantLast === 'object' && !Array.isArray(obj.variantLast)) ? obj.variantLast : {};
    return base;
  } catch (e) { return base; }
}

function saveStore() {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch (e) { /* storage full / private mode */ }
}

function pGet(no) { return store.progress[no] || null; }
function pEnsure(no) {
  if (!store.progress[no]) store.progress[no] = { best: 0, attempts: 0, lastMatch: 0, wrong: false, fav: false, ts: 0 };
  return store.progress[no];
}

/* ---------- 빈칸 슬롯 랜덤 변형(variants) ----------
   final/kr 에 빈칸(____)이 있는 문장은 sentences.json 의 variants(3~4개 완성 문장) 중
   하나를 세션·턴마다 랜덤으로 골라 화면·한글 뜻·음성(MP3 {no}_v{i})·채점에 함께 쓴다. */
function itemHasVariants(it) {
  return !!(it && Array.isArray(it.variants) && it.variants.length);
}
function variantLastFor(key) {
  const m = store.variantLast;
  if (!m || typeof m !== 'object') return -1;
  const v = m[String(key)];
  return (typeof v === 'number' && isFinite(v)) ? v : -1;
}
function pickVariantIndex(key, count) {
  if (!count || count < 1) return 0;
  if (count === 1) return 0;
  let idx = Math.floor(Math.random() * count);
  const last = variantLastFor(key);
  if (idx === last) idx = (idx + 1 + Math.floor(Math.random() * (count - 1))) % count;
  return idx;
}
function rememberVariant(key, idx) {
  if (!store.variantLast || typeof store.variantLast !== 'object' || Array.isArray(store.variantLast)) store.variantLast = {};
  store.variantLast[String(key)] = idx;
  saveStore();
}
/* 완성 문장 변형을 적용한 사본. stageBase 는 단계 수·반복 수를 원문 템플릿 기준으로 고정하기 위함 */
function applyVariant(it, vi) {
  if (!it) return it;
  const vs = itemHasVariants(it) ? it.variants : null;
  if (!vs) return it;
  const i = Math.max(0, Math.min(vi | 0, vs.length - 1));
  const v = vs[i] || {};
  const out = Object.assign({}, it);
  out.stageBase = it.final;
  if (v.en) out.final = v.en;
  if (v.ko) out.kr = v.ko;
  out.variantIdx = i;
  out.variantCount = vs.length;
  return out;
}
/* 목록·검색 미리보기처럼 세션 밖에서 보여 줄 대표 문장(빈칸 없이 완성된 1번 옵션) */
function displayItem(it) { return itemHasVariants(it) ? applyVariant(it, 0) : it; }
function drillVariantIndex(d, no) {
  if (!d || !d.variants || typeof d.variants !== 'object') return 0;
  const v = d.variants[String(no)];
  return (typeof v === 'number' && v >= 0) ? v : 0;
}
function newDrillVariants(nos) {
  const map = {};
  (nos || []).forEach(no => {
    const it = byNo.get(no);
    if (!itemHasVariants(it)) return;
    const idx = pickVariantIndex(no, it.variants.length);
    map[String(no)] = idx;
    rememberVariant(no, idx);
  });
  return map;
}

function recordAttempt(no, stage, passed, ratio, mode, opts) {
  const p = pEnsure(no);
  opts = opts || {};
  const it = byNo.get(no);
  const finalStage = it ? stagePlanOf(it).length : 2;
  p.attempts++; p.ts = Date.now();
  p.lastMatch = (mode === 'self') ? (passed ? 100 : 0) : ratio;
  if (passed) {
    p.wrong = false;
    if (stage === finalStage) {
      // 최종 단계는 목표 반복 횟수를 모두 채워야 완료(best=최종 단계)
      if (opts.complete) p.best = Math.max(p.best, finalStage);
    } else if (stage > p.best) {
      p.best = stage;
    }
  } else {
    p.wrong = true;
  }
  saveStore();
}

function registerDrillAttempt(no, stage, passed, ratio, mode) {
  const d = state.drill;
  const item = byNo.get(no);
  const finalStage = item ? stagePlanOf(item).length : 2;
  const target = repTargetActive(item);
  let complete = false;
  if (passed) {
    if (stage === finalStage) {
      d.reps = Math.min(target, (d.reps || 0) + 1);
      complete = d.reps >= target;
      d.cleared[finalStage] = complete;
    } else {
      d.cleared[stage] = true;
    }
  }
  recordAttempt(no, stage, passed, ratio, mode, { complete });
  d.results.push({ no, stage, ratio, pass: passed, rep: stage === finalStage ? (d.reps || 0) : null, complete });
  // 채점 직후 상태(cleared·reps·results 반영)를 즉시 저장해 새로고침·앱 종료에도 이어할 수 있게 한다
  saveSessionPos();
  return { target, reps: d.reps || 0, complete: complete, finalStage };
}

/* ---------- 테마 (라이트 / 다크 / 시스템 자동) ---------- */
function effectiveTheme() {
  const pref = store.theme || 'auto';
  if (pref === 'light' || pref === 'dark') return pref;
  try {
    return (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  } catch (e) { return 'light'; }
}
function isDark() { return effectiveTheme() === 'dark'; }
function applyTheme() {
  if (typeof document === 'undefined') return;
  const t = effectiveTheme();
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0f1419' : '#0d9488');
}

/* ---------- profile name substitution ---------- */
function profileLabel() {
  if (store.profile === 'Seongje') return 'Seongje';
  if (store.profile === 'Gaeun') return 'Gaeun';
  return (store.customName || '').trim() || 'Seongje';
}
function applyName(text) {
  if (text == null) return '';
  const s = String(text);
  if (store.profile === 'Seongje') return s;
  let enName, krName;
  if (store.profile === 'Gaeun') { enName = 'Gaeun'; krName = '가은'; }
  else { enName = (store.customName || '').trim() || 'Seongje'; krName = enName; }
  return s.replace(/Seongje/g, enName).replace(/성제/g, krName);
}

/* =========================================================================
   3. HELPERS (DOM)
   ========================================================================= */
// 단계 라벨은 문장 단어 수에 따라 달라진다 → stageInfo(st, stagePlanOf(item))

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function mdBold(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
}
function highlight(text, q) {
  const e = esc(text);
  if (!q) return e;
  const qe = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try { return e.replace(new RegExp(qe, 'gi'), m => `<mark>${m}</mark>`); } catch (err) { return e; }
}
function fmtDay(part, day) {
  return part === 1 ? `Day ${String(day).padStart(3, '0')}` : `Day ${String(day).padStart(2, '0')}`;
}
function partName(part) {
  return part === 1 ? '미숨영' : '100챌';
}
function partLong(part) {
  return part === 1 ? '미숨영' : '100일 챌린지';
}

let toastTimer = null;
function toast(msg) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

/* =========================================================================
   4. TTS (en-US 문장 듣기 + ko-KR 3단계 한국어 안내)
   ========================================================================= */
let cachedVoices = {};
let cachedVoice = null;
function refreshVoices() {
  cachedVoices = {};
  cachedVoice = null;
  pickVoiceFor('en-US');
  pickVoiceFor('ko-KR');
}
function rateIsOn(r, rate) {
  if (Math.abs(rate - r) < 0.01) return true;
  return r === 1 && rate >= 0.94 && rate < 1.0; // 기본값 0.95도 1x로 표시
}
function pickVoice() { return pickVoiceFor('en-US'); }

/* 듣기 편한 여성 보이스 우선순위 (설정의 "자동(추천)" 기본값) — 기계음(eSpeak 등)은 배제 */
const EN_VOICE_PREFS = [
  [/\bava\b/i, 140], [/\baria\b/i, 138], [/\bjenny\b/i, 136], [/\bemma\b/i, 134],
  [/\bsamantha\b/i, 132], [/\bsiri\b/i, 128], [/\bzira\b/i, 126],
  [/\bmichelle\b/i, 124], [/\bjoanna\b/i, 122], [/\bkaren\b/i, 122], [/\ballison\b/i, 120],
  [/\bsusan\b/i, 120], [/\bmoira\b/i, 118], [/\btessa\b/i, 116], [/\bfiona\b/i, 116],
  [/\bstephanie\b/i, 114], [/\bkate\b/i, 114], [/\bserena\b/i, 114],
  [/google us english/i, 118],
  [/\bneural\b/i, 95], [/\bnatural\b/i, 92], [/\benhanced\b/i, 88],
  [/\bonline\b/i, 70], [/samsung/i, 60]
];
const KO_VOICE_PREFS = [
  [/\bsunhi\b/i, 140], [/\byuna\b/i, 138], [/\bsora\b/i, 136], [/\bheami\b/i, 134],
  [/유나|선희|소라|해미|미나|지영|수진|하늘/, 128],
  [/google 한국의/i, 125], [/google korean/i, 122],
  [/\bneural\b/i, 95], [/\bnatural\b/i, 92], [/\benhanced\b/i, 88],
  [/\bonline\b/i, 70], [/samsung/i, 60]
];
/* 흔한 남성 보이스 이름 — 여성 보이스가 없을 때만 쓰이도록 크게 감점 */
const EN_MALE_VOICE_RE = /\b(guy|david|mark|andrew|brian|ryan|eric|christopher|daniel|george|thomas|alex|fred|matthew|james|aaron|arthur|gordon|junior|rishi|tom|oliver|eddy|reed|rocko|yannick|davis|steffan|roger|dustin)\b/i;
const KO_MALE_VOICE_RE = /\b(injoon|bongjin|gookmin|hyunsu|seungmin|minho|jihoon)\b/i;
function voiceKey(v) { return v ? String(v.voiceURI || v.name || '') : ''; }
function voiceScore(v, isKo, wantLang) {
  const name = v.name || '', lang = v.lang || '';
  if (/espeak|festival|pico|mbrola/i.test(name)) return -1000;
  let s = 0;
  const prefs = isKo ? KO_VOICE_PREFS : EN_VOICE_PREFS;
  for (const [re, sc] of prefs) { if (re.test(name)) s = Math.max(s, sc); }
  // 이름에 female/여성 표시가 있으면 최우선 가점, male/남성·대표 남성 이름이면 감점
  const femaleHint = /(^|[^a-z])female([^a-z]|$)|여성|여자/i.test(name);
  const maleHint = /(^|[^a-z])male([^a-z]|$)|남성|남자/i.test(name);
  if (femaleHint) s += 45;
  if (!femaleHint && maleHint) s -= 120;
  if (!femaleHint && (isKo ? KO_MALE_VOICE_RE : EN_MALE_VOICE_RE).test(name)) s -= 150;
  if (/compact/i.test(name)) s -= 60;
  if (isKo) {
    if (/^ko[-_]KR/i.test(lang)) s += 20;
    else if (/^ko/i.test(lang)) s += 10;
  } else {
    if (/^en[-_]US/i.test(lang)) s += 20;
    else if (/^en[-_]GB/i.test(lang)) s += 5;
  }
  if (v.default) s += 2;
  if (v.localService) s += 1;
  return s;
}
function listVoicesFor(lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return [];
  let vs = [];
  try { vs = window.speechSynthesis.getVoices() || []; } catch (e) { vs = []; }
  const isKo = /^ko/i.test(lang || 'en-US');
  return vs
    .filter(v => isKo ? (/^ko([-_]|$)/i.test(v.lang || '') || /korean/i.test(v.name || '')) : /^en([-_]|$)/i.test(v.lang || ''))
    .map(v => ({ v, s: voiceScore(v, isKo, lang) }))
    .sort((a, b) => b.s - a.s)
    .filter(x => x.s > -500)
    .map(x => x.v);
}
function pickVoiceFor(lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  let vs = [];
  try { vs = window.speechSynthesis.getVoices() || []; } catch (e) { vs = []; }
  if (!vs.length) return null;
  const key = lang || 'en-US';
  const isKo = /^ko/i.test(key);
  const list = listVoicesFor(key);
  const usable = list.length ? list : vs;
  // 사용자가 설정에서 고른 목소리 우선
  const chosenKey = isKo ? store.settings.voiceKo : store.settings.voiceEn;
  if (chosenKey) {
    const chosen = usable.find(v => voiceKey(v) === chosenKey || v.name === chosenKey);
    if (chosen) {
      cachedVoices[key] = chosen;
      if (!isKo) cachedVoice = chosen;
      return chosen;
    }
  }
  if (cachedVoices[key] && usable.indexOf(cachedVoices[key]) >= 0) return cachedVoices[key];
  const v = usable[0] || null;
  cachedVoices[key] = v;
  if (!isKo) cachedVoice = v;
  return v;
}
function speak(text, rateOverride, lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    toast('이 브라우저는 음성 재생을 지원하지 않아요.');
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const useLang = lang || 'en-US';
    const spoken = useLang === 'ko-KR' ? cleanForKoreanSpeech(text) : String(text);
    const u = new SpeechSynthesisUtterance(spoken);
    u.lang = useLang;
    u.rate = rateOverride || (useLang === 'ko-KR' ? 1.0 : (store.settings.rate || 0.95));
    const v = pickVoiceFor(useLang);
    if (v) u.voice = v;
    window.speechSynthesis.speak(u);
  } catch (e) { toast('음성 재생에 실패했어요.'); }
}

/* ---------- 신경망 음성 MP3 재생기 (edge-tts → audio/en|ko/{no}.mp3) ----------
   기본 음성 엔진. 브라우저 기계음(speechSynthesis)은 아래 경우에만 폴백한다.
   ① 설정에서 '브라우저 음성'을 켠 경우 ② 프로필 이름이 바뀌어 문장 속 이름이 달라진 경우
   ③ MP3가 없거나 로드·재생 실패 ④ 단어 탭(IPA 단일 단어) 발음 */
let mp3Audio = null;
let mp3Token = 0;
const mp3State = { playing: false, lang: '', no: 0 };

function mp3Available() {
  return typeof Audio !== 'undefined' && !store.settings.browserVoice;
}
function mp3Url(lang, no, variant) {
  if (variant != null && variant !== '') return `audio/${lang}/${no}_v${variant}.mp3`;
  return `audio/${lang}/${no}.mp3`;
}
function getMp3Audio() {
  if (!mp3Audio) {
    mp3Audio = new Audio();
    mp3Audio.preload = 'auto';
  }
  return mp3Audio;
}
function stopMp3Audio() {
  mp3Token++;
  mp3State.playing = false;
  if (!mp3Audio) return;
  try { mp3Audio.pause(); } catch (e) {}
  try { mp3Audio.currentTime = 0; } catch (e) {}
  mp3Audio.onended = null;
  mp3Audio.onerror = null;
}
function cancelSpeechSynth() {
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
}
/* 이름이 바뀌는 프로필(Gaeun·직접 입력)에서 이름이 든 문장은 MP3(Seongje/성제) 대신 브라우저 음성으로 */
function mp3NameOk(rawEn, rawKr) {
  if (store.profile === 'Seongje') return true;
  return !/Seongje|성제/.test(String(rawEn || '') + ' ' + String(rawKr || ''));
}
/* MP3 한 곡 재생. 재생을 시작했으면 true (끝나면 opts.onended, 실패하면 opts.fallback) */
function playMp3(lang, no, opts) {
  opts = opts || {};
  const token = ++mp3Token;
  if (!no || !mp3Available()) return false;
  let a;
  try { a = getMp3Audio(); } catch (e) { return false; }
  a.onended = null; a.onerror = null;
  try { a.pause(); } catch (e) {}
  let settled = false;
  const fail = (reason) => {
    if (settled || token !== mp3Token) return;
    settled = true;
    mp3State.playing = false;
    a.onended = null; a.onerror = null;
    if (opts.onerror) opts.onerror(reason);
    if (opts.fallback) opts.fallback(reason);
  };
  a.onerror = () => fail('error');
  a.onended = () => {
    if (settled || token !== mp3Token) return;
    settled = true;
    mp3State.playing = false;
    if (opts.onended) opts.onended();
  };
  try {
    a.src = mp3Url(lang, no, opts.variant);
    a.defaultPlaybackRate = opts.rate || 1;
    a.playbackRate = opts.rate || 1;
  } catch (e) { fail('src'); return true; }
  let p;
  try { p = a.play(); } catch (e) { fail('throw'); return true; }
  if (p && typeof p.then === 'function') {
    p.then(() => {
      if (settled || token !== mp3Token) return;
      mp3State.playing = true; mp3State.lang = lang; mp3State.no = no;
      try { a.playbackRate = opts.rate || 1; } catch (e) {}
    }).catch((err) => {
      // 모바일 자동재생 정책 등으로 거부되면 조용히 폴백(브라우저 음성)
      fail('play:' + ((err && err.name) || 'rejected'));
    });
  } else {
    mp3State.playing = true; mp3State.lang = lang; mp3State.no = no;
  }
  return true;
}
/* 영어 문장 듣기 — 신경망 음성 MP3 우선, 안 되면 기존 브라우저 TTS */
function speakEnglishItem(it) {
  if (!it) return;
  const vi = (it.variantIdx != null) ? it.variantIdx : null;
  if (it.no && mp3NameOk(it.final, it.kr) && playMp3('en', it.no, {
    variant: vi,
    rate: store.settings.rate || 1,
    fallback: () => { speak(cleanForSpeech(applyName(it.final))); }
  })) return;
  speak(cleanForSpeech(applyName(it.final)));
}
let audioNoByText = null;
function audioNoForText(rawText) {
  if (!audioNoByText) {
    audioNoByText = new Map();
    if (DATA && DATA.items) {
      DATA.items.forEach(it => {
        const k = cleanForSpeech(it.final || '');
        if (k && !audioNoByText.has(k)) audioNoByText.set(k, it.no);
      });
    }
  }
  const k = cleanForSpeech(applyName(rawText));
  return audioNoByText.get(k) || 0;
}
/* 영어 텍스트(롤플레이 NPC·모범답안 등) 듣기 — sentences.json과 같은 문장이면 MP3 재사용 */
function speakEnglishText(rawText, explicitNo, opts) {
  const text = String(rawText || '');
  const variant = (opts && opts.variant != null) ? opts.variant : null;
  const nameOk = mp3NameOk(text, text);
  const no = explicitNo || (nameOk ? audioNoForText(text) : 0);
  if (no && nameOk && playMp3('en', no, {
    variant,
    rate: store.settings.rate || 1,
    fallback: () => { speak(cleanForSpeech(applyName(text))); }
  })) return;
  speak(cleanForSpeech(applyName(text)));
}

/* ---------- 2·3단계 한국어 뜻 음성 안내 → 끝나면 자동으로 마이크 대기 ----------
   (1단계는 영어 문장 en-US 자동 재생 → 끝나면 자동으로 마이크 대기) */
let koGuideToken = 0;
let pendingAutoMicTimer = null;
function cancelKoGuide() {
  koGuideToken++;
  clearTimeout(pendingAutoMicTimer);
  pendingAutoMicTimer = null;
  stopMp3Audio();
}
function speakKoreanGuideAndQueueMic(text, no, item) {
  if (typeof window === 'undefined') return;
  const hasMp3 = !!(no && mp3Available() && mp3NameOk(item ? item.final : '', item ? item.kr : ''));
  if (!hasMp3 && (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined')) return;
  const token = ++koGuideToken;
  clearTimeout(pendingAutoMicTimer);
  pendingAutoMicTimer = null;
  cancelSpeechSynth();
  stopMp3Audio();
  const spoken = cleanForKoreanSpeech(text);
  const startMicIfStill = () => {
    if (token !== koGuideToken) return;
    clearTimeout(pendingAutoMicTimer);
    pendingAutoMicTimer = null;
    const a = activeSess();
    if (!a || a.kind !== 'drill') return;
    const d = state.drill;
    if (!d || d.stage < 2 || d.grade || d.revealed || state.listening) return;
    if (!micSupported()) return;
    startRecognition();
  };
  const estMs = Math.max(2200, Math.round(spoken.length * 240));
  pendingAutoMicTimer = setTimeout(startMicIfStill, estMs + 2500);
  const browserFallback = () => {
    if (token !== koGuideToken) return;
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
    const u = new SpeechSynthesisUtterance(spoken);
    u.lang = 'ko-KR';
    u.rate = 1.0;
    const v = pickVoiceFor('ko-KR');
    if (v) u.voice = v;
    u.onend = startMicIfStill;
    u.onerror = () => { /* onend가 안 오는 경우 위 안전 타이머가 처리 */ };
    try { window.speechSynthesis.speak(u); } catch (e) {}
  };
  if (hasMp3 && playMp3('ko', no, {
    variant: (item && item.variantIdx != null) ? item.variantIdx : null,
    rate: store.settings.rate || 1,
    onended: () => {
      if (token !== koGuideToken) return;
      clearTimeout(pendingAutoMicTimer);
      pendingAutoMicTimer = null;
      startMicIfStill();
    },
    fallback: browserFallback
  })) return;
  browserFallback();
}

/* ---------- 1단계: 영어 문장(en-US) → 끝나면 자동으로 마이크 대기 ----------
   - MP3·브라우저 TTS가 실제로 끝난 뒤에만 startRecognition (스피커 소리를 마이크가 듣지 않게)
   - 자동재생·마이크 권한이 막히면 조용히 멈추고 수동 🎤 버튼은 그대로 쓸 수 있다 */
function audioStillPlaying() {
  if (mp3State.playing) return true;
  try {
    return !!(typeof window !== 'undefined' && window.speechSynthesis && window.speechSynthesis.speaking);
  } catch (e) { return false; }
}
function speakStep1AndQueueMic(it) {
  if (typeof window === 'undefined' || !it) return;
  const token = ++koGuideToken;
  clearTimeout(pendingAutoMicTimer);
  pendingAutoMicTimer = null;
  cancelSpeechSynth();
  stopMp3Audio();
  stopListeningAndTimer();
  state.micNotice = ''; state.liveTranscript = '';
  const enText = cleanForSpeech(applyName(it.final));
  const startMicNow = () => {
    if (token !== koGuideToken) return;
    clearTimeout(pendingAutoMicTimer);
    pendingAutoMicTimer = null;
    const a = activeSess();
    if (!a || a.kind !== 'drill') return;
    const d = state.drill;
    if (!d || d.stage !== 1 || d.grade || d.revealed || d.textMode || state.listening) return;
    if (!micSupported()) return;
    startRecognition();
  };
  const startMicIfSilent = (startedAt) => {
    if (token !== koGuideToken) return;
    if (audioStillPlaying() && Date.now() - startedAt < 20000) {
      clearTimeout(pendingAutoMicTimer);
      pendingAutoMicTimer = setTimeout(() => startMicIfSilent(startedAt), 300);
      return;
    }
    startMicNow();
  };
  const t0 = Date.now();
  // onended가 오지 않는 환경(자동재생 차단 등)을 위한 안전 타이머
  if (micSupported()) {
    const estMs = Math.max(1500, Math.round(enText.length * 90)) + 2000;
    pendingAutoMicTimer = setTimeout(() => startMicIfSilent(t0), estMs);
  }
  const browserSpeak = () => {
    if (token !== koGuideToken) return;
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
    const u = new SpeechSynthesisUtterance(enText);
    u.lang = 'en-US';
    u.rate = store.settings.rate || 0.95;
    const v = pickVoiceFor('en-US');
    if (v) u.voice = v;
    u.onend = startMicNow;
    u.onerror = () => { /* onend가 안 오는 경우 위 안전 타이머가 처리 */ };
    try { window.speechSynthesis.speak(u); } catch (e) {}
  };
  const vi = (it.variantIdx != null) ? it.variantIdx : null;
  if (it.no && mp3NameOk(it.final, it.kr) && playMp3('en', it.no, {
    variant: vi,
    rate: store.settings.rate || 1,
    onended: startMicNow,
    fallback: browserSpeak
  })) return;
  browserSpeak();
}

function maybeAutoSpeak() {
  if (typeof window === 'undefined') return;
  // 1단계: 영어 문장(en-US)을 먼저 읽어 주고, 끝나면 자동으로 마이크 대기 (따라 말하기)
  if (store.settings.autoSpeak && state.tab === 'drill' && state.drill && !state.drill.done) {
    const d = state.drill;
    if (d.stage === 1 && !d.grade && !d.revealed && !d.textMode) {
      const key = `d:${d.nos[d.idx]}:${d.idx}:${d.nonce}`;
      if (state.autoKey !== key) {
        state.autoKey = key;
        const it = drillItem();
        if (it) speakStep1AndQueueMic(it);
      }
    }
  } else if (store.settings.autoSpeak && state.tab === 'roleplay' && state.roleplay && !state.roleplay.done) {
    const r = state.roleplay;
    if (!r.grade) {
      const key = `r:${r.id}:${r.turnIdx}`;
      if (state.autoKey !== key) {
        state.autoKey = key;
        const scn = scnMap.get(r.id);
        if (scn && scn.turns[r.turnIdx]) speakEnglishText(scn.turns[r.turnIdx].npc.en);
      }
    }
  }
}

function maybeStage3Guide() {
  if (!store.settings.koGuide) return;
  if (state.tab !== 'drill' || !state.drill || state.drill.done) return;
  const d = state.drill;
  if (d.stage < 2) return;   // 2단계(가벼운 빈칸)부터 한국어 뜻 음성 안내
  if (d.grade || d.revealed) return;
  const it = drillItem();
  if (!it) return;
  const key = `k:${d.nos[d.idx]}:${d.idx}:${d.stage}:${d.nonce}`;
  if (state.autoKoKey === key) return;
  state.autoKoKey = key;
  speakKoreanGuideAndQueueMic(applyName(it.kr || ''), it.no, it);
}

/* =========================================================================
   5. SESSION MODEL
   ========================================================================= */
function makeDrill(title, nos, meta) {
  return Object.assign({
    title, nos, idx: 0, stage: 1, hint: false, revealed: false,
    grade: null, transcript: '', textMode: false, textDraft: '',
    cleared: { 1: false, 2: false, 3: false, 4: false, 5: false },
    nonce: 0, done: false, results: [], kind: 'day', reps: 0,
    dayTipsOpen: true, dayTipsKey: '',
    variants: {}   // 빈칸 문장 no -> 이번 세션에 고른 완성 문장 옵션 idx
  }, meta || {});
}
function makeRoleplay(id) {
  return {
    id, turnIdx: 0, showKr: false, showHint: false, showModel: false,
    grade: null, transcript: '', textMode: false, textDraft: '',
    log: [], logOpen: false, done: false,
    variants: {}   // 빈칸 턴 turnIdx -> 이번 세션에 고른 옵션 idx
  };
}
function drillItem() {
  const d = state.drill;
  if (!d) return null;
  const no = d.nos[d.idx];
  const base = byNo.get(no) || null;
  if (!base) return null;
  return applyVariant(base, drillVariantIndex(d, no));
}
/* 빈칸 문장이 있는 롤플레이 턴: 이번 세션에서 쓸 옵션 idx 를 한 번만 뽑아 고정 */
function rpTurnVariantIndex(r, scn, turnIdx) {
  const t = (scn && scn.turns) ? scn.turns[turnIdx] : null;
  if (!t || !Array.isArray(t.variants) || !t.variants.length) return null;
  if (!r.variants || typeof r.variants !== 'object') r.variants = {};
  const k = String(turnIdx);
  let vi = r.variants[k];
  if (typeof vi !== 'number' || vi < 0 || vi >= t.variants.length) {
    const key = (t.no != null) ? t.no : ('rp:' + scn.id + ':' + turnIdx);
    vi = pickVariantIndex(key, t.variants.length);
    r.variants[k] = vi;
    rememberVariant(key, vi);
  }
  return vi;
}
/* 현재 턴을 빈칸 변형(완성 문장·한국어 뜻·미션·키워드)으로 해석한 유효 턴 */
function rpTurn(scn, r) {
  const t = (scn && scn.turns) ? scn.turns[r.turnIdx] : null;
  if (!t) return t;
  const vi = rpTurnVariantIndex(r, scn, r.turnIdx);
  if (vi == null) return t;
  const v = t.variants[vi] || {};
  const out = Object.assign({}, t);
  if (v.model) out.model = v.model;
  if (v.modelKr) out.modelKr = v.modelKr;
  if (v.mission) out.mission = v.mission;
  if (Array.isArray(v.keywords)) out.keywords = v.keywords;
  if (typeof v.passAt === 'number') out.passAt = v.passAt;
  // 문맥 고정 턴은 턴 옵션이 문장 variants 의 부분집합 → 오디오는 원래 옵션 번호(srcIdx)
  out.variantIdx = (typeof v.srcIdx === 'number') ? v.srcIdx : vi;
  out.variantCount = t.variants.length;
  return out;
}
function activeSess() {
  if (state.tab === 'drill' && state.drill && !state.drill.done) return { kind: 'drill', s: state.drill };
  if (state.tab === 'roleplay' && state.roleplay && !state.roleplay.done) return { kind: 'roleplay', s: state.roleplay };
  return null;
}
/* ---------- 드릴 중간 저장/복원 (문장·단계·반복·채점 상태) ---------- */
function drillKeyFor(d) {
  const s = d || {};
  const kind = s.kind || 'drill';
  if (kind === 'day') {
    let part = s.part, day = s.day;
    if ((part == null || day == null) && Array.isArray(s.nos) && s.nos.length) {
      const it = byNo.get(s.nos[0]);
      if (it) { part = it.part; day = it.day; }
    }
    if (part != null && day != null) return `day:P${part}:${String(day).padStart(3, '0')}`;
  }
  if (kind === 'topic' && s.topic) return `topic:${s.topic}`;
  if (kind === 'weak') return 'weak';
  if (kind === 'fav') return 'fav';
  if (kind === 'search') return `search:${String(s.q || '').trim().toLowerCase()}`;
  const nos = Array.isArray(s.nos) ? s.nos : [];
  return `${kind}:${String(s.title || '').slice(0, 60)}:${nos.length}:${nos[0] || 0}-${nos[nos.length - 1] || 0}`;
}
function sanitizeCleared(c) {
  const out = { 1: false, 2: false, 3: false, 4: false, 5: false };
  if (c && typeof c === 'object') { for (let i = 1; i <= 5; i++) out[i] = !!c[i]; }
  return out;
}
function sessionTrace(s) {
  if (!s || typeof s !== 'object') return false;
  const cl = s.cleared && typeof s.cleared === 'object' ? s.cleared : {};
  return (s.idx | 0) > 0 || (s.stage | 0) > 1 || (s.reps | 0) > 0 || Object.keys(cl).some(k => !!cl[k]);
}
function saveSessionPos(clear) {
  const d = state.drill;
  if (!d) return;
  if (!d.key) d.key = drillKeyFor(d);
  const key = d.key;
  if (clear) {
    const ls = store.lastSession;
    if (ls && (ls.key ? ls.key === key : (ls.title === d.title && Array.isArray(ls.nos) && ls.nos.length === d.nos.length))) store.lastSession = null;
    if (store.drillProgress && typeof store.drillProgress === 'object' && store.drillProgress[key]) delete store.drillProgress[key];
    saveStore();
    return;
  }
  const meta = {};
  if (d.part != null) meta.part = d.part;
  if (d.day != null) meta.day = d.day;
  if (d.topic) meta.topic = d.topic;
  if (d.q) meta.q = d.q;
  if (d.dayTipsKey) meta.dayTipsKey = d.dayTipsKey;
  const snap = {
    key, kind: d.kind || 'day', title: d.title, nos: d.nos.slice(),
    idx: d.idx | 0, stage: d.stage | 0 || 1, cleared: sanitizeCleared(d.cleared),
    reps: d.reps | 0, results: Array.isArray(d.results) ? d.results.slice(-200) : [],
    variants: (d.variants && typeof d.variants === 'object') ? Object.assign({}, d.variants) : {},
    meta, ts: Date.now()
  };
  store.lastSession = snap;
  if (!store.drillProgress || typeof store.drillProgress !== 'object' || Array.isArray(store.drillProgress)) store.drillProgress = {};
  store.drillProgress[key] = snap;
  saveStore();
}
function persistActiveDrill() {
  if (state.tab === 'drill' && state.drill && !state.drill.done) saveSessionPos();
}
function resumeInfo(ls) {
  if (!ls || typeof ls !== 'object') return null;
  const nos = Array.isArray(ls.nos) ? ls.nos.filter(no => byNo.has(no)) : [];
  if (!nos.length || !sessionTrace(ls)) return null;
  const idx = Math.max(0, Math.min((ls.idx | 0) || 0, nos.length - 1));
  const item = byNo.get(nos[idx]);
  const maxStage = item ? stagePlanOf(item).length : 5;
  const stage = Math.max(1, Math.min((ls.stage | 0) || 1, maxStage));
  const target = item ? repTargetActive(item) : 1;
  const reps = Math.max(0, Math.min((ls.reps | 0) || 0, target));
  return { idx, total: nos.length, stage, reps, target, title: ls.title || '' };
}
function sessionMetaText(s) {
  let t = `${s.idx + 1}/${s.total} 문장 · ${s.stage}단계`;
  if (s.reps > 0) t += ` · 반복 ${s.reps}/${s.target}`;
  return t;
}
function buildDrillFromSaved(saved, opts) {
  opts = opts || {};
  if (!saved || typeof saved !== 'object') return null;
  const kind = opts.kind || saved.kind || 'drill';
  const meta = Object.assign({}, (saved.meta && typeof saved.meta === 'object') ? saved.meta : {}, opts.meta || {}, { kind });
  const rawNos = Array.isArray(saved.nos) ? saved.nos : [];
  const storedNos = rawNos.filter(no => byNo.has(no));
  let nos, idx, dropped = false;
  const rawIdx = (saved.idx | 0) || 0;
  if (opts.nos && opts.nos.length) {
    // 최신 문장 목록이 기준(예: Day 카드) — 저장 당시의 현재 문장 번호로 위치를 다시 찾는다
    nos = opts.nos.slice();
    const curNo = rawNos.length ? rawNos[Math.max(0, Math.min(rawIdx, rawNos.length - 1))] : null;
    idx = curNo != null ? nos.indexOf(curNo) : -1;
    if (idx < 0) { idx = Math.max(0, Math.min(rawIdx, nos.length - 1)); dropped = true; }
  } else {
    if (!storedNos.length) return null;
    nos = storedNos;
    const curNo = rawNos.length ? rawNos[Math.max(0, Math.min(rawIdx, rawNos.length - 1))] : null;
    idx = curNo != null ? nos.indexOf(curNo) : -1;
    if (idx < 0) { idx = Math.max(0, Math.min(rawIdx, nos.length - 1)); dropped = true; }
  }
  if (!nos.length) return null;
  const nd = makeDrill(opts.title || saved.title || '', nos, meta);
  if (nd.kind === 'day' && (nd.part == null || nd.day == null)) {
    // 레거시 저장(meta 없음)에서도 Day 위치를 문장 번호로 되찾아 둔다
    const firstIt = byNo.get(nos[0]);
    if (firstIt) { nd.part = firstIt.part; nd.day = firstIt.day; }
  }
  nd.key = opts.key || saved.key || drillKeyFor(nd);
  nd.idx = Math.max(0, Math.min(idx, nos.length - 1));
  // 이어하기: 선택했던 빈칸 변형 옵션도 함께 복원(글자·음성·채점이 어긋나지 않게)
  const savedVar = (saved.variants && typeof saved.variants === 'object') ? saved.variants : {};
  nd.variants = {};
  nd.nos.forEach(no => {
    const base = byNo.get(no);
    if (!itemHasVariants(base)) return;
    const sv = savedVar[String(no)];
    if (typeof sv === 'number' && sv >= 0 && sv < base.variants.length) {
      nd.variants[String(no)] = sv;
    } else {
      const vi = pickVariantIndex(no, base.variants.length);
      nd.variants[String(no)] = vi;
      rememberVariant(no, vi);
    }
  });
  const item = byNo.get(nd.nos[nd.idx]);
  const maxStage = item ? stagePlanOf(item).length : 5;
  if (dropped) {
    nd.stage = 1; nd.cleared = sanitizeCleared(null); nd.reps = 0; nd.results = [];
  } else {
    nd.stage = Math.max(1, Math.min((saved.stage | 0) || 1, maxStage));
    nd.cleared = sanitizeCleared(saved.cleared);
    nd.reps = Math.max(0, Math.min((saved.reps | 0) || 0, item ? repTargetActive(item) : 0));
    nd.results = Array.isArray(saved.results) ? saved.results.filter(r => r && typeof r === 'object').slice(-200) : [];
  }
  return nd;
}

function weakNos() {
  return DATA.items.filter(it => store.progress[it.no] && store.progress[it.no].wrong).map(it => it.no);
}
function favNos() {
  return DATA.items.filter(it => store.progress[it.no] && store.progress[it.no].fav).map(it => it.no);
}
function filteredSearchItems() {
  const q = state.search.trim().toLowerCase();
  if (!q) return [];
  return DATA.items.filter(it => {
    if (state.partFilter && it.part !== state.partFilter) return false;
    const hay = `${it.final} ${it.kr} ${it.note} ${it.group} ${it.dayTitle} ${itemHasVariants(it) ? it.variants.map(v => (v.en || '') + ' ' + (v.ko || '')).join(' ') : ''}`.toLowerCase();
    return hay.indexOf(q) >= 0;
  });
}

/* ---------- 주제별 빠른 필터 (복습용) : Day 제목·kw·note·group·speaker·문장·뜻 자동 매칭 ---------- */
const TOPIC_FILTERS = [
  { id: 'noti-sbar', label: '노티·SBAR', terms: ['노티', 'sbar', '페이지', 'paged', 'page dr', 'page the', 'notify', 'md aware', '의사에게', '의사한테', '의사 선생님께', '의사와', 'call the doctor', 'call dr', 'let the doctor know', 'update the doctor', 'keep me posted', 'report to', 'report the', 'sbaring', '오더', 'order', 'put in an order', '처방 요청', '컨설트', 'consult'] },
  { id: 'handover', label: '인계', terms: ['인계', '인수인계', 'handover', 'handoff', 'hand off', 'hand-off', 'report sheet', 'give me report', 'report on', 'report for', 'sign out', 'sign-off', 'report your patients', 'receive report', 'shift report'] },
  { id: 'med-iv', label: '약물·IV', terms: ['iv', 'ivf', 'med', 'meds', 'medication', 'medicine', 'pill', 'dose', 'mg', '수액', 'bolus', 'drip', 'gtt', 'infusion', 'infuse', '투약', '처방약', 'morphine', 'norepinephrine', 'levophed', 'antibiotic', '항생제', '진통제', 'pain medicine', '약물', '약 주', '약 드', '약 먹', '약 받', '약국', '처방', 'med pass', 'syringe', '주사'] },
  { id: 'patient-pain', label: '환자·통증', terms: ['통증', 'pain', '아프', '아파', '아팠', 'hurt', 'ache', 'sore', 'nausea', 'nauseous', '메스꺼', '사정', 'assessment', 'vitals', '활력징후', 'vital signs', 'dizzy', '어지러', '기침', 'cough', 'fever', '열이', '체온', '호흡', 'breath', '숨이', '숨을'] },
  { id: 'family-explain', label: '보호자·설명', terms: ['보호자', 'family', '면회', 'visiting', 'daughter', 'wife', 'husband', '가족', 'guardian', '아내', '남편', '아들', '딸', '설명 드', '설명드', 'explain to', '안내해 드', '안내드', '보호자분', '면담', '퇴원 교육', '교육', '안내할게요', '말씀해 주세요'] },
  { id: 'emergency-code', label: '응급·Code', terms: ['code blue', 'rapid response', 'cpr', 'code status', 'full code', 'dnr', 'dni', '응급', 'emergency', 'stat', 'arrest', 'crash cart', 'defibrillat', '수혈', 'transfusion', '출혈', 'bleeding', 'code team', 'coding', 'intubat', 'resuscitat', 'compressions'] },
  { id: 'orientation', label: '출근·적응', terms: ['출근', '오리엔테이션', 'orientation', '첫날', '첫 주', '첫주', '프리셉터', 'preceptor', 'badge', '사원증', '출입증', 'clock in', 'clock out', 'shift', '동료', '매니저', 'manager', 'new nurse', 'first day', 'first week'] }
];
const topicIndex = new Map(); // topic id -> Set(no)

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function buildTopicIndex() {
  topicIndex.clear();
  const compiled = TOPIC_FILTERS.map(t => ({
    id: t.id,
    tests: t.terms.map(term => {
      if (/^[A-Za-z0-9 .'\-]+$/.test(term)) {
        const re = new RegExp('(^|[^A-Za-z])' + escapeRegExp(term) + '($|[^A-Za-z])', 'i');
        return (hay) => re.test(hay);
      }
      return (hay) => hay.indexOf(term) >= 0;
    })
  }));
  for (const cf of compiled) {
    const set = new Set();
    for (const it of DATA.items) {
      const hay = `${it.dayTitle || ''} || ${it.kw || ''} || ${it.note || ''} || ${it.group || ''} || ${it.speaker || ''} || ${it.final || ''} || ${it.kr || ''}|| ${itemHasVariants(it) ? it.variants.map(v => (v.en || '') + ' ' + (v.ko || '')).join(' ') : ''}`;
      if (cf.tests.some(fn => fn(hay))) set.add(it.no);
    }
    topicIndex.set(cf.id, set);
  }
}
function topicDef(topicId) {
  return TOPIC_FILTERS.find(t => t.id === topicId) || null;
}
function topicNos(topicId) {
  const def = topicDef(topicId);
  const set = topicIndex.get(topicId);
  if (!def || !set) return [];
  return DATA.items.filter(it => set.has(it.no) && (!state.partFilter || it.part === state.partFilter)).map(it => it.no);
}
function topicCount(topicId) {
  const set = topicIndex.get(topicId);
  if (!set) return 0;
  if (!state.partFilter) return set.size;
  let n = 0;
  for (const no of set) { const it = byNo.get(no); if (it && it.part === state.partFilter) n++; }
  return n;
}

/* ---------- 롤플레이 : 종합 실전 + 미숨영 Day별(주제별) 검색·필터 ---------- */
const RP_TOPIC_FILTERS = TOPIC_FILTERS.concat([{ id: 'phone', label: '전화', terms: [] }]);
function rpTopicLabel(id) {
  const t = RP_TOPIC_FILTERS.find(x => x.id === id);
  return t ? t.label : id;
}
function allScenarios() {
  const comp = (SCEN && SCEN.scenarios) ? SCEN.scenarios : [];
  const day = (DAY_SCEN && DAY_SCEN.scenarios) ? DAY_SCEN.scenarios : [];
  return comp.concat(day);
}
function scenarioHay(s) {
  if (s._hay) return s._hay;
  const parts = [s.title || '', s.subtitle || '', s.category || '', s.setting || '', s.npcName || '', s.npcRole || ''];
  if (s.kind === 'day') {
    const n = s.day | 0;
    parts.push('day', String(n), String(n).padStart(2, '0'), String(n).padStart(3, '0'), 'day ' + n, 'day' + String(n).padStart(3, '0'));
  }
  (s.topics || []).forEach(t => parts.push(rpTopicLabel(t)));
  (s.turns || []).forEach(t => {
    parts.push(t.model || '', t.modelKr || '', t.mission || '', (t.npc && t.npc.en) || '', (t.npc && t.npc.kr) || '');
    (t.variants || []).forEach(v => parts.push(v.model || '', v.modelKr || '', v.mission || ''));
  });
  s._hay = parts.join(' ').toLowerCase();
  return s._hay;
}
function scenarioMatches(s, q, filter) {
  if (filter === 'comprehensive') { if (s.kind === 'day') return false; }
  else if (filter && !(s.topics || []).includes(filter)) return false;
  if (!q) return true;
  if (/^\d+$/.test(q)) return s.kind === 'day' && (s.day | 0) === parseInt(q, 10);
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = scenarioHay(s);
  return toks.every(tk => hay.indexOf(tk) >= 0);
}
function rpFilterCount(filter) {
  const all = allScenarios();
  if (!filter) return all.length;
  if (filter === 'comprehensive') return all.filter(s => s.kind !== 'day').length;
  return all.filter(s => (s.topics || []).includes(filter)).length;
}
function ensureDayScenarios() {
  if (DAY_SCEN) return Promise.resolve(DAY_SCEN);
  if (dayScenPromise) return dayScenPromise;
  dayScenError = '';
  dayScenPromise = (async () => {
    try {
      const bust = `v=${DATA_VERSION}&t=${Math.floor(Date.now() / 86400000)}`;
      const res = await fetch(`data/day_scenarios.json?${bust}`, { cache: 'no-cache' });
      if (!res.ok) throw new Error('day scenarios http ' + res.status);
      const data = await res.json();
      DAY_SCEN = data;
      (data.scenarios || []).forEach(s => scnMap.set(s.id, s));
      return data;
    } catch (e) {
      dayScenError = String((e && e.message) || e);
      dayScenPromise = null;
      throw e;
    }
  })();
  return dayScenPromise;
}

/* =========================================================================
   6. RECOGNITION + COUNTDOWN TIMER
   ========================================================================= */
/* ---------- SpeechRecognition: continuous + 침묵 자동 종료 + 조기 onend 자동 재시작 ----------
   - 롤플레이: continuous=true, 마지막 onresult 뒤 1.6초 침묵이면 자동 종료·채점
   - 드릴: continuous=true, 마지막 onresult 뒤 1.0초 침묵이면 자동 종료·채점
   - 아무 말 없이 대기하면 8초 뒤 기존 안내 메시지
   - 삼성 브라우저·Android Chrome 등은 continuous=true여도 onend를 조기에 끊으므로,
     사용자가 멈췄거나(탭) 침묵 타이머가 끝난 게 아니면 조용히 재시작하고
     확정된 텍스트(accumulatedTranscript) 뒤에 새 결과를 이어 붙인다.
   - 재시작 횟수 상한(안전장치)을 넘거나 aborted·권한 오류면 재시작하지 않고 중단/채점. */
const RECOG_SILENCE_MS = { roleplay: 1600, drill: 1000 };
const RECOG_NOSPEECH_MS = 8000;
const RECOG_MAX_RESTARTS = 12;
const RECOG_RESTART_DELAY_MS = 140;

let recog = null;
let recogFinished = false;
let recogStopping = false;
let recogKind = '';               // 'roleplay' | 'drill'
let recogInstanceId = 0;          // 재시작 세대 토큰 (이전 인스턴스의 늦은 이벤트 무시)
let recogRestarts = 0;
let accumulatedTranscript = '';   // 재시작 이전까지 확정된 텍스트
let recogInstFinals = {};         // 현재 인스턴스 확정 결과: resultIndex -> text
let recogInstInterim = {};        // 현재 인스턴스 임시 결과: resultIndex -> text
let silenceTimer = null;          // 마지막 발화 뒤 침묵 자동 종료
let noSpeechTimer = null;         // 아무 말 없이 대기하는 경우
let recogRestartTimer = null;
let cdInterval = null, cdEndAt = 0, cdTotalSec = 0;

function micSupported() {
  return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}
function joinTranscriptParts() {
  const out = [];
  for (let i = 0; i < arguments.length; i++) {
    const p = String(arguments[i] == null ? '' : arguments[i]).replace(/\s+/g, ' ').trim();
    if (p) out.push(p);
  }
  return out.join(' ');
}
function recogSortedText(map) {
  return Object.keys(map).map(Number).sort((x, y) => x - y)
    .map(k => map[k]).filter(Boolean).join(' ');
}
function recogCombinedText() {
  return joinTranscriptParts(accumulatedTranscript, recogSortedText(recogInstFinals), recogSortedText(recogInstInterim));
}
function resetRecogBuffer() {
  accumulatedTranscript = '';
  recogInstFinals = {};
  recogInstInterim = {};
}
function foldRecogInstance() {
  // 이번 인스턴스에서 들린 확정 텍스트(+아직 확정되지 않은 임시 꼬리)를 누적에 합치고 버퍼를 비운다
  accumulatedTranscript = joinTranscriptParts(accumulatedTranscript, recogSortedText(recogInstFinals), recogSortedText(recogInstInterim));
  recogInstFinals = {};
  recogInstInterim = {};
}
function updateLiveTranscriptUI() {
  state.liveTranscript = recogCombinedText();
  const el = typeof document !== 'undefined' && document.getElementById('liveTranscript');
  if (el) el.textContent = state.liveTranscript;
}
function clearRecogTimers() {
  clearTimeout(silenceTimer); silenceTimer = null;
  clearTimeout(noSpeechTimer); noSpeechTimer = null;
  clearTimeout(recogRestartTimer); recogRestartTimer = null;
}
function silenceMsForRecog() {
  return recogKind === 'drill' ? RECOG_SILENCE_MS.drill : RECOG_SILENCE_MS.roleplay;
}
function armSilenceTimer() {
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => {
    silenceTimer = null;
    if (!state.listening || recogStopping || recogFinished) return;
    finishRecognitionNow();   // 마지막 발화 뒤 충분히 조용함 → 자동 종료·채점
  }, silenceMsForRecog());
}
function stopListeningAndTimer() {
  state.listening = false;
  state.liveTranscript = '';
  clearInterval(cdInterval); cdInterval = null;
  recogStopping = true;
  recogInstanceId++;
  clearRecogTimers();
  resetRecogBuffer();
  recogRestarts = 0;
  const a = activeSess();
  if (a && a.s) a.s.listening = false;
  if (recog) {
    try { recog.onresult = null; recog.onerror = null; recog.onend = null; recog.abort(); } catch (e) {}
    recog = null;
  }
}
function stopAllAudio() {
  stopListeningAndTimer();
  cancelKoGuide();   // 한국어 안내 토큰 + MP3 오디오 중지
  state.micNotice = '';
  cancelSpeechSynth();
}

function toggleMic() {
  if (state.listening) { stopRecognition(); return; }
  startRecognition();
}
function stopRecognition() {
  // 듣는 중에 마이크 버튼을 다시 탭: 지금까지 말한 전체 문장으로 즉시 종료·채점
  if (!state.listening) return;
  finishRecognitionNow();
}

function startRecognition() {
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!SR) { toast('이 브라우저는 음성 인식을 지원하지 않아요. ⌨️ 텍스트로 체크를 써 주세요.'); return; }
  cancelSpeechSynth();
  stopMp3Audio();
  stopListeningAndTimer();
  koGuideToken++;   // 대기 중인 자동 마이크 콜백·오디오 onended 무효화
  clearTimeout(pendingAutoMicTimer); pendingAutoMicTimer = null;
  state.micNotice = ''; state.liveTranscript = '';
  const a = activeSess();
  if (!a) return;
  recogFinished = false;
  recogStopping = false;
  recogRestarts = 0;
  recogKind = a.kind;             // 'roleplay' | 'drill'
  resetRecogBuffer();
  state.listening = true; a.s.listening = true;
  render();
  if (!beginRecognitionInstance(false)) return;
  startCountdown();
  // 아무 말 없이 대기하는 경우: 넉넉히 8초 뒤 기존 안내 메시지
  clearTimeout(noSpeechTimer);
  noSpeechTimer = setTimeout(() => {
    noSpeechTimer = null;
    if (!state.listening || recogStopping || recogFinished) return;
    finishRecognitionNow();
  }, RECOG_NOSPEECH_MS);
}

function beginRecognitionInstance(isRestart) {
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const a = activeSess();
  if (!SR || !a || !state.listening || recogStopping || recogFinished) return false;
  const myId = ++recogInstanceId;
  recogInstFinals = {};
  recogInstInterim = {};
  let r = null;
  try {
    r = new SR();
    recog = r;
    r.lang = 'en-US';
    r.interimResults = true;
    r.continuous = true;          // 짧은 침묵에 끊기지 않도록 (종료는 silenceTimer·탭으로 관리)
    r.maxAlternatives = 3;
    r.onresult = (ev) => {
      if (myId !== recogInstanceId) return;
      if (!ev || !ev.results) return;
      const start = Math.max(0, typeof ev.resultIndex === 'number' ? ev.resultIndex : 0);
      const n = ev.results.length;
      for (let i = start; i < n; i++) {
        const res = ev.results[i];
        const alt = res && res[0];
        const txt = String((alt && alt.transcript) || '').trim();
        if (res && res.isFinal) {
          // 같은 인덱스의 확정 결과는 한 번만 반영 → 중복 단어('I want I want') 방지
          if (!Object.prototype.hasOwnProperty.call(recogInstFinals, i)) recogInstFinals[i] = txt;
          delete recogInstInterim[i];
        } else {
          recogInstInterim[i] = txt;
        }
      }
      updateLiveTranscriptUI();
      // 발화가 들어왔으니 무음 대기 타이머 해제, 침묵 자동 종료 타이머 재가동
      clearTimeout(noSpeechTimer); noSpeechTimer = null;
      armSilenceTimer();
    };
    r.onerror = (ev) => {
      if (myId !== recogInstanceId) return;
      const err = (ev && ev.error) || '';
      if (err === 'no-speech') {
        // 조용했음: onend가 이어서 오면 그쪽 판단에 맡긴다 (발화 있으면 종료, 없으면 재시작/8초 타이머)
        return;
      }
      if (err === 'aborted') {
        // 우리가 멈춘 게 아닌 중단 → 재시작하지 않고 지금까지 들린 대로 마무리
        if (state.listening && !recogStopping && !recogFinished) finishRecognitionNow();
        return;
      }
      let msg = '음성을 인식하지 못했어요. 다시 시도해 주세요.';
      if (err === 'not-allowed' || err === 'service-not-allowed') msg = '마이크 권한이 필요해요. 브라우저 주소창의 마이크 권한을 허용해 주세요.';
      else if (err === 'network') msg = '음성 인식 서버에 연결하지 못했어요. 잠시 후 다시 시도하거나 텍스트로 체크해 주세요.';
      else if (err === 'audio-capture') msg = '마이크를 찾지 못했어요. 마이크 연결을 확인해 주세요.';
      failRecognition(msg);
    };
    r.onend = () => {
      if (myId !== recogInstanceId) return;
      handleRecognitionEnd();
    };
    r.start();
    return true;
  } catch (e) {
    if (isRestart) {
      if (recogCombinedText()) finishRecognitionNow();
      else failRecognition('음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
    } else {
      failRecognition('음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
    }
    return false;
  }
}

function handleRecognitionEnd() {
  recog = null;
  if (recogFinished || recogStopping || !state.listening) return;
  // 사용자가 탭했거나 침묵 타이머가 끝난 게 아닌데 브라우저가 먼저 인식을 끝냈다
  // → 이번 인스턴스까지 들린 텍스트를 누적에 합치고, 상한 안이면 조용히 이어서 듣는다
  foldRecogInstance();
  updateLiveTranscriptUI();
  if (recogRestarts < RECOG_MAX_RESTARTS) {
    recogRestarts++;
    clearTimeout(recogRestartTimer);
    recogRestartTimer = setTimeout(() => {
      recogRestartTimer = null;
      if (!state.listening || recogStopping || recogFinished) return;
      beginRecognitionInstance(true);
    }, RECOG_RESTART_DELAY_MS);
    return;
  }
  // 재시작 상한 초과 → 지금까지 들린 문장으로 종료·채점
  finishRecognitionNow();
}

function failRecognition(msg) {
  recogFinished = true;
  recogStopping = true;
  recogInstanceId++;
  clearInterval(cdInterval); cdInterval = null;
  clearRecogTimers();
  resetRecogBuffer();
  recogRestarts = 0;
  const a = activeSess();
  state.listening = false;
  if (a && a.s) a.s.listening = false;
  if (recog) {
    try { recog.onresult = null; recog.onerror = null; recog.onend = null; recog.abort(); } catch (e) {}
    recog = null;
  }
  state.micNotice = msg; state.liveTranscript = '';
  render();
}

function finishRecognitionNow() {
  if (!state.listening) return;
  const text = recogCombinedText().trim();
  recogStopping = true;
  recogInstanceId++;
  clearInterval(cdInterval); cdInterval = null;
  clearRecogTimers();
  resetRecogBuffer();
  recogRestarts = 0;
  const a = activeSess();
  state.listening = false;
  if (a && a.s) a.s.listening = false;
  if (recog) {
    try { recog.onresult = null; recog.onerror = null; recog.onend = null; recog.abort(); } catch (e) {}
    recog = null;
  }
  finishRecognition(text);
}

function finishRecognition(textArg) {
  const text = String(textArg !== undefined ? textArg : (state.liveTranscript || '')).trim();
  state.liveTranscript = '';
  if (!text) {
    state.micNotice = '아무 말도 들리지 않았어요. 다시 말하거나 텍스트로 체크해 보세요.';
    render();
    return;
  }
  state.micNotice = '';
  gradeActive(text, 'mic');
}

/* ---------- countdown ---------- */
function countdownSecondsForActive() {
  const a = activeSess();
  let textForCount = '';
  if (a && a.kind === 'drill') {
    const it = drillItem();
    if (it) textForCount = applyName(it.final);
  } else if (a && a.kind === 'roleplay') {
    const scn = scnMap.get(a.s.id);
    if (scn) textForCount = rpTurn(scn, a.s).model;
  }
  const words = normalizeTokens(textForCount).length;
  return Math.max(6, Math.min(30, Math.ceil(words * 1.05)));
}
function startCountdown() {
  clearInterval(cdInterval); cdInterval = null;
  if (!store.settings.timer || !state.listening) return;
  cdTotalSec = countdownSecondsForActive();
  cdEndAt = Date.now() + cdTotalSec * 1000;
  updateCdUI(cdTotalSec, cdTotalSec);
  cdInterval = setInterval(() => {
    const left = (cdEndAt - Date.now()) / 1000;
    if (left <= 0) {
      clearInterval(cdInterval); cdInterval = null;
      updateCdUI(0, cdTotalSec);
      if (state.listening && (recog || recogRestartTimer)) {
        toast('⏱ 시간 종료!');
        finishRecognitionNow();
      }
      return;
    }
    updateCdUI(left, cdTotalSec);
  }, 100);
}
function updateCdUI(left, total) {
  if (typeof document === 'undefined') return;
  const fill = document.getElementById('cdFill');
  const txt = document.getElementById('cdText');
  if (!fill && !txt) return;
  const pct = total > 0 ? Math.max(0, Math.min(100, left / total * 100)) : 0;
  if (fill) fill.style.width = pct + '%';
  if (txt) txt.textContent = left > 0 ? `${left.toFixed(1)}s` : '0s';
}

/* =========================================================================
   7. GRADING ACTIONS
   ========================================================================= */
function gradeActive(spokenText, mode) {
  const a = activeSess();
  if (!a) return;
  cancelKoGuide();
  const s = a.s;
  const text = String(spokenText || '').trim();
  if (!text) return;
  if (a.kind === 'drill') {
    const no = s.nos[s.idx];
    const item = drillItem();
    if (!item) return;
    const g = gradeDrill(applyName(item.final), text);
    g.mode = mode; g.spokenText = text;
    s.grade = g;
    g.repInfo = registerDrillAttempt(no, s.stage, g.pass, g.ratio, mode);
    if (g.pass && s.stage === g.repInfo.finalStage && !g.repInfo.complete) {
      toast(`반복 ${g.repInfo.reps}/${g.repInfo.target} 완료 · 한 번 더 말해 볼게요 🔁`);
    }
    render();
  } else {
    const scn = scnMap.get(s.id);
    if (!scn) return;
    const t = rpTurn(scn, s);
    const kw = matchKeywordGroups(text, t.keywords, t.passAt);
    let g = Object.assign({ mode, spokenText: text, via: 'keywords' }, kw);
    if (!kw.pass && scn.kind === 'day' && t.model) {
      // 미숨영 Day별: 핵심 키워드가 조금 모자라도 원문 문장(대안 포함)과 80% 이상 비슷하면 통과
      const gd = gradeDrill(applyName(t.model), text);
      if (gd.pass) g = Object.assign(g, { pass: true, via: 'sentence', sentRatio: gd.exactRatio });
    }
    s.grade = g;
    if (g.pass) { markScenarioTurn(scn, s.turnIdx); toast('통과! 다음 턴으로 넘어가요 👏'); }
    render();
  }
}

function markScenarioTurn(scn, idx) {
  const rec = store.scenario[scn.id] || { done: false, reached: 0 };
  if (idx + 1 > rec.reached) rec.reached = idx + 1;
  store.scenario[scn.id] = rec;
  saveStore();
}

function selfCheck(pass) {
  const a = activeSess();
  if (!a) return;
  const s = a.s;
  cancelKoGuide();
  stopListeningAndTimer();
  state.sheet = null;
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  state.micNotice = ''; state.liveTranscript = '';
  if (a.kind === 'drill') {
    const no = s.nos[s.idx];
    const item = drillItem();
    if (!item) return;
    if (pass) {
      const g = { ratio: 100, exactRatio: 1, pass: true, mode: 'self', spokenText: '', alt: applyName(item.final), parsed: parseDisplay(applyName(getAlternatives(item.final)[0] || item.final)), align: null, extra: [], matchedReq: 0, reqCount: 0 };
      g.repInfo = registerDrillAttempt(no, s.stage, true, 100, 'self');
      s.grade = g;
    } else {
      registerDrillAttempt(no, s.stage, false, 0, 'self');
      s.grade = null; s.transcript = ''; s.textMode = false;
      toast('다시 볼 문장으로 담아뒀어요 🔁');
    }
    render();
  } else {
    const scn = scnMap.get(s.id);
    if (!scn) return;
    const t = rpTurn(scn, s);
    if (pass) {
      s.grade = { matched: t.keywords.map(() => true), matchedCount: t.keywords.length, total: t.keywords.length, ratio: 1, need: 1, pass: true, mode: 'self', spokenText: '' };
      markScenarioTurn(scn, s.turnIdx);
      toast('통과! 다음 턴으로 넘어가요 👏');
    } else {
      s.grade = null; s.transcript = ''; s.textMode = false;
      toast('다시 한 번 말해 볼게요!');
    }
    render();
  }
}

function drillRetry() {
  const d = state.drill;
  if (!d) return;
  cancelKoGuide();
  stopListeningAndTimer();
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  state.micNotice = ''; state.liveTranscript = '';
  d.grade = null; d.transcript = ''; d.textMode = false; d.textDraft = ''; d.revealed = false; d.hint = false; d.nonce++;
  render();
}
function drillSetStage(stage) {
  const d = state.drill;
  if (!d) return;
  cancelKoGuide();
  stopListeningAndTimer();
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  state.micNotice = ''; state.liveTranscript = '';
  state.sheet = null;
  d.stage = stage; d.grade = null; d.transcript = ''; d.textMode = false; d.textDraft = ''; d.revealed = false; d.hint = false; d.nonce++;
  saveSessionPos();
  render();
}
function drillNextStage() {
  const d = state.drill;
  if (!d) return;
  const item = drillItem();
  const finalStage = item ? stagePlanOf(item).length : 1;
  if (d.stage < finalStage) drillSetStage(d.stage + 1);
}
function drillNextSentence() {
  const d = state.drill;
  if (!d) return;
  cancelKoGuide();
  stopListeningAndTimer();
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  state.micNotice = ''; state.liveTranscript = '';
  state.sheet = null;
  if (d.idx < d.nos.length - 1) {
    d.idx++; d.stage = 1; d.grade = null; d.hint = false; d.revealed = false;
    d.transcript = ''; d.textMode = false; d.textDraft = ''; d.nonce++;
    d.cleared = { 1: false, 2: false, 3: false, 4: false, 5: false };
    d.reps = 0;
    saveSessionPos();
    render();
    window.scrollTo(0, 0);
  } else {
    d.done = true;
    saveSessionPos(true);
    render();
    window.scrollTo(0, 0);
  }
}

function drillPrevSentence() {
  // 이전 문장으로 돌아가기 — 그 문장은 1단계부터 새로 시작한다
  const d = state.drill;
  if (!d || d.idx <= 0) return;
  cancelKoGuide();
  stopListeningAndTimer();
  if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  state.micNotice = ''; state.liveTranscript = '';
  state.sheet = null;
  d.idx--; d.stage = 1; d.grade = null; d.hint = false; d.revealed = false;
  d.transcript = ''; d.textMode = false; d.textDraft = ''; d.nonce++;
  d.cleared = { 1: false, 2: false, 3: false, 4: false, 5: false };
  d.reps = 0;
  saveSessionPos();
  render();
  window.scrollTo(0, 0);
}

function drillRestart() {
  const d = state.drill;
  if (!d) return;
  stopAllAudio();
  state.sheet = null;
  state.micNotice = ''; state.liveTranscript = '';
  state.autoKey = ''; state.autoKoKey = '';
  if (!d.key) d.key = drillKeyFor(d);
  if (store.drillProgress && typeof store.drillProgress === 'object' && store.drillProgress[d.key]) delete store.drillProgress[d.key];
  if (store.lastSession && store.lastSession.key === d.key) store.lastSession = null;
  d.idx = 0; d.stage = 1; d.cleared = sanitizeCleared(null); d.reps = 0; d.results = [];
  d.grade = null; d.transcript = ''; d.textMode = false; d.textDraft = ''; d.revealed = false; d.hint = false; d.nonce++;
  d.variants = newDrillVariants(d.nos);   // 처음부터 다시 시작하면 빈칸 예시도 새로 뽑는다
  saveStore();
  saveSessionPos();
  render();
  window.scrollTo(0, 0);
  toast('처음부터 다시 시작해요');
}

function startDrill(title, nos, meta) {
  if (!nos || !nos.length) { toast('연습할 문장이 없어요.'); return; }
  stopAllAudio();
  state.sheet = null;
  state.tab = 'drill';
  state.drill = makeDrill(title, nos.slice(), meta || {});
  state.drill.variants = newDrillVariants(state.drill.nos);   // 세션 시작 때 빈칸 문장마다 랜덤 옵션 선택
  state.drill.key = drillKeyFor(state.drill);
  state.autoKey = '';
  state.autoKoKey = '';
  saveSessionPos();
  render();
  window.scrollTo(0, 0);
}

function rpNextTurn() {
  const r = state.roleplay;
  if (!r) return;
  const scn = scnMap.get(r.id);
  if (!scn) return;
  const g = r.grade;
  if (!g || !g.pass) return;
  r.log.push({ text: g.mode === 'self' ? '' : (g.spokenText || ''), pass: true });
  stopListeningAndTimer();
  stopMp3Audio();
  cancelSpeechSynth();
  state.micNotice = ''; state.liveTranscript = '';
  state.sheet = null;
  if (r.turnIdx >= scn.turns.length - 1) {
    r.done = true;
    const rec = store.scenario[r.id] || { done: false, reached: 0 };
    rec.done = true; rec.reached = scn.turns.length; rec.ts = Date.now();
    store.scenario[r.id] = rec;
    saveStore();
    render();
    window.scrollTo(0, 0);
    return;
  }
  r.turnIdx++; r.grade = null; r.showKr = false; r.showHint = false; r.showModel = false;
  r.textMode = false; r.textDraft = ''; r.transcript = '';
  state.autoKey = '';
  render();
  window.scrollTo(0, 0);
}

/* =========================================================================
   8. RENDER
   ========================================================================= */
function render() {
  if (typeof document === 'undefined') return;
  applyTheme();
  const app = document.getElementById('app');
  if (!app) return;
  const tab = state.tab;
  const dark = isDark();
  const focus = isFocusScreen();
  try { document.body.classList.toggle('focus-screen', !!focus); } catch (e) {}
  if (focus) {
    // 드릴·롤플레이 실행 중에는 글로벌 헤더·하단 탭바를 숨기고 한 화면(100dvh)에 맞춘다
    app.innerHTML = `<main class="main focus-main">${renderMain()}</main>${renderSheet()}`;
    afterRender();
    return;
  }
  app.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <div class="brand-icon">🎙️</div>
        <div>
          <div class="brand-name">널스픽</div>
          <div class="brand-sub">간호사 영어 스피킹 드릴 · NurSpeak</div>
        </div>
      </div>
      <div class="topbar-right">
        <button class="theme-btn" data-action="toggle-theme" aria-label="${dark ? '라이트 모드로 전환' : '다크 모드로 전환'}" title="${dark ? '라이트 모드' : '다크 모드'}">${dark ? '☀️' : '🌙'}</button>
        <button class="profile-chip" data-action="open-settings" aria-label="프로필 설정">
          <span class="avatar">${esc(profileLabel().slice(0, 1).toUpperCase())}</span>
          <span class="profile-name">${esc(profileLabel())}</span>
          <span class="caret">▾</span>
        </button>
      </div>
    </header>
    <main class="main">${renderMain()}</main>
    <nav class="tabbar" aria-label="주요 메뉴">
      <div class="tabbar-inner">
        <button class="tab ${tab === 'drill' ? 'active' : ''}" data-action="tab" data-tab="drill"><span class="tab-ico">🎯</span><span>스피킹 드릴</span></button>
        <button class="tab ${tab === 'roleplay' ? 'active' : ''}" data-action="tab" data-tab="roleplay"><span class="tab-ico">🎭</span><span>롤플레이</span></button>
        <button class="tab ${tab === 'settings' ? 'active' : ''}" data-action="tab" data-tab="settings"><span class="tab-ico">⚙️</span><span>설정</span></button>
      </div>
    </nav>${renderSheet()}`;
  afterRender();
}

function renderMain() {
  if (state.tab === 'drill') {
    if (state.drill) return state.drill.done ? renderDrillSummary() : renderDrill();
    return renderHome();
  }
  if (state.tab === 'roleplay') return state.roleplay ? renderRoleplay() : renderScenarios();
  return renderSettings();
}

function afterRender() {
  const a = activeSess();
  if (a && a.s.textMode) {
    const inp = document.getElementById('textInput');
    if (inp && document.activeElement !== inp) {
      inp.value = a.s.textDraft || '';
      try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
    }
  }
  if (state.listening) updateCdUI(0, 0); // countdown UI filled by interval
  maybeAutoSpeak();
  maybeStage3Guide();
}

/* ---------- HOME ---------- */
function continueCardHtml() {
  const info = resumeInfo(store.lastSession);
  if (!info) return '';
  return `
  <div class="continue-card" role="region" aria-label="이어하기">
    <div class="cc-head">
      <span class="c-label">▶ 이어하기</span>
      <button class="cc-close" data-action="dismiss-session" aria-label="이어하기 카드 닫기">✕</button>
    </div>
    <div class="c-title">${esc(info.title)}</div>
    <div class="c-meta">${esc(sessionMetaText(info))}</div>
    <div class="cc-actions">
      <button class="cc-btn primary" data-action="resume-session">▶ 이어서 하기</button>
      <button class="cc-btn ghost" data-action="restart-session">처음부터</button>
    </div>
  </div>`;
}

function renderHome() {
  const weak = weakNos().length, fav = favNos().length;
  return `
  <section class="hero">
    <div class="hero-hello"><b>${esc(profileLabel())}</b>님, 오늘은 어떤 문장을 입에 익힐까요?</div>
    <div class="search-wrap">
      <span class="s-ico">🔍</span>
      <input id="searchInput" type="search" placeholder="검색: 노티, 인계, IV, pain…" value="${esc(state.search)}" autocomplete="off" enterkeyhint="search" aria-label="문장 검색">
      <button id="searchClear" class="search-clear ${state.search ? '' : 'hidden'}" data-action="search-clear" aria-label="검색어 지우기">✕</button>
    </div>
  </section>
  <div class="home-controls">
    <div class="seg" role="tablist" aria-label="파트 선택">
      <button class="${state.partFilter === 0 ? 'on' : ''}" data-action="set-part" data-part="0">전체</button>
      <button class="${state.partFilter === 1 ? 'on' : ''}" data-action="set-part" data-part="1">미숨영</button>
      <button class="${state.partFilter === 2 ? 'on' : ''}" data-action="set-part" data-part="2">100챌</button>
    </div>
  </div>
  ${continueCardHtml()}
  <div class="topic-wrap">
    <div class="topic-head">
      <span class="th-label">🔎 주제별 복습</span>
      <span class="th-sub">복습할 때 칩을 누르면 그 주제만 모아요 · 진도는 아래 Day 카드로</span>
    </div>
    <div class="topic-chips" role="group" aria-label="주제별 빠른 필터">
      ${TOPIC_FILTERS.map(t => `<button class="topic-chip ${state.topic === t.id ? 'on' : ''}" data-action="pick-topic" data-topic="${t.id}">#${t.label} <b>${topicCount(t.id)}</b></button>`).join('')}
    </div>
  </div>
  <div class="quick-grid">
    <button class="quick-card weak" data-action="start-weak">
      <span class="q-ico">🔁</span>
      <span><span class="q-label">약점·오답 복습</span><br><span class="q-num">${weak}문장</span></span>
    </button>
    <button class="quick-card fav" data-action="start-fav">
      <span class="q-ico">⭐</span>
      <span><span class="q-label">즐겨찾기</span><br><span class="q-num">${fav}문장</span></span>
    </button>
  </div>
  <div id="homeDynamic">${renderHomeDynamic()}</div>`;
}

function renderHomeDynamic() {
  const q = state.search.trim();
  if (q) {
    const items = filteredSearchItems();
    if (!items.length) {
      return `<div class="empty">
        <span class="e-ico">🔍</span>
        <b>“${esc(q)}”</b> 검색 결과가 없어요.
        <div class="suggest-row">
          ${['노티', '인계', 'IV', 'pain', 'SBAR', '혈압'].map(s => `<button data-action="search-suggest" data-q="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
      </div>`;
    }
    const preview = items.slice(0, 40);
    return `
    <div class="search-head">
      <div class="sh-line">“<b>${esc(q)}</b>” 검색 결과 <b>${items.length}</b>문장</div>
      <button class="btn primary big" data-action="start-search">▶ 이 문장들로 드릴 시작</button>
    </div>
    <ul class="search-list">
      ${preview.map(it => { const dit = displayItem(it); return `
      <li class="search-item">
        <div class="si-en" lang="en">${highlight(applyName(dit.final), q)}</div>
        <div class="si-kr">${highlight(applyName(dit.kr), q)}</div>
        <div class="si-meta">
          <span class="chip part${it.part}">${partName(it.part)}</span>
          <span class="chip">${fmtDay(it.part, it.day)}</span>
          ${it.dayTitle ? `<span class="chip ghost">${esc(it.dayTitle)}</span>` : ''}
          ${store.progress[it.no] && store.progress[it.no].wrong ? '<span class="chip bad">🔁 약점</span>' : ''}
          ${itemComplete(it.no) ? '<span class="chip ok">✓ 완료</span>' : ''}
        </div>
      </li>`; }).join('')}
    </ul>
    ${items.length > preview.length ? `<div class="empty">…외 ${items.length - preview.length}문장</div>` : ''}`;
  }
  const days = DATA.days.filter(d => state.partFilter === 0 || d.part === state.partFilter);
  const topic = topicDef(state.topic);
  if (topic) {
    const nos = topicNos(topic.id);
    const items = nos.map(no => byNo.get(no)).filter(Boolean);
    const preview = items.slice(0, 40);
    return `
    <div class="topic-panel card">
      <div class="tp-head">
        <div class="tp-title">#${esc(topic.label)} <span class="tp-count">${items.length}문장</span></div>
        <button class="tp-close" data-action="pick-topic" data-topic="${esc(topic.id)}">✕ 닫기</button>
      </div>
      <div class="tp-desc">Day 제목·주제 배지·상황 메모·문장 속 키워드로 자동으로 모은 문장이에요. 복습할 때 바로 드릴을 시작해 보세요.</div>
      ${items.length ? `<button class="btn primary big" data-action="start-topic" data-topic="${esc(topic.id)}">▶ 이 주제로 드릴 시작 (${items.length}문장)</button>` : `<div class="muted" style="font-size:13px">이 파트에는 해당 주제 문장이 없어요. 위에서 ‘전체’를 눌러 보세요.</div>`}
    </div>
    ${preview.length ? `<ul class="search-list">${preview.map(it => { const dit = displayItem(it); return `
      <li class="search-item">
        <div class="si-en" lang="en">${esc(applyName(dit.final))}</div>
        <div class="si-kr">${esc(applyName(dit.kr))}</div>
        <div class="si-meta">
          <span class="chip part${it.part}">${partName(it.part)}</span>
          <span class="chip">${fmtDay(it.part, it.day)}</span>
          ${it.kw ? `<span class="chip brand">${esc(applyName(it.kw))}</span>` : ''}
          ${store.progress[it.no] && store.progress[it.no].wrong ? '<span class="chip bad">🔁 약점</span>' : ''}
          ${itemComplete(it.no) ? '<span class="chip ok">✓ 완료</span>' : ''}
        </div>
      </li>`; }).join('')}</ul>${items.length > preview.length ? `<div class="empty">…외 ${items.length - preview.length}문장</div>` : ''}` : ''}
    <div class="empty" style="padding:14px 0 4px"><button class="btn ghost" data-action="pick-topic" data-topic="${esc(topic.id)}">← Day 목록 보기</button></div>`;
  }
  return `
  <div class="section-title">
    <h2>📅 Day별 드릴 <span style="font-weight:600;font-size:12px;color:var(--muted)">진도 나갈 때</span></h2>
    <span class="sub">${days.length}일 · 문장을 고르면 바로 시작해요</span>
  </div>
  <div class="day-list">
    ${days.map(d => {
      const nos = dayIndex.get(d.part + '-' + d.day) || [];
      let done = 0;
      for (const no of nos) { if (itemComplete(no)) done++; }
      const pct = nos.length ? Math.round(done / nos.length * 100) : 0;
      return `
      <button class="day-card" data-action="start-day" data-part="${d.part}" data-day="${d.day}">
        <div class="d-top">
          <span class="chip part${d.part}">${partName(d.part)}</span>
          <span class="d-num">${fmtDay(d.part, d.day)}</span>
          ${d.tips && d.tips.length ? '<span class="chip amber" title="Day 꿀팁 있음">💡 꿀팁</span>' : ''}
          ${pct === 100 ? '<span class="d-done">✓ 완료</span>' : ''}
        </div>
        <div class="d-title">${esc(d.title)}</div>
        <div class="d-meta"><span><b>${nos.length}</b>문장</span><span>${done}/${nos.length} 완료 · <b>${pct}%</b></span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </button>`;
    }).join('')}
  </div>`;
}

function updateHomeDynamic() {
  const dyn = document.getElementById('homeDynamic');
  if (dyn) dyn.innerHTML = renderHomeDynamic();
  const clr = document.getElementById('searchClear');
  if (clr) clr.classList.toggle('hidden', !state.search);
}

/* ---------- DRILL ---------- */
function isRepComplete(item) {
  const d = state.drill;
  if (!d) return false;
  return (d.reps || 0) >= repTargetActive(item);
}

/* 현재 문장 부가 정보 — 기본은 한 줄 칩 스트립, 자세한 내용은 바텀시트로 연다 */
function drillMetaChips(item, tipInfo) {
  const d = state.drill;
  const st = d.stage;
  const plan = stagePlanOf(item);
  const totalStages = plan.length;
  const isFav = !!(store.progress[item.no] && store.progress[item.no].fav);
  const isWrong = !!(store.progress[item.no] && store.progress[item.no].wrong);
  const showTips = item.tips && item.tips.length && (st < totalStages || d.revealed || d.grade);
  const bits = [];
  bits.push(`<button class="chip-btn star ${isFav ? 'on' : ''}" data-action="toggle-star" aria-label="즐겨찾기">${isFav ? '⭐' : '☆'}</button>`);
  bits.push(`<button class="chip-btn ${isWrong ? 'on' : ''}" data-action="toggle-wrong" aria-label="약점 표시">🔁</button>`);
  if (tipInfo && tipInfo.hasDayTips) bits.push(`<button class="chip-btn amber" data-action="open-sheet" data-sheet="daytips">💡 Day 꿀팁</button>`);
  if (showTips) bits.push(`<button class="chip-btn amber" data-action="open-sheet" data-sheet="tips">💡 표현 팁</button>`);
  if (item.variantCount) bits.push(`<span class="chip" title="이번 세션에 랜덤으로 고른 빈칸 예시">🎲 예시 ${item.variantIdx + 1}/${item.variantCount}</span>`);
  if (item.resp) bits.push(`<button class="chip-btn green" data-action="open-sheet" data-sheet="resp">👂 상대 대답</button>`);
  if (item.speaker) bits.push(`<span class="chip brand">🗣 ${esc(item.speaker)}</span>`);
  if (item.note || item.group || item.kw) bits.push(`<button class="chip-btn" data-action="open-sheet" data-sheet="context">📋 상황 메모</button>`);
  bits.push(`<button class="chip-btn ghost" data-action="next-sentence" aria-label="다음 문장으로 건너뛰기">⏭ 건너뛰기</button>`);
  return `<div class="ds-meta" aria-label="문장 정보와 도움말">${bits.join('')}</div>`;
}

/* 바텀시트 — Day 꿀팁 · 표현 팁 · 상대 대답 · 상황 메모 · 롤플레이 설정 */
/* ☰ 드릴 도구 메뉴 — 화면에서 접은 모든 기능을 한 탭으로 연다 */
function renderDrillMenu(it) {
  const d = state.drill;
  if (!d || !it) return '';
  const st = d.stage;
  const plan = stagePlanOf(it);
  const total = plan.length;
  const isWrong = !!(store.progress[it.no] && store.progress[it.no].wrong);
  const dayRec = dayMap.get(it.part + '-' + it.day);
  const dayTips = (dayRec && dayRec.tips) || [];
  const tips = it.tips || [];
  const canTips = tips.length && (st < total || d.revealed || d.grade);
  const rate = store.settings.rate;
  const sw = (on) => `<span class="switch ${on ? 'on' : ''}" aria-hidden="true"></span>`;
  const swRow = (action, on, label, sub) => `<button class="mn-row" role="switch" aria-checked="${on ? 'true' : 'false'}" data-action="${action}"><span class="mn-row-t">${label}${sub ? `<small>${sub}</small>` : ''}</span>${sw(on)}</button>`;
  let h = '<div class="mn">';

  h += `<div class="mn-sec">
    <div class="mn-h">단계 <small>탭해서 바로 이동해요</small></div>
    <div class="mn-stages" style="grid-template-columns:repeat(${total},1fr)">
      ${plan.map(p => `<button class="mn-stage ${st === p.stage ? 'on' : ''} ${d.cleared[p.stage] ? 'cleared' : ''}" data-action="set-stage" data-stage="${p.stage}" aria-label="${p.stage}/${total}단계 · ${esc(stageInfo(p.stage, plan).short)}"><b>${d.cleared[p.stage] ? '✓' : p.stage}</b><span>${esc(stageInfo(p.stage, plan).short)}</span></button>`).join('')}
    </div>
  </div>`;

  h += '<div class="mn-sec"><div class="mn-h">이 문장</div><div class="mn-grid">';
  if (tips.length) {
    h += canTips
      ? `<button class="mn-tile" data-action="open-sheet" data-sheet="tips">💡 표현 팁</button>`
      : `<button class="mn-tile off" disabled>💡 표현 팁<small>정답을 본 뒤에 열려요</small></button>`;
  }
  if (dayTips.length) h += `<button class="mn-tile" data-action="open-sheet" data-sheet="daytips">💡 Day 꿀팁</button>`;
  if (it.resp) h += `<button class="mn-tile" data-action="open-sheet" data-sheet="resp">👂 상대 대답</button>`;
  if (it.note || it.group || it.kw) h += `<button class="mn-tile" data-action="open-sheet" data-sheet="context">📋 상황 메모</button>`;
  h += `<button class="mn-tile ${isWrong ? 'on' : ''}" data-action="toggle-wrong">🔁 ${isWrong ? '약점 표시됨' : '약점 표시'}</button>`;
  h += '</div>';
  if (it.variantCount) {
    h += `<div class="mn-var">
      <div class="mn-var-h">🎲 예시 바꾸기 <small>지금 ${it.variantIdx + 1}/${it.variantCount} · 빈칸 위치가 다른 같은 뜻 문장</small></div>
      <div class="mn-var-row">${Array.from({ length: it.variantCount }, (_, i) => `<button class="mn-vi ${it.variantIdx === i ? 'on' : ''}" data-action="set-variant" data-vi="${i}" aria-pressed="${it.variantIdx === i}" aria-label="예시 ${i + 1}/${it.variantCount}">${i + 1}</button>`).join('')}</div>
    </div>`;
  }
  h += '</div>';

  h += `<div class="mn-sec">
    <div class="mn-h">연습 도구</div>
    <div class="mn-2col">
      <button class="mn-tile ${d.textMode ? 'on' : ''}" data-action="toggle-text">⌨️ 텍스트로 체크</button>
      <button class="mn-tile" data-action="speak-english-hint">🔊 영어로 듣기</button>
      <button class="mn-tile ok" data-action="self-pass">✅ 알아요</button>
      <button class="mn-tile" data-action="self-fail">🔁 다시</button>
    </div>
    ${swRow('toggle-repeat', store.settings.repeatMode !== false, '🔁 반복 모드', '마지막 단계에서 목표 횟수만큼 반복해요 (8단어 이하 1회 · 9~13단어 2회 · 14단어 이상 3회)')}
  </div>`;

  h += `<div class="mn-sec">
    <div class="mn-h">설정</div>
    ${swRow('toggle-theme', isDark(), isDark() ? '🌙 다크 모드' : '☀️ 라이트 모드', `탭해서 ${isDark() ? '라이트' : '다크'} 모드로 전환`)}
    <div class="mn-row mn-row-static"><span class="mn-row-t">🐢 듣기 속도</span><div class="rate-seg mn-rate" role="group" aria-label="듣기 속도">${[0.8, 1, 1.2].map(r => `<button class="${rateIsOn(r, rate) ? 'on' : ''}" data-action="set-rate" data-rate="${r}">${r === 1 ? '1x' : r + 'x'}</button>`).join('')}</div></div>
    ${swRow('toggle-koguide', !!store.settings.koGuide, '🇰🇷 한국어 음성 안내', '2단계부터 뜻을 먼저 읽어 주고 마이크를 자동 대기해요')}
    ${swRow('toggle-autospeak', !!store.settings.autoSpeak, '🔊 자동 듣기', '1단계 문장을 자동으로 들려주고 마이크를 자동 대기해요')}
    ${swRow('toggle-timer', !!store.settings.timer, '⏱ 카운트다운 타이머', '말하기 시작하면 문장 길이에 맞춰 자동으로 끝내요')}
  </div>`;

  h += `<div class="mn-sec mn-end"><button class="mn-restart" data-action="drill-restart">↺ 처음부터 다시 시작</button></div>`;
  h += '</div>';
  return h;
}

function renderSheet() {
  const kind = state.sheet;
  if (!kind) return '';
  const it = drillItem();
  let title = '', body = '';
  if (kind === 'menu' && state.drill && it) {
    return `<div class="sheet-backdrop" data-action="close-sheet">
    <div class="sheet mn-sheet" role="dialog" aria-modal="true" aria-label="드릴 도구">
      <div class="sheet-head">
        <div class="sheet-title">드릴 도구 <span class="mn-title-sub">${esc(fmtDay(it.part, it.day))}</span></div>
        <button class="sheet-close" data-action="close-sheet">닫기 ✕</button>
      </div>
      <div class="sheet-body mn-body">${renderDrillMenu(it)}</div>
    </div>
  </div>`;
  }
  if (kind === 'daytips' && state.drill && it) {
    const dayRec = dayMap.get(it.part + '-' + it.day);
    const tips = (dayRec && dayRec.tips) || [];
    if (!tips.length) return '';
    title = `💡 ${fmtDay(it.part, it.day)} 꿀팁 · ${esc(it.dayTitle || '')}`;
    body = `<ul>${tips.map(t => `<li>${mdBold(applyName(t))}</li>`).join('')}</ul>`;
  } else if (kind === 'tips' && state.drill && it) {
    if (!it.tips || !it.tips.length) return '';
    title = '💡 표현 팁';
    body = `<ul>${it.tips.map(t => `<li>${mdBold(applyName(t))}</li>`).join('')}</ul>`;
  } else if (kind === 'resp' && state.drill && it) {
    title = `👂 ${esc(it.respHeader || '이런 대답이 들려올 거예요')}`;
    body = `<div class="expr-badge resp"><span class="eb-ico">👂</span><div><b>${esc(it.respHeader || '이런 대답이 들려올 거예요')}</b><span> 이 문장은 내가 하는 말이 아니라 <b>상대방이 이어서 해올 대답</b>이에요. 듣고 바로 반응할 수 있게 익혀 둬요.</span></div></div>`;
  } else if (kind === 'context' && state.drill && it) {
    title = '📋 상황 메모';
    const bits = [];
    if (it.speaker) bits.push(`<div><b>🗣 말하는 사람</b> · ${esc(it.speaker)}</div>`);
    if (it.kw) bits.push(`<div><b>🏷 주제</b> · ${esc(applyName(it.kw))}</div>`);
    if (it.note) bits.push(`<div><b>📍 상황 메모</b><br>${esc(applyName(it.note))}</div>`);
    if (it.group) bits.push(`<div><b>🗂 비슷한 상황</b><br>${esc(applyName(it.group))}</div>`);
    body = bits.join('');
  } else if (kind === 'setting' && state.roleplay) {
    const scn = scnMap.get(state.roleplay.id);
    if (!scn) return '';
    title = '🏥 상황 설정';
    body = `<div>${esc(applyName(scn.setting))}</div>`;
  } else if (kind === 'word' && state.word) {
    const w = state.word;
    title = '🔤 단어 발음';
    const ipaHtml = w.ipa
      ? `<div class="wi-ipa" lang="en">${esc(w.ipa)}</div>`
      : (w.loading ? `<div class="wi-ipa loading">발음기호를 찾는 중…</div>` : `<div class="wi-ipa missing">발음기호를 찾지 못했어요. (오프라인일 수 있어요)</div>`);
    body = `<div class="word-info">
      <div class="wi-head">
        <div class="wi-word" lang="en">${esc(w.surface || w.word)}</div>
        <button class="ctrl-btn primary" data-action="speak-word"><span>🔊</span>단어 듣기</button>
      </div>
      ${ipaHtml}
      <div class="wi-note">미국식 영어(en-US) 기준 · 표시된 단어만 탭할 수 있어요</div>
    </div>`;
  } else {
    return '';
  }
  return `<div class="sheet-backdrop" data-action="close-sheet">
    <div class="sheet ${kind === 'word' ? 'sheet-word' : ''}" role="dialog" aria-modal="true" aria-label="도움말">
      <div class="sheet-head">
        <div class="sheet-title">${title}</div>
        <button class="sheet-close" data-action="close-sheet">닫기 ✕</button>
      </div>
      <div class="sheet-body">${body}</div>
    </div>
  </div>`;
}

/* ---------- 미니멀 드릴 화면(rd-*) : 문장 카드 + 3개 도크, 나머지 도구는 ☰ 메뉴로 ---------- */
function rdStageChip(item) {
  const d = state.drill, st = d.stage, plan = stagePlanOf(item), total = plan.length;
  if (d.grade) {
    const g = d.grade;
    if (g.mode === 'self') return { cls: g.pass ? 'ok' : 'bad', text: g.pass ? '✓ 스스로 통과!' : '↻ 다시 한 번!' };
    const pct = `${g.ratio}%`;
    return {
      cls: g.pass ? 'ok' : 'bad',
      text: g.pass ? `✓ ${g.exactRatio >= 0.999 ? '완벽해요!' : '잘했어요!'} ${pct}` : `↻ ${g.exactRatio >= 0.5 ? '거의 다 왔어요!' : '다시 한 번!'} ${pct}`
    };
  }
  const tick = (d.cleared[st] && st < total) ? '✓ ' : '';
  if (st <= 1) return { cls: 'stage', text: `${tick}1/${total} · 따라 말하기` };
  if (st >= total) return { cls: 'stage', text: `${tick}${total}/${total} · 실전 인출` };
  return { cls: 'stage', text: `${tick}${st}/${total} · ${plan[st - 1].pct}% 빈칸` };
}

/* 카드 가운데 문장 영역 — 기존 renderSentenceCard 와 같은 규칙(내용어 우선 빈칸·채점 표시·힌트·정답) */
function rdSentenceBody(item) {
  const d = state.drill;
  const st = d.stage;
  const finalTxt = applyName(item.final);
  const krTxt = applyName(item.kr || '');
  const longCls = finalTxt.length > 140 ? ' long xlong' : (finalTxt.length > 70 ? ' long' : '');
  const plan = stagePlanOf(item);
  const totalStages = plan.length;
  let html = '';
  if (d.grade) {
    if (d.grade.mode === 'self') {
      html += `<p class="sentence${longCls}" lang="en">${tapWords(finalTxt)}</p><p class="kr-line">${esc(krTxt)}</p>`;
    } else {
      html += `<p class="sentence${longCls}" lang="en">${renderGradedChunks(d.grade)}</p>`;
      html += `<p class="kr-line">${esc(krTxt)}</p>`;
    }
    if (st >= totalStages && d.revealed && d.grade.mode !== 'self') {
      html += `<div class="hint-box"><span class="hb-label">정답 문장</span><span lang="en">${tapWords(finalTxt)}</span></div>`;
    }
  } else if (st === 1) {
    html += `<p class="sentence${longCls}" lang="en">${tapWords(finalTxt)}</p><p class="kr-line">${esc(krTxt)}</p>`;
  } else if (st < totalStages) {
    // 중간 단계: 단계별 % 만큼 빈칸 (2단계 가볍게 → 3·4단계 촘촘하게)
    const stagePct = plan[st - 1].pct;
    const rawPrimary = applyName(item.final);
    const { parsed, chosen } = makeBlanks(rawPrimary, item.no, stagePct, { stage: st, plan });
    const chunksHtml = parsed.chunks.map((ck, i) => {
      if (chosen.has(i)) {
        if (d.hint) return `<span class="chunk blankbox filled">${esc(ck.text)}</span>`;
        const tp = splitTrailingPunct(ck.text);
        return `<span class="chunk blankbox">____</span>${esc(tp.tail)}`;
      }
      return `<span class="chunk">${tapWords(ck.text)}</span>`;
    }).join(' ');
    html += `<p class="sentence${longCls}" lang="en">${chunksHtml}</p>`;
    html += `<p class="kr-line">${esc(krTxt)}</p>`;
    if (d.hint) {
      const words = parsed.chunks.filter((ck, i) => chosen.has(i)).map(ck => ck.text).join(', ');
      html += `<div class="hint-box"><span class="hb-label">힌트 · 빈칸 단어</span><span lang="en">${esc(words)}</span></div>`;
    }
  } else { // 마지막 단계: 한국어 뜻만 (100% 가림)
    if (d.revealed) {
      html += `<p class="sentence${longCls}" lang="en">${tapWords(finalTxt)}</p><p class="kr-line">${esc(krTxt)}</p>`;
    } else {
      html += `<span class="prompt-tag">🇰🇷 뜻만 보고 영어로 말해 보세요</span>`;
      html += `<p class="kr-line big">${esc(krTxt)}</p>`;
      if (d.hint) {
        const rawPrimary = applyName(item.final);
        html += `<div class="hint-box"><span class="hb-label">첫 글자 힌트</span><span lang="en">${esc(firstLetterHint(rawPrimary))}</span></div>`;
      }
    }
  }
  return html;
}

/* 카드 아래 조용한 텍스트 도구 2~3개 — 듣기 · 힌트 · 정답(단계에 따라) */
function rdInlineTools(item) {
  const d = state.drill, st = d.stage, plan = stagePlanOf(item), total = plan.length;
  const bits = [];
  const add = (action, label, on) => bits.push(`<button class="rd-tool ${on ? 'on' : ''}" data-action="${action}">${label}</button>`);
  if (d.grade) {
    add('speak-sentence', '🔊 다시 듣기');
  } else if (st === 1) {
    add('speak-sentence', '🔊 듣기');
  } else if (st < total) {
    add('speak-ko', '🇰🇷 뜻 듣기');
    add('speak-english-hint', '🔊 영어 힌트');
    add('toggle-hint', d.hint ? '🙈 힌트 숨기기' : '💡 힌트', d.hint);
  } else if (!d.revealed) {
    add('speak-ko', '🇰🇷 뜻 듣기');
    add('toggle-hint', d.hint ? '🙈 첫 글자 숨기기' : '💡 첫 글자', d.hint);
    add('toggle-reveal', '👀 정답 보기');
  } else {
    add('speak-sentence', '🔊 다시 듣기');
    add('toggle-reveal', '🙈 정답 숨기기');
  }
  if (!bits.length) return '';
  return `<div class="rd-tools">${bits.join('<span class="rd-dot" aria-hidden="true">·</span>')}</div>`;
}

/* 하단 도크 — 말하기 캡슐(마이크) + 이전/다음, 상태가 있으면 한 줄 안내 */
function rdDockArea(item) {
  const d = state.drill;
  const listening = state.listening;
  let h = '<div class="rd-dockwrap">';
  if (d.textMode) {
    return `<div class="rd-dockwrap">
      <div class="rd-textdock">
        <input id="textInput" lang="en" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="들은 대로 영어로 입력" aria-label="영어로 입력">
        <button class="btn primary rd-send" data-action="grade-text">채점</button>
        <button class="rd-textclose" data-action="toggle-text" aria-label="텍스트 입력 닫기" title="텍스트 입력 닫기">✕</button>
      </div>
      <div class="rd-help">영어로 입력하고 <b>채점</b>을 누르면 돼요 · Enter로도 채점</div>
    </div>`;
  }
  if (store.settings.timer && listening) {
    h += `<div class="countdown rd-count" id="countdown"><div class="cd-track"><i class="cd-fill" id="cdFill"></i></div><span class="cd-text" id="cdText">…</span></div>`;
  }
  if (listening) h += `<div class="live-transcript rd-live" id="liveTranscript" lang="en">${esc(state.liveTranscript)}</div>`;
  const last = d.idx >= d.nos.length - 1;
  h += `<div class="rd-dock ${listening ? 'is-listening' : ''}">
    <button class="rd-nav rd-prev" data-action="prev-sentence" ${d.idx <= 0 ? 'disabled' : ''} aria-label="이전 문장"><span class="rd-nav-ico" aria-hidden="true">‹</span><span>이전</span></button>
    <button class="rd-mic ${listening ? 'listening' : ''}" data-action="toggle-mic" aria-label="${listening ? '듣기 끝내고 채점' : '말하기 시작'}">
      <span class="rd-mic-ico" aria-hidden="true">${listening ? '⏹' : '🎤'}</span><span class="rd-mic-txt">${listening ? '듣는 중…' : '말하기'}</span>
    </button>
    <button class="rd-nav rd-next" data-action="next-sentence" aria-label="${last ? '드릴 마치기' : '다음 문장으로 건너뛰기'}"><span>${last ? '완료' : '다음'}</span><span class="rd-nav-ico" aria-hidden="true">›</span></button>
  </div>`;
  const step1Key = `d:${d.nos[d.idx]}:${d.idx}:${d.nonce}`;
  const step1Queued = d.stage === 1 && !d.revealed && !state.micNotice && micSupported() && (store.settings.autoSpeak || state.autoKey === step1Key);
  const koQueued = d.stage >= 2 && store.settings.koGuide && !d.revealed;
  let help = '', helpCls = '';
  if (state.micNotice) { help = state.micNotice; helpCls = 'warn'; }
  else if (listening) help = '다 말하면 탭해서 채점 · 1초 조용하면 자동 채점돼요';
  else if (koQueued) help = '한국어 안내가 끝나면 마이크가 자동으로 켜져요';
  else if (step1Queued) help = '문장을 다 들려주면 마이크가 자동으로 켜져요';
  else if (!micSupported()) help = '이 브라우저는 음성 인식을 지원하지 않아요 · ☰ 에서 텍스트로 체크해 보세요';
  h += `<div class="rd-help ${helpCls}">${esc(help)}</div>`;
  h += '</div>';
  return h;
}

function renderDrill() {
  const d = state.drill;
  const item = drillItem();
  if (!item) return `<div class="empty">문장을 찾지 못했어요.</div>`;
  const st = d.stage;
  const plan = stagePlanOf(item);
  const totalStages = plan.length;
  const isFav = !!(store.progress[item.no] && store.progress[item.no].fav);
  const chip = rdStageChip(item);
  const target = repTargetActive(item);
  const reps = Math.min(d.reps || 0, target);
  const repDone = reps >= target;
  const repNow = repDone ? target : reps + 1;
  const showRep = target > 1 || reps > 0;
  const wc = actualWordCount(item.stageBase || item.final);
  const repTitle = `${wc}단어 문장 · 목표 반복 ${target}회${store.settings.repeatMode === false ? ' (반복 모드 OFF)' : ' (8단어 이하 1회 · 9~13단어 2회 · 14단어 이상 3회)'}`;
  const subline = d.kind === 'day'
    ? `${partLong(item.part)} · ${d.idx + 1}/${d.nos.length}`
    : `${d.idx + 1}/${d.nos.length} 문장`;
  return `
  <div class="rd-screen">
    <header class="rd-top">
      <button class="rd-icon" data-action="exit-drill" aria-label="드릴 나가기" title="나가기">←</button>
      <div class="rd-titlebox">
        <div class="rd-title">${esc(d.title)}</div>
        <div class="rd-sub">${esc(subline)}</div>
      </div>
      <button class="rd-icon rd-menu-btn" data-action="open-sheet" data-sheet="menu" aria-label="드릴 도구 메뉴" aria-haspopup="dialog" title="도구 메뉴">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
    </header>
    <div class="rd-seg" role="tablist" aria-label="드릴 단계 — 탭해서 이동">
      ${plan.map(p => {
        const s = p.stage;
        const info = stageInfo(s, plan);
        const cls = s === st ? 'on' : (d.cleared[s] ? 'cleared' : (s < st ? 'passed' : ''));
        return `<button class="${cls}" role="tab" aria-selected="${s === st}" data-action="set-stage" data-stage="${s}" aria-label="${s}/${totalStages}단계 · ${esc(info.short)}${d.cleared[s] ? ' · 완료' : ''}" title="${s}/${totalStages}단계 · ${esc(info.short)}"><i></i></button>`;
      }).join('')}
    </div>
    <div class="sentence-card card rd-card">
      <div class="rd-card-top">
        <div class="rd-card-status">
          <span class="rd-chip ${chip.cls}">${chip.text}</span>
          ${showRep ? `<span class="rd-rep ${repDone ? 'done' : ''}" title="${esc(repTitle)}">반복 ${repNow}/${target}${repDone ? ' ✓' : ''}</span>` : ''}
        </div>
        <button class="rd-star ${isFav ? 'on' : ''}" data-action="toggle-star" aria-label="${isFav ? '즐겨찾기 해제' : '즐겨찾기'}" title="즐겨찾기">${isFav ? '★' : '☆'}</button>
      </div>
      <div class="rd-center">${rdSentenceBody(item)}</div>
      ${rdInlineTools(item)}
    </div>
    ${d.grade ? renderDrillResult(item) : rdDockArea(item)}
  </div>`;
}

function renderSentenceCard(item) {
  const d = state.drill;
  const st = d.stage;
  const finalTxt = applyName(item.final);
  const krTxt = applyName(item.kr || '');
  const longCls = finalTxt.length > 140 ? ' long xlong' : (finalTxt.length > 70 ? ' long' : '');
  let html = '<div class="sentence-card card">';
  const target = repTargetOf(item);
  const reps = Math.min(d.reps || 0, target);
  const repDone = reps >= target;
  const repNow = repDone ? target : reps + 1;
  const wc = actualWordCount(item.stageBase || item.final);
  const repTitle = `${wc}단어 문장 · 목표 반복 ${target}회 (8단어 이하 1회 · 9~13단어 2회 · 14단어 이상 3회)`;
  const plan = stagePlanOf(item);
  const totalStages = plan.length;
  const sInfo = stageInfo(st, plan);
  html += `<div class="sc-top"><span class="stage-label">${sInfo.badge}</span><span class="rep-badge ${repDone ? 'done' : ''}" title="${esc(repTitle)}">🔁 반복 <b>${repNow}</b>/${target}${repDone ? ' ✓' : ''}</span></div>`;

  if (d.grade) {
    if (d.grade.mode === 'self') {
      html += `<p class="sentence${longCls}" lang="en">${tapWords(finalTxt)}</p><p class="kr-line">${esc(krTxt)}</p>`;
    } else {
      html += `<p class="sentence${longCls}" lang="en">${renderGradedChunks(d.grade)}</p>`;
      html += `<p class="kr-line">${esc(krTxt)}</p>`;
    }
    if (st >= totalStages && d.revealed && d.grade.mode !== 'self') {
      html += `<div class="hint-box"><span class="hb-label">정답 문장</span><span lang="en">${tapWords(finalTxt)}</span></div>`;
    }
  } else if (st === 1) {
    html += `<p class="sentence${longCls}" lang="en">${tapWords(finalTxt)}</p><p class="kr-line">${esc(krTxt)}</p>`;
  } else if (st < totalStages) {
    // 중간 단계: 단계별 % 만큼 빈칸 (2단계 가볍게 → 3·4단계 촘촘하게)
    // 1단계에서 본 원문 전체(뒤 문장 대안 포함)를 그대로 두고 빈칸만 채운다.
    const stagePct = plan[st - 1].pct;
    const rawPrimary = applyName(item.final);
    const { parsed, chosen } = makeBlanks(rawPrimary, item.no, stagePct, { stage: st, plan });
    const chunksHtml = parsed.chunks.map((ck, i) => {
      if (chosen.has(i)) {
        if (d.hint) return `<span class="chunk blankbox filled">${esc(ck.text)}</span>`;
        const tp = splitTrailingPunct(ck.text);
        return `<span class="chunk blankbox">____</span>${esc(tp.tail)}`;
      }
      return `<span class="chunk">${tapWords(ck.text)}</span>`;
    }).join(' ');
    html += `<p class="sentence${longCls}" lang="en">${chunksHtml}</p>`;
    html += `<p class="kr-line">${esc(krTxt)}</p>`;
    if (d.hint) {
      const words = parsed.chunks.filter((ck, i) => chosen.has(i)).map(ck => ck.text).join(', ');
      html += `<div class="hint-box"><span class="hb-label">힌트 · 빈칸 단어</span><span lang="en">${esc(words)}</span></div>`;
    }
  } else { // 마지막 단계: 한국어 뜻만 (100% 가림)
    if (d.revealed) {
      html += `<p class="sentence${longCls}" lang="en">${tapWords(finalTxt)}</p><p class="kr-line">${esc(krTxt)}</p>`;
    } else {
      html += `<span class="prompt-tag">🇰🇷 뜻만 보고 영어로 말해 보세요</span>`;
      html += `<p class="kr-line big">${esc(krTxt)}</p>`;
      if (d.hint) {
        const rawPrimary = applyName(item.final);
        html += `<div class="hint-box"><span class="hb-label">첫 글자 힌트</span><span lang="en">${esc(firstLetterHint(rawPrimary))}</span></div>`;
      }
    }
  }
  html += '</div>';
  return html;
}

function renderGradedChunks(g) {
  // 채점 화면에도 원문 전체(대안 포함, 1단계에서 보이는 문장 그대로)를 표시한다.
  // ok: 말한 대안에서 맞게 말한 부분 · miss: 말했는데 틀린 부분 · alt: 말하지 않은 다른 대안
  const model = g.display;
  if (!model || !model.parsed) return esc(g.alt || '');
  const parsed = model.parsed, status = model.status || [];
  const out = [];
  parsed.chunks.forEach((ck, i) => {
    const cls = status[i] || '';
    const text = ck.wildcard ? '____' : ck.text;
    out.push(`<span class="chunk ${cls}">${ck.wildcard ? esc(text) : (cls === 'sep' ? esc(text) : tapWords(text))}</span>`);
  });
  return out.join(' ');
}

function renderDrillControls(item) {
  const d = state.drill;
  const st = d.stage;
  const plan = stagePlanOf(item);
  const totalStages = plan.length;
  const postGrade = !!d.grade || !!d.revealed;
  let h = '<div class="controls-row">';
  if (st === 1) {
    // 1단계: 영어(en-US) 문장 듣기 → 따라 말하기
    h += `<button class="ctrl-btn" data-action="speak-sentence"><span>🔊</span>문장 듣기</button>`;
  } else if (postGrade) {
    h += `<button class="ctrl-btn" data-action="speak-sentence"><span>🔊</span>다시 듣기</button>`;
  } else {
    // 2단계~마지막: 한국어 뜻 음성(ko-KR) 안내 → 영어로 말하기 (+ 영어 힌트 듣기)
    h += `<button class="ctrl-btn" data-action="speak-ko"><span>🇰🇷</span>뜻 듣기</button>`;
    h += `<button class="ctrl-btn mini" data-action="speak-english-hint"><span>🔊</span>영어 힌트</button>`;
  }
  if (st > 1 && st < totalStages && !d.grade) {
    h += `<button class="ctrl-btn ${d.hint ? 'on' : ''}" data-action="toggle-hint"><span>${d.hint ? '🙈' : '💡'}</span>${d.hint ? '힌트 숨기기' : '힌트 보기'}</button>`;
  }
  if (st >= totalStages && !d.grade) {
    if (!d.revealed) {
      h += `<button class="ctrl-btn ${d.hint ? 'on' : ''}" data-action="toggle-hint"><span>💡</span>${d.hint ? '첫 글자 숨기기' : '첫 글자 힌트'}</button>`;
      h += `<button class="ctrl-btn" data-action="toggle-reveal"><span>👀</span>정답 보기</button>`;
    } else {
      h += `<button class="ctrl-btn on" data-action="toggle-reveal"><span>🙈</span>정답 숨기기</button>`;
    }
  }
  h += '</div>';
  return h;
}

function renderMicZone(kind) {
  const a = activeSess();
  if (!a) return '';
  const s = a.s;
  const listening = state.listening;
  const dNow = kind === 'drill' ? state.drill : null;
  const koQueued = kind === 'drill' && dNow && dNow.stage >= 2 && store.settings.koGuide && !dNow.grade && !dNow.revealed;
  const step1Key = dNow ? `d:${dNow.nos[dNow.idx]}:${dNow.idx}:${dNow.nonce}` : '';
  const step1Queued = kind === 'drill' && dNow && dNow.stage === 1 && !dNow.grade && !dNow.revealed && !dNow.textMode && !state.micNotice && micSupported() && (store.settings.autoSpeak || state.autoKey === step1Key);
  const selfPassAct = kind === 'drill' ? 'self-pass' : 'rp-self-pass';
  const selfFailAct = kind === 'drill' ? 'self-fail' : 'rp-self-fail';
  const textAct = kind === 'drill' ? 'toggle-text' : 'rp-toggle-text';
  const gradeTextAct = kind === 'drill' ? 'grade-text' : 'rp-grade-text';
  const micAct = kind === 'drill' ? 'toggle-mic' : 'rp-toggle-mic';
  let h = '<div class="mic-zone">';
  if (store.settings.timer && listening) {
    h += `<div class="countdown" id="countdown"><div class="cd-track"><i class="cd-fill" id="cdFill"></i></div><span class="cd-text" id="cdText">…</span></div>`;
  }
  h += `<button class="mic-btn ${listening ? 'listening' : ''}" data-action="${micAct}" aria-label="${listening ? '듣기 끝내고 채점' : '말하기 시작'}"><span>${listening ? '⏹' : '🎤'}</span></button>`;
  h += `<div class="mic-label ${listening ? 'listening' : ''}">${listening ? '듣는 중… 다 말하면 탭해서 채점' : (koQueued ? '한국어 안내가 끝나면 마이크가 자동으로 켜져요' : (step1Queued ? '문장을 다 들려주면 마이크가 자동으로 켜져요' : '탭하고 말하기'))}</div>`;
  if (listening || state.liveTranscript) h += `<div class="live-transcript" id="liveTranscript" lang="en">${esc(state.liveTranscript)}</div>`;
  if (state.micNotice) h += `<div class="mic-note">${esc(state.micNotice)}</div>`;
  h += `<div class="fallback-row">`;
  h += `<button class="btn soft ok" data-action="${selfPassAct}">✅ 알아요</button>`;
  h += `<button class="btn soft" data-action="${selfFailAct}">🔁 다시</button>`;
  h += `<button class="btn soft" data-action="${textAct}">⌨️ 텍스트로 체크</button>`;
  h += `</div>`;
  if (s.textMode) {
    h += `<div class="text-mode"><input id="textInput" lang="en" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="들은 대로 영어로 입력"><button class="btn primary" data-action="${gradeTextAct}">채점</button></div>`;
  }
  h += `<div class="mic-note">${micSupported() ? '마이크 권한을 허용하면 미국식 영어(en-US)로 인식해요.' : '이 브라우저는 음성 인식을 지원하지 않아요. 텍스트·스스로 체크로 연습해 주세요.'}</div>`;
  h += '</div>';
  return h;
}

function renderDrillResult(item) {
  const d = state.drill;
  const g = d.grade;
  const st = d.stage;
  const isLast = d.idx === d.nos.length - 1;
  const passed = g.pass;
  const target = repTargetActive(item);
  const plan = stagePlanOf(item);
  const totalStages = plan.length;
  const repInfo = g.repInfo || { target, reps: Math.min(d.reps || 0, target), complete: (d.reps || 0) >= target, finalStage: totalStages };
  const isFinalStage = st >= totalStages;
  const repComplete = isFinalStage ? repInfo.complete : true;
  let verdict, sub;
  if (g.mode === 'self') {
    verdict = passed ? '스스로 통과! 👍' : '다시!';
    sub = '스스로 체크한 결과예요' + (isFinalStage && passed ? ` · 반복 ${repInfo.reps}/${target}` : '');
  } else {
    verdict = passed ? (g.exactRatio >= 0.999 ? '완벽해요! 🎉' : '통과! 👏') : (g.exactRatio >= 0.5 ? '거의 다 왔어요!' : '다시 한 번!');
    sub = passed ? `${g.matchedReq}/${g.reqCount} 단어 일치 · 통과 기준 ${PASS_RATE}%` + (isFinalStage ? ` · 반복 ${repInfo.reps}/${target}` : '') : `${g.matchedReq}/${g.reqCount} 단어 일치 · 빨간 단어를 다시 말해 보세요`;
  }
  let h = `<div class="rd-result ${passed ? 'pass' : 'fail'}">`;
  h += `<div class="rd-result-head"><div class="score">${g.mode === 'self' ? (passed ? '<small>통과</small>' : '<small>다시</small>') : `${g.ratio}<small>%</small>`}</div><div class="verdict">${verdict}<small>${sub}</small></div></div>`;
  if (g.mode !== 'self' && g.spokenText) {
    h += `<div class="spoken-line"><b>${g.mode === 'text' ? '입력한 문장' : '내가 말한 문장'}</b><span lang="en">${esc(g.spokenText)}</span></div>`;
  }
  if (g.mode !== 'self' && g.extra && g.extra.length) {
    h += `<div class="extra-words">여분 단어: <span lang="en">${esc(g.extra.join(' '))}</span></div>`;
  }
  h += `<div class="result-actions">`;
  if (passed && !isFinalStage) {
    h += `<button class="btn primary big" data-action="next-stage">${st + 1}단계 · ${stageInfo(st + 1, plan).short} →</button>`;
    h += `<div class="row"><button class="btn soft" data-action="retry">🔁 다시 말하기</button><button class="btn ghost" data-action="next-sentence">다음 문장 건너뛰기</button></div>`;
  } else if (passed && isFinalStage && !repComplete) {
    h += `<button class="btn primary big" data-action="next-rep">🔁 한 번 더 말하기 · ${repInfo.reps + 1}/${target} 회차 →</button>`;
    h += `<div class="row"><button class="btn soft" data-action="next-sentence">다음 문장 건너뛰기</button></div>`;
  } else if (passed && isFinalStage) {
    h += `<button class="btn primary big" data-action="next-sentence">${isLast ? '드릴 결과 보기 🎉' : '다음 문장 →'}</button>`;
    h += `<div class="row"><button class="btn soft" data-action="retry">🔁 다시 말하기</button></div>`;
  } else {
    h += `<button class="btn primary big" data-action="retry">🔁 다시 말하기</button>`;
    h += `<div class="row">`;
    h += `<button class="btn soft" data-action="toggle-text">⌨️ 텍스트로 체크</button>`;
    if (!d.revealed) {
      h += `<button class="btn soft" data-action="reveal">👀 정답 보기</button>`;
    } else if (!isFinalStage) {
      h += `<button class="btn soft" data-action="next-stage">이해했어요 · ${st + 1}단계로 →</button>`;
    } else {
      h += `<button class="btn soft" data-action="next-sentence">${isLast ? '드릴 결과 보기' : '다음 문장으로 →'}</button>`;
    }
    h += `</div>`;
  }
  h += `</div></div>`;
  return h;
}

function renderDrillSummary() {
  const d = state.drill;
  const nos = d.nos;
  let done3 = 0, weakInSession = [];
  nos.forEach(no => {
    const p = store.progress[no];
    if (itemComplete(no)) done3++;
    if (p && p.wrong) weakInSession.push(no);
  });
  const lastByNo = {};
  d.results.forEach(r => { if (typeof r.ratio === 'number' && !r.self) lastByNo[r.no] = r.ratio; });
  const ratios = Object.values(lastByNo);
  const avg = ratios.length ? Math.round(ratios.reduce((a, b) => a + b, 0) / ratios.length) : null;
  const review = nos.filter(no => { const p = store.progress[no]; return !p || !itemComplete(no) || p.wrong; });
  let h = `<div class="summary card">
    <div class="s-emoji">🎉</div>
    <h2>드릴 완료!</h2>
    <div class="s-sub">${esc(d.title)}</div>
    <div class="stat-grid">
      <div class="stat"><b>${nos.length}</b><span>연습 문장</span></div>
      <div class="stat"><b>${done3}</b><span>4단계 통과</span></div>
      <div class="stat"><b>${avg == null ? '-' : avg + '%'}</b><span>평균 일치율</span></div>
    </div>`;
  if (review.length) {
    h += `<div class="section-title" style="margin-bottom:2px"><h2 style="font-size:14.5px">다시 볼 문장 ${review.length}개</h2></div>
    <div class="review-list">${review.slice(0, 8).map(no => {
      const baseIt = byNo.get(no); if (!baseIt) return '';
      const it = applyVariant(baseIt, drillVariantIndex(d, no));
      const p = store.progress[no];
      const tag = p && p.wrong ? '🔁 약점' : (p && p.best ? `${p.best}단계까지` : '미완료');
      return `<div class="rl-item"><span class="rl-tag">${tag}</span><div class="rl-en" lang="en">${esc(applyName(it.final))}</div><div class="rl-kr">${esc(applyName(it.kr))}</div></div>`;
    }).join('')}${review.length > 8 ? `<div class="muted" style="font-size:12px;text-align:center">…외 ${review.length - 8}문장</div>` : ''}</div>`;
  } else {
    h += `<div class="muted" style="font-size:14px">이 구간 문장을 모두 3단계까지 통과했어요! 👏</div>`;
  }
  h += `<div class="result-actions" style="margin-top:4px">`;
  if (weakInSession.length) h += `<button class="btn primary big" data-action="summary-weak">🔁 약점만 다시 풀기</button>`;
  h += `<div class="row">
      <button class="btn soft" data-action="summary-again">이 드릴 다시 하기</button>
      <button class="btn ghost" data-action="summary-home">홈으로</button>
    </div>`;
  h += `</div></div>`;
  return h;
}

/* ---------- SCENARIOS (종합 실전 + 미숨영 Day별) ---------- */
function rpCardHtml(s, q) {
  const rec = store.scenario[s.id];
  const total = s.turns.length;
  const isDay = s.kind === 'day';
  const qt = (q || '').trim();
  const title = qt && !/^\d+$/.test(qt) ? highlight(s.title, qt) : esc(s.title);
  let chips = `<span class="scn-cat">${esc(s.category)}</span>`;
  if (isDay) {
    if (s.npcRole) chips += `<span class="chip role">${esc(s.npcRole)}</span>`;
    if (rec && rec.done) chips += '<span class="chip ok">✓ 완료</span>';
    else if (rec && rec.reached) chips += `<span class="chip amber">${rec.reached}/${total} 턴 진행</span>`;
  } else {
    chips += (rec && rec.done) ? '<span class="chip ok">✓ 완료</span>'
      : (rec && rec.reached ? `<span class="chip amber">${rec.reached}/${total} 턴 진행</span>` : `<span class="chip">${total}턴</span>`);
  }
  const sub = isDay ? (s.subtitle || ('미숨영 원문 ' + total + '문장')) : (s.subtitle || '');
  return `
      <button class="scn-card ${isDay ? 'day' : ''}" data-action="open-scenario" data-id="${esc(s.id)}">
        <span class="scn-emoji">${s.emoji || '🎬'}</span>
        <span class="scn-body">
          <span class="scn-cat-row">${chips}</span>
          <span class="scn-title" style="display:block">${title}</span>
          <span class="scn-sub" style="display:block">${esc(sub)}</span>
        </span>
        <span class="scn-go">▶</span>
      </button>`;
}

function renderRpDynamic() {
  const q = state.rpSearch.trim();
  const filter = state.rpFilter;
  if (!DAY_SCEN) {
    if (dayScenError) {
      return `<div class="empty"><span class="e-ico">😢</span>미숨영 Day별 롤플레이를 불러오지 못했어요.<br><small>${esc(dayScenError)}</small>
        <div class="suggest-row"><button data-action="rp-retry-load">🔄 다시 불러오기</button></div></div>`;
    }
    return `<div class="empty"><span class="e-ico">⏳</span>미숨영 Day별 롤플레이 불러오는 중…</div>`;
  }
  const list = allScenarios().filter(s => scenarioMatches(s, q, filter));
  if (!list.length) {
    return `<div class="empty">
        <span class="e-ico">🔍</span>
        ${q ? `<b>“${esc(q)}”</b> 검색 결과가 없어요.` : '해당하는 롤플레이가 없어요.'}
        <div class="suggest-row">
          ${['프리셉터', '통증', 'SBAR', '004', '전화'].map(x => `<button data-action="rp-search-suggest" data-q="${esc(x)}">${esc(x)}</button>`).join('')}
        </div>
      </div>`;
  }
  if (!q && filter === '') {
    const comp = list.filter(s => s.kind !== 'day');
    const days = list.filter(s => s.kind === 'day');
    const compDone = comp.filter(s => store.scenario[s.id] && store.scenario[s.id].done).length;
    const totalTurns = days.reduce((n, s) => n + s.turns.length, 0);
    return `
    <div class="section-title"><h2>📅 미숨영 Day별 롤플레이</h2><span class="sub">Day 001~132 · ${days.length}일 · 원문 ${totalTurns}문장</span></div>
    <div class="scn-list">${days.map(s => rpCardHtml(s, '')).join('')}</div>
    <div class="section-title" style="margin-top:16px"><h2>🏆 종합 실전 <span style="font-weight:600;font-size:12px;color:var(--muted)">임상 시나리오</span></h2><span class="sub">${comp.length}개 · ${compDone}/${comp.length} 완료</span></div>
    <div class="scn-list">${comp.map(s => rpCardHtml(s, '')).join('')}</div>`;
  }
  if (filter === 'comprehensive' && !q) {
    return `<div class="section-title"><h2>🏆 종합 실전</h2><span class="sub">${list.length}개</span></div>
    <div class="scn-list">${list.map(s => rpCardHtml(s, '')).join('')}</div>`;
  }
  const comp = list.filter(s => s.kind !== 'day');
  const days = list.filter(s => s.kind === 'day');
  const label = q ? `“<b>${esc(q)}</b>”` : `#${esc(rpTopicLabel(filter))}`;
  let h = `<div class="search-head"><div class="sh-line">${label} 결과 <b>${list.length}</b>개${(q && filter) ? ` · #${esc(rpTopicLabel(filter))}` : ''}</div></div>`;
  if (days.length) {
    if (comp.length) h += `<div class="section-title"><h2>📅 미숨영 Day별</h2><span class="sub">${days.length}일</span></div>`;
    h += `<div class="scn-list">${days.map(s => rpCardHtml(s, q)).join('')}</div>`;
  }
  if (comp.length) {
    if (days.length) h += `<div class="section-title" style="margin-top:14px"><h2>🏆 종합 실전</h2><span class="sub">${comp.length}개</span></div>`;
    h += `<div class="scn-list">${comp.map(s => rpCardHtml(s, q)).join('')}</div>`;
  }
  return h;
}

function updateRpDynamic() {
  const dyn = document.getElementById('rpDynamic');
  if (dyn) dyn.innerHTML = renderRpDynamic();
  const clr = document.getElementById('rpSearchClear');
  if (clr) clr.classList.toggle('hidden', !state.rpSearch);
}

function renderScenarios() {
  if (!DAY_SCEN && !dayScenPromise) {
    ensureDayScenarios()
      .then(() => { if (state.tab === 'roleplay' && !state.roleplay) render(); })
      .catch(() => { if (state.tab === 'roleplay' && !state.roleplay) render(); });
  }
  const chips = [{ id: '', label: '전체' }, { id: 'comprehensive', label: '종합 실전' }].concat(RP_TOPIC_FILTERS);
  return `
  <div class="scn-intro">
    <h2>🎭 롤플레이</h2>
    <p>상대가 먼저 말을 걸면 미션대로 마이크에 대답하세요. <b>종합 실전 10개</b>와 미숨영 원문 그대로 말하는 <b>Day별 롤플레이 132일</b>이 있어요.</p>
  </div>
  <div class="search-wrap">
    <span class="s-ico">🔍</span>
    <input id="rpSearchInput" type="search" placeholder="검색: Day 번호(004), 프리셉터, 통증, SBAR…" value="${esc(state.rpSearch)}" autocomplete="off" enterkeyhint="search" aria-label="롤플레이 검색">
    <button id="rpSearchClear" class="search-clear ${state.rpSearch ? '' : 'hidden'}" data-action="rp-search-clear" aria-label="검색어 지우기">✕</button>
  </div>
  <div class="topic-chips rp-chips" role="group" aria-label="롤플레이 주제 필터">
    ${chips.map(c => `<button class="topic-chip ${state.rpFilter === c.id ? 'on' : ''}" data-action="rp-filter" data-filter="${esc(c.id)}">${c.id === 'comprehensive' ? '🏆 종합 실전' : (c.id ? '#' + esc(c.label) : '전체')} <b>${rpFilterCount(c.id)}</b></button>`).join('')}
  </div>
  <div id="rpDynamic">${renderRpDynamic()}</div>`;
}

/* ---------- ROLEPLAY ---------- */
function renderRoleplay() {
  const r = state.roleplay;
  const scn = scnMap.get(r.id);
  if (!scn) return `<div class="empty">시나리오를 찾지 못했어요.</div>`;
  const total = scn.turns.length;
  if (r.done) {
    return `
    <div class="rp-done card">
      <div class="s-emoji" style="font-size:46px">🎉</div>
      <h2 style="margin:0;font-size:21px;font-weight:800">시나리오 완료!</h2>
      <div class="muted" style="font-size:14px">${esc(scn.title)} · ${total}턴 모두 통과했어요</div>
      <div class="bar" style="width:100%"><i style="width:100%"></i></div>
      <div class="result-actions">
        <button class="btn primary big" data-action="rp-restart">🔁 이 시나리오 다시 연습</button>
        <button class="btn soft big" data-action="rp-complete-home">다른 시나리오 보기</button>
      </div>
    </div>`;
  }
  const t = rpTurn(scn, r);
  const npcEn = applyName(t.npc.en);
  const npcKr = applyName(t.npc.kr);
  const modelEn = applyName(t.model);
  const modelKr = applyName(t.modelKr);
  const mission = applyName(t.mission);
  const dark = isDark();
  let h = `
  <div class="rp-screen">
  <div class="ds-head rp-head">
    <button class="icon-btn" data-action="back-scenarios" aria-label="시나리오 목록">←</button>
    <div class="ds-title-box">
      <div class="ds-title">${esc(scn.title)}</div>
      <div class="ds-sub">${esc(scn.kind === 'day' ? ('미숨영 · ' + scn.category) : scn.category)}</div>
    </div>
    <span class="ds-count" aria-label="현재 턴">Turn ${r.turnIdx + 1}/${total}</span>
    <button class="icon-btn" data-action="toggle-theme" aria-label="${dark ? '라이트 모드로 전환' : '다크 모드로 전환'}">${dark ? '☀️' : '🌙'}</button>
  </div>
  <div class="rp-progress">${scn.turns.map((_, i) => `<span class="rp-dot ${i < r.turnIdx ? 'done' : (i === r.turnIdx ? 'now' : '')}"></span>`).join('')}</div>
  <button class="rp-setting" data-action="open-sheet" data-sheet="setting" aria-label="상황 설정 전체 보기">🏥 ${esc(applyName(scn.setting))}</button>
  <div class="rp-body">
  ${r.log.length ? `<button class="chip-btn ghost rp-log-toggle" data-action="rp-toggle-log">💬 이전 대화 ${r.log.length}개 ${r.logOpen ? '접기' : '보기'}</button>` : ''}
  ${r.log.length && r.logOpen ? `<div class="rp-log">` +
    r.log.map((lg, i) => {
      const tt = scn.turns[i];
      return `
    <div class="rp-prev">
      <div class="rp-bubble">
        <div class="rb-avatar">${esc((scn.npcName || '?').slice(0, 1))}</div>
        <div><div class="rb-name">${esc(scn.npcName)}</div><div class="rb-en" lang="en">${tapWords(applyName(tt.npc.en))}</div><div class="rb-kr">${esc(applyName(tt.npc.kr))}</div></div>
      </div>
      <div class="rp-mine"><small>나의 대답</small><span lang="en">${esc(lg.text || '✅ 스스로 통과')}</span></div>
    </div>`;
    }).join('') + `</div>` : ''}
  <div class="rp-current">
    <div class="rp-npc">
      <div class="rb-avatar">${esc((scn.npcName || '?').slice(0, 1))}</div>
      <div class="rp-npc-main">
        <div class="rp-npc-name">${esc(scn.npcName)} <small>${esc(scn.npcRole || '')}</small></div>
        <div class="rp-npc-card">
          <div class="rp-npc-en" lang="en">${tapWords(npcEn)}</div>
          ${r.showKr ? `<div class="rp-npc-kr">${esc(npcKr)}</div>` : ''}
          <div class="rp-npc-actions">
            <button class="ctrl-btn" data-action="rp-speak-npc">🔊 듣기</button>
            <button class="ctrl-btn ${r.showKr ? 'on' : ''}" data-action="rp-toggle-kr">${r.showKr ? '한국어 숨기기' : '한국어 보기'}</button>
          </div>
        </div>
      </div>
    </div>
    <div class="mission-card">
      <div class="mission-label">🎯 미션</div>
      <div class="mission-text">${mdBold(mission)}</div>
      ${t.tip ? `<div class="mission-tip">💡 ${esc(applyName(t.tip))}</div>` : ''}
      <div class="rp-npc-actions">
        <button class="ctrl-btn ${r.showHint ? 'on' : ''}" data-action="rp-toggle-hint">💡 핵심 키워드 힌트</button>
        <button class="ctrl-btn ${r.showModel ? 'on' : ''}" data-action="rp-toggle-model">📖 모범 답안 ${r.showModel ? '숨기기' : '보기'}</button>
      </div>
      ${r.showHint ? `<div class="kw-hint">${t.keywords.map(grp => `<span class="kw-chip">${esc(applyName(grp[0]))}</span>`).join('')}</div>` : ''}
      ${r.showModel ? `<div class="model-box">
        <div class="mb-actions"><button class="ctrl-btn" data-action="rp-speak-model">🔊 모범 답안 듣기</button></div>
        <div class="mb-en" lang="en">${tapWords(modelEn)}</div>
        <div class="mb-kr">${esc(modelKr)}</div>
      </div>` : ''}
    </div>
  </div>
  </div>
  ${r.grade ? renderRoleplayResult(scn, t, r.grade) : renderMicZone('rp')}
  </div>`;
  return h;
}

function renderRoleplayResult(scn, t, g) {
  const r = state.roleplay;
  const isLast = r.turnIdx === scn.turns.length - 1;
  const passed = g.pass;
  let h = `<div class="result rp-result ${passed ? 'pass' : 'fail'}">`;
  if (g.via === 'sentence') {
    const pct = Math.round((g.sentRatio || 0) * 100);
    h += `<div class="result-head"><div class="score">${pct}<small>%</small></div><div class="verdict">통과! 👏<small>원문 문장과 비슷하게 말했어요</small></div></div>`;
  } else {
    h += `<div class="result-head"><div class="score">${g.mode === 'self' ? (passed ? '<small>통과</small>' : '<small>다시</small>') : `${g.matchedCount}<small>/${g.total}</small>`}</div><div class="verdict">${passed ? '통과! 👏' : '핵심 키워드를 더 넣어 보세요'}<small>${passed ? '핵심 키워드가 충분히 들어갔어요' : `통과 기준 핵심 키워드 ${g.need}/${g.total}개`}</small></div></div>`;
    h += `<div class="kw-hint">${t.keywords.map((grp, i) => `<span class="kw-chip ${g.matched[i] ? 'ok' : 'miss'}">${g.matched[i] ? '✓' : '○'} ${esc(applyName(grp[0]))}</span>`).join('')}</div>`;
  }
  if (g.mode !== 'self' && g.spokenText) {
    h += `<div class="spoken-line"><b>${g.mode === 'text' ? '입력한 대답' : '내가 말한 대답'}</b><span lang="en">${esc(g.spokenText)}</span></div>`;
  }
  h += `<div class="result-actions">`;
  if (passed) {
    h += `<button class="btn primary big" data-action="rp-next-turn">${isLast ? '시나리오 완료 🎉' : '다음 턴으로 →'}</button>`;
    h += `<div class="row"><button class="btn soft" data-action="rp-retry">🔁 다시 말하기</button></div>`;
  } else {
    h += `<button class="btn primary big" data-action="rp-retry">🔁 다시 말하기</button>`;
    h += `<div class="row"><button class="btn soft" data-action="rp-toggle-text">⌨️ 텍스트로 체크</button><button class="btn soft" data-action="rp-self-pass">✅ 통과로 넘어가기</button></div>`;
  }
  h += `</div></div>`;
  return h;
}

/* ---------- SETTINGS ---------- */
function renderSettings() {
  const names = [
    { id: 'Seongje', label: 'Seongje' },
    { id: 'Gaeun', label: 'Gaeun' },
    { id: 'custom', label: '직접 입력' }
  ];
  const preview = applyName("Hi, I'm Seongje—I'll be your nurse today till 7pm.");
  let doneSent = 0, weak = 0, fav = 0;
  DATA.items.forEach(it => { const p = store.progress[it.no]; if (p) { if (itemComplete(it.no)) doneSent++; if (p.wrong) weak++; if (p.fav) fav++; } });
  const doneScn = SCEN.scenarios.filter(s => store.scenario[s.id] && store.scenario[s.id].done).length;
  const rate = store.settings.rate;
  const enVoices = listVoicesFor('en-US');
  const koVoices = listVoicesFor('ko-KR');
  const selEn = store.settings.voiceEn || '', selKo = store.settings.voiceKo || '';
  const curEn = pickVoiceFor('en-US'), curKo = pickVoiceFor('ko-KR');
  const voiceOpt = (v, sel) => `<option value="${esc(voiceKey(v))}" ${(sel && (sel === voiceKey(v) || sel === v.name)) ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang || '')})</option>`;
  return `
  <div class="settings-wrap">
    <div class="card set-card" id="profileCard">
      <h3>👤 프로필 이름</h3>
      <p class="set-desc">문장 속 <b>Seongje</b>와 <b>성제</b>를 선택한 이름으로 바꿔 보여줘요. 가은 님은 <b>Gaeun</b>을 고르면 돼요.</p>
      <div class="seg" role="tablist" aria-label="프로필 선택">
        ${names.map(n => `<button class="${store.profile === n.id ? 'on' : ''}" data-action="profile-set" data-profile="${n.id}">${n.label}</button>`).join('')}
      </div>
      ${store.profile === 'custom' ? `
      <div class="custom-name-row">
        <input id="customNameInput" maxlength="20" placeholder="이름을 입력하세요 (예: Minji)" value="${esc(store.customName)}" autocomplete="off">
        <button class="btn primary" data-action="profile-apply-custom">적용</button>
      </div>` : ''}
      <div class="profile-preview"><small>미리보기</small><span lang="en">${esc(preview)}</span></div>
    </div>

    <div class="card set-card">
      <h3>🌙 화면 테마</h3>
      <p class="set-desc">밤에도 눈이 편한 다크 모드를 지원해요. 기본은 기기(시스템) 설정을 따르고, 상단 달 아이콘으로도 한 번에 바꿀 수 있어요.</p>
      <div class="seg" role="tablist" aria-label="화면 테마">
        <button class="${(store.theme || 'auto') === 'auto' ? 'on' : ''}" data-action="set-theme" data-theme="auto">자동</button>
        <button class="${store.theme === 'light' ? 'on' : ''}" data-action="set-theme" data-theme="light">☀️ 라이트</button>
        <button class="${store.theme === 'dark' ? 'on' : ''}" data-action="set-theme" data-theme="dark">🌙 다크</button>
      </div>
    </div>

    <div class="card set-card">
      <h3>🗣 음성 엔진 · 목소리</h3>
      <p class="set-desc">기본은 실제 사람 목소리에 가까운 <b>✨ 고음질 신경망 음성(MP3)</b>으로 영어·한국어를 들려줘요. 브라우저 기계음이 어색하거나 기기 목소리를 직접 고르고 싶을 때만 브라우저 음성으로 바꿔 보세요.</p>
      <div class="set-row">
        <div>
          <div class="sr-label">🎧 음성 엔진</div>
          <div class="sr-sub">${store.settings.browserVoice ? '지금: 기기 브라우저 음성 — 아래에서 기기 목소리를 골라요. (단어 듣기는 항상 브라우저 음성)' : '지금: ✨ 고음질 신경망 음성 (MP3) — 영어 Ava · 한국어 SunHi. (단어 듣기·이름이 바뀐 문장은 브라우저 음성)'}</div>
        </div>
        <button class="switch ${store.settings.browserVoice ? 'on' : ''}" data-action="toggle-browser-voice" aria-label="브라우저 음성 사용"></button>
      </div>
      <div class="voice-row">
        <label class="voice-label" for="voiceEnSel">🇺🇸 영어</label>
        <select id="voiceEnSel" class="voice-select" data-setting="voiceEn" aria-label="영어 목소리">
          <option value="" ${selEn ? '' : 'selected'}>자동(추천)</option>
          ${enVoices.map(v => voiceOpt(v, selEn)).join('')}
        </select>
      </div>
      <div class="voice-row">
        <label class="voice-label" for="voiceKoSel">🇰🇷 한국어</label>
        <select id="voiceKoSel" class="voice-select" data-setting="voiceKo" aria-label="한국어 목소리">
          <option value="" ${selKo ? '' : 'selected'}>자동(추천)</option>
          ${koVoices.map(v => voiceOpt(v, selKo)).join('')}
        </select>
      </div>
      <div class="voice-auto-note">${store.settings.browserVoice ? '브라우저 음성 사용 중: 아래 목소리가 영어 문장·한국어 안내에 쓰여요.' : '고음질 신경망 음성(MP3) 사용 중: 아래 목소리는 단어 듣기와 이름이 바뀐 문장(Gaeun 등)에만 쓰여요.'}<br>자동 선택 중: 영어 <b>${esc(curEn ? curEn.name : '기기 기본')}</b> · 한국어 <b>${esc(curKo ? curKo.name : '기기 기본')}</b>${(!enVoices.length && !koVoices.length) ? '<br>기기 보이스 목록을 아직 불러오지 못했어요. 잠시 후 다시 열어 보세요.' : ''}</div>
    </div>

    <div class="card set-card">
      <h3>🎯 드릴 설정</h3>
      <div class="set-row">
        <div><div class="sr-label">⏱ 카운트다운 타이머</div><div class="sr-sub">마이크로 말하기 시작하면 문장 길이에 맞춰 카운트다운하고 자동으로 끝나요.</div></div>
        <button class="switch ${store.settings.timer ? 'on' : ''}" data-action="toggle-timer" aria-label="타이머 켜기/끄기"></button>
      </div>
      <div class="set-row">
        <div><div class="sr-label">🇰🇷 2·3·4단계 한국어 음성 안내</div><div class="sr-sub">2단계(빈칸)부터는 영어 음성 대신 한국어 뜻을 먼저 읽어 주고, 안내가 끝나면 마이크가 자동으로 대기해요. (1단계는 영어 en-US 자동 재생 후 마이크 자동 대기)</div></div>
        <button class="switch ${store.settings.koGuide ? 'on' : ''}" data-action="toggle-koguide" aria-label="한국어 음성 안내 켜기/끄기"></button>
      </div>
      <div class="set-row">
        <div><div class="sr-label">🔊 자동 듣기</div><div class="sr-sub">1단계 문장이 바뀌면 원어민 음성을 자동으로 들려주고, 끝나면 마이크가 자동으로 켜져요. (롤플레이 상대 대사도 자동 재생)</div></div>
        <button class="switch ${store.settings.autoSpeak ? 'on' : ''}" data-action="toggle-autospeak" aria-label="자동 듣기 켜기/끄기"></button>
      </div>
      <div class="set-row">
        <div><div class="sr-label">🐢 듣기 속도</div><div class="sr-sub">0.8x 느리게 · 1x 보통(기본 0.95x) · 1.2x 조금 빠르게</div></div>
        <div class="rate-seg" role="group" aria-label="듣기 속도">
          ${[0.8, 1, 1.2].map(r => `<button class="${rateIsOn(r, rate) ? 'on' : ''}" data-action="set-rate" data-rate="${r}">${r === 1 ? '1x' : r + 'x'}</button>`).join('')}
        </div>
      </div>
    </div>

    <div class="card set-card">
      <h3>📊 이 기기의 진도</h3>
      <p class="set-desc">진도·오답·즐겨찾기·목소리 설정은 이 브라우저(기기)에만 저장돼요. 링크를 공유해도 서로 섞이지 않아요.</p>
      <div class="data-stats">
        <div class="ds-item"><b>${doneSent} / ${DATA.items.length}</b><span>마지막 단계 완료 문장</span></div>
        <div class="ds-item"><b>${weak}</b><span>약점·오답 문장</span></div>
        <div class="ds-item"><b>${fav}</b><span>즐겨찾기 문장</span></div>
        <div class="ds-item"><b>${doneScn} / ${SCEN.scenarios.length}</b><span>완료 시나리오</span></div>
      </div>
      <button class="btn danger" data-action="reset-progress">🗑 이 기기의 진도 초기화</button>
    </div>

    <div class="card set-card">
      <h3>📖 사용 안내</h3>
      <ul class="guide-list">
        <li><b>단어 수에 따라 2~5단계 자동 구성</b> — 5단어 이하 <b>2단계</b>(0% → 100%) · 6~9단어 <b>3단계</b>(0% → 40% → 100%) · 10~13단어 <b>4단계</b>(0% → 25% → 60% → 100%) · 14단어 이상 <b>5단계</b>(0% → 20% → 45% → 70% → 100%).</li>
        <li><b>1단계 (0% 빈칸)</b> — 전체 문장을 보고 영어 음성(en-US)을 먼저 들은 뒤 따라 말해요. 음성이 끝나면 마이크가 자동으로 켜지고, 말이 끝난 뒤 1초 조용하면 자동 채점돼요. 원어민 음성은 0.8x/1x/1.2x로 조절해요.</li>
        <li><b>중간 빈칸 단계</b> — 단계가 올라갈수록 빈칸이 점점 늘어나요(앞 단계 빈칸을 포함). 영어 음성 대신 <b>한국어 뜻 음성(ko-KR)</b>을 먼저 듣고, 끝나면 마이크가 자동으로 켜져 영어로 말해요.</li>
        <li><b>마지막 단계 (100% 가림 · 실전 인출)</b> — 한국어 뜻만 보고 전체 문장을 영어로 말해요. 한국어 안내가 끝나면 마이크가 자동으로 대기하고, 막히면 <b>첫 글자 힌트 · 영어 힌트</b>를 써요. (🇰🇷 한국어 안내·⏱ 타이머·듣기 속도는 이 설정 탭에서 바꿔요)</li>
        <li><b>반복 횟수 자동 조정</b> — 문장 길이에 따라 마지막 단계 목표 통과 횟수가 정해져요(8단어 이하 1회 · 9~13단어 2회 · 14단어 이상 3회). <b>1/2</b>처럼 진행 배지가 보이고, 언제든 <b>⏭ 건너뛰기</b>로 다음 문장으로 넘어갈 수 있어요.</li>
        <li>홈의 <b>주제별 복습 칩</b>(#노티·SBAR · #인계 · #약물·IV · #환자·통증 · #보호자·설명 · #응급·Code · #출근·적응)을 누르면 Day 제목·키워드로 자동 매칭된 문장만 모여 복습할 수 있어요. Day 카드는 진도 나갈 때, 주제 칩은 복습할 때 써요.</li>
        <li>드릴 중간중간 <b>💡 Day 꿀팁 · 표현 팁 · 📍 상황 메모 · 👂 상대 대답</b> 카드로 표현 설명을 함께 보여줘요.</li>
        <li>마이크 채점은 맞은 단어 <b>초록</b>, 빠진 단어 <b>빨강</b>으로 표시하고 일치율이 80% 이상이면 통과예요. (말이 끝난 뒤 침묵 자동 채점: 드릴 1초 · 롤플레이 1.6초)</li>
        <li>조용한 곳에서는 <b>✅ 알아요 / 🔁 다시</b>나 <b>⌨️ 텍스트로 체크</b>를 써도 돼요.</li>
        <li>문장 속 <b>보이는 단어를 탭</b>하면 미국식 발음기호(IPA)와 <b>🔊 단어 듣기</b>가 나와요. 빈칸으로 가려된 단어는 탭되지 않아요.</li>
        <li>상단 달 아이콘 또는 설정 탭에서 <b>라이트 / 다크 모드</b>를 바꿀 수 있어요. 기본은 기기 설정을 따라요.</li>
        <li>틀린 문장은 자동으로 <b>약점·오답 복습</b>에 쌓이고, 문장 오른쪽 ☆로 즐겨찾기에 담을 수 있어요.</li>
      </ul>
    </div>
  </div>`;
}

/* =========================================================================
   9. EVENTS
   ========================================================================= */
function onClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const act = btn.dataset.action;
  const d = state.drill, r = state.roleplay;

  switch (act) {
    case 'tab': {
      const t = btn.dataset.tab;
      if (t !== state.tab) stopAllAudio();
      state.sheet = null;
      state.tab = t;
      if (t === 'drill') state.autoKey = '';
      if (t === 'roleplay' && state.roleplay && state.roleplay.done) { /* keep completion screen */ }
      if (t === 'roleplay' && !DAY_SCEN) {
        ensureDayScenarios()
          .then(() => { if (state.tab === 'roleplay' && !state.roleplay) render(); })
          .catch(() => { if (state.tab === 'roleplay' && !state.roleplay) render(); });
      }
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'open-settings': {
      state.tab = 'settings';
      render();
      const pc = document.getElementById('profileCard');
      if (pc && pc.scrollIntoView) pc.scrollIntoView({ behavior: 'smooth', block: 'start' });
      break;
    }
    /* ---- home ---- */
    case 'set-part': {
      state.partFilter = +btn.dataset.part || 0;
      render();
      break;
    }
    case 'pick-topic': {
      const id = btn.dataset.topic || '';
      state.topic = (state.topic === id) ? '' : id;
      if (state.topic) {
        state.search = '';
        const inp = document.getElementById('searchInput');
        if (inp) inp.value = '';
      }
      render();
      break;
    }
    case 'start-topic': {
      const id = btn.dataset.topic || state.topic;
      const def = topicDef(id);
      if (!def) break;
      const nos = topicNos(id);
      if (!nos.length) { toast('이 주제에 해당하는 문장이 없어요.'); break; }
      startDrill(`주제: #${def.label} (${nos.length}문장)`, nos, { kind: 'topic', topic: id });
      break;
    }
    case 'search-suggest': {
      state.search = btn.dataset.q || '';
      const inp = document.getElementById('searchInput');
      if (inp) inp.value = state.search;
      updateHomeDynamic();
      break;
    }
    case 'search-clear': {
      state.search = '';
      const inp = document.getElementById('searchInput');
      if (inp) { inp.value = ''; inp.focus(); }
      updateHomeDynamic();
      break;
    }
    case 'start-day': {
      const part = +btn.dataset.part, day = +btn.dataset.day;
      const nos = dayIndex.get(part + '-' + day) || [];
      const dd = DATA.days.find(x => x.part === part && x.day === day);
      const title = `${fmtDay(part, day)} · ${dd ? dd.title : partName(part)}`;
      const key = `day:P${part}:${String(day).padStart(3, '0')}`;
      const pr = (store.drillProgress && typeof store.drillProgress === 'object') ? store.drillProgress[key] : null;
      if (pr && sessionTrace(pr)) {
        const nd = buildDrillFromSaved(pr, { key, title, nos, meta: { kind: 'day', part, day } });
        if (nd && sessionTrace(nd)) {
          stopAllAudio();
          state.sheet = null;
          state.tab = 'drill';
          state.autoKey = ''; state.autoKoKey = '';
          state.drill = nd;
          saveSessionPos();
          render();
          window.scrollTo(0, 0);
          const target = repTargetActive(byNo.get(nd.nos[nd.idx]));
          toast(`${nd.idx + 1}/${nd.nos.length} 문장 · ${nd.stage}단계${nd.reps > 0 ? ` · 반복 ${Math.min(nd.reps, target)}/${target}` : ''}부터 이어서 시작해요`);
          break;
        }
      }
      startDrill(title, nos, { kind: 'day', part, day });
      break;
    }
    case 'start-weak': {
      const nos = weakNos();
      if (!nos.length) { toast('아직 약점으로 표시된 문장이 없어요. 틀리거나 🔁를 누른 문장이 여기 모여요.'); break; }
      startDrill(`약점·오답 복습 (${nos.length}문장)`, nos, { kind: 'weak' });
      break;
    }
    case 'start-fav': {
      const nos = favNos();
      if (!nos.length) { toast('즐겨찾기한 문장이 없어요. 드릴에서 ☆를 눌러 담아 보세요.'); break; }
      startDrill(`즐겨찾기 (${nos.length}문장)`, nos, { kind: 'fav' });
      break;
    }
    case 'start-search': {
      const items = filteredSearchItems();
      if (!items.length) { toast('검색 결과가 없어요.'); break; }
      startDrill(`검색: “${state.search.trim()}” (${items.length}문장)`, items.map(i => i.no), { kind: 'search', q: state.search.trim() });
      break;
    }
    case 'resume-session': {
      const nd = buildDrillFromSaved(store.lastSession);
      if (!nd) {
        toast('이어서 할 드릴을 찾지 못했어요.');
        store.lastSession = null; saveStore(); render();
        break;
      }
      stopAllAudio();
      state.sheet = null;
      state.tab = 'drill';
      state.autoKey = ''; state.autoKoKey = '';
      state.drill = nd;
      saveSessionPos();
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'dismiss-session': {
      // 카드만 닫기 — drillProgress[key]는 남겨 두어 Day 카드를 누르면 이어할 수 있다
      store.lastSession = null;
      saveStore();
      render();
      break;
    }
    case 'restart-session': {
      const ls = store.lastSession;
      if (!ls || typeof ls !== 'object') break;
      const nos = Array.isArray(ls.nos) ? ls.nos.filter(no => byNo.has(no)) : [];
      if (!nos.length) { store.lastSession = null; saveStore(); render(); break; }
      const meta = Object.assign({}, (ls.meta && typeof ls.meta === 'object') ? ls.meta : {});
      const kind = ls.kind || meta.kind || 'day';
      meta.kind = kind;
      const key = ls.key || drillKeyFor({ kind, title: ls.title, nos, topic: meta.topic, q: meta.q, part: meta.part, day: meta.day });
      if (store.drillProgress && typeof store.drillProgress === 'object' && store.drillProgress[key]) delete store.drillProgress[key];
      store.lastSession = null;
      saveStore();
      startDrill(ls.title || '이어하기', nos, meta);
      if (state.drill) { state.drill.key = key; saveSessionPos(); }
      toast('1번 문장 1단계부터 처음부터 시작해요');
      break;
    }
    /* ---- drill ---- */
    case 'exit-drill': {
      stopAllAudio();
      state.sheet = null;
      state.drill = null;
      state.autoKey = ''; state.autoKoKey = '';
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'drill-restart': {
      drillRestart();
      break;
    }
    case 'set-stage': {
      drillSetStage(+btn.dataset.stage);
      break;
    }
    case 'toggle-star': {
      if (!d) break;
      const no = d.nos[d.idx];
      const p = pEnsure(no);
      p.fav = !p.fav; p.ts = Date.now();
      saveStore();
      render();
      toast(p.fav ? '⭐ 즐겨찾기에 추가했어요' : '즐겨찾기에서 뺐어요');
      break;
    }
    case 'toggle-wrong': {
      if (!d) break;
      const no = d.nos[d.idx];
      const p = pEnsure(no);
      p.wrong = !p.wrong; p.ts = Date.now();
      saveStore();
      render();
      toast(p.wrong ? '🔁 약점 복습에 담았어요' : '약점 복습에서 뺐어요');
      break;
    }
    case 'speak-sentence': {
      const it = drillItem();
      if (!it) break;
      cancelKoGuide();
      if (d && d.stage === 1 && !d.grade && !d.revealed && !d.textMode) {
        // 1단계: 다시 들려주고 끝나면 다시 자동으로 마이크 대기
        state.autoKey = `d:${d.nos[d.idx]}:${d.idx}:${d.nonce}`;
        speakStep1AndQueueMic(it);
        render();
      } else {
        speakEnglishItem(it);
      }
      break;
    }
    case 'speak-english-hint': {
      // 2·3단계: 원할 때만 영어 답을 듣는 작은 힌트 버튼 (자동 마이크 대기는 취소)
      const it = drillItem();
      if (!it) break;
      cancelKoGuide();
      speakEnglishItem(it);
      break;
    }
    case 'speak-ko': {
      // 한국어 뜻 음성 안내를 다시 듣고, 끝나면 다시 마이크 대기
      const it = drillItem();
      if (!it || !d) break;
      cancelKoGuide();
      state.autoKoKey = `k:${d.nos[d.idx]}:${d.idx}:${d.stage}:${d.nonce}`;
      speakKoreanGuideAndQueueMic(applyName(it.kr || ''), it.no, it);
      break;
    }
    case 'set-rate': {
      const rr = parseFloat(btn.dataset.rate);
      if (rr) { store.settings.rate = rr; saveStore(); render(); }
      break;
    }
    case 'toggle-timer': {
      store.settings.timer = !store.settings.timer;
      saveStore();
      render();
      toast(store.settings.timer ? '⏱ 타이머 ON · 말하기 시작하면 카운트다운돼요' : '⏱ 타이머 OFF');
      break;
    }
    case 'toggle-hint': {
      if (!d) break;
      d.hint = !d.hint;
      render();
      break;
    }
    case 'toggle-daytips': {
      if (!d) break;
      d.dayTipsOpen = !d.dayTipsOpen;
      render();
      break;
    }
    case 'open-sheet': {
      cancelKoGuide();   // 시트를 여는 동안 자동 마이크·음성이 뒤에서 겹치지 않게
      if (state.tab === 'drill' && state.listening) stopListeningAndTimer();
      state.sheet = btn.dataset.sheet || '';
      render();
      break;
    }
    case 'close-sheet': {
      // 시트 안쪽 클릭은 무시하고 바깥 배경·닫기 버튼만 닫는다
      if (btn.classList.contains('sheet-backdrop') && e.target.closest && e.target.closest('.sheet')) break;
      if (!state.sheet) break;
      const wasSheet = state.sheet;
      state.sheet = null;
      state.word = null;
      // 드릴에서 메뉴·도움말을 닫으면 1단계 자동 듣기·한국어 안내 → 자동 마이크 대기를 다시 이어 시작한다
      if (state.tab === 'drill' && state.drill && !state.drill.done && wasSheet !== 'word' &&
          !state.drill.grade && !state.drill.revealed && !state.drill.textMode && !state.listening) {
        state.autoKey = '';
        state.autoKoKey = '';
      }
      render();
      break;
    }
    case 'word-info': {
      openWordInfo(btn.dataset.surface || btn.textContent, btn.dataset.word || '');
      break;
    }
    case 'speak-word': {
      if (!state.word) break;
      cancelKoGuide();
      speak(state.word.word, null, 'en-US');
      break;
    }
    case 'toggle-reveal': {
      if (!d) break;
      d.revealed = !d.revealed;
      if (d.revealed) { cancelKoGuide(); stopListeningAndTimer(); }
      render();
      break;
    }
    case 'toggle-mic': toggleMic(); break;
    case 'self-pass': selfCheck(true); break;
    case 'self-fail': selfCheck(false); break;
    case 'toggle-text': {
      const a = activeSess();
      if (!a) break;
      cancelKoGuide();
      stopListeningAndTimer();
      state.micNotice = '';
      state.sheet = null;
      a.s.grade = null;
      a.s.textMode = !a.s.textMode;
      a.s.textDraft = '';
      render();
      break;
    }
    case 'grade-text': {
      const inp = document.getElementById('textInput');
      const val = inp ? inp.value.trim() : '';
      if (!val) { toast('영어 문장을 입력해 주세요.'); break; }
      state.micNotice = '';
      gradeActive(val, 'text');
      break;
    }
    case 'reveal': {
      if (!d) break;
      cancelKoGuide();
      stopListeningAndTimer();
      d.revealed = true;
      render();
      break;
    }
    case 'retry': drillRetry(); break;
    case 'next-rep': {
      if (!d) break;
      cancelKoGuide();
      stopListeningAndTimer();
      if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
      state.micNotice = ''; state.liveTranscript = '';
      d.grade = null; d.transcript = ''; d.textMode = false; d.textDraft = ''; d.revealed = false; d.hint = false; d.nonce++;
      saveSessionPos();
      render();
      break;
    }
    case 'toggle-koguide': {
      store.settings.koGuide = !store.settings.koGuide;
      saveStore();
      if (!store.settings.koGuide) {
        cancelKoGuide();
        if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
      } else {
        state.autoKoKey = '';
      }
      render();
      toast(store.settings.koGuide ? '🇰🇷 한국어 음성 안내 ON' : '🇰🇷 한국어 음성 안내 OFF');
      break;
    }
    case 'next-stage': drillNextStage(); break;
    case 'next-sentence': drillNextSentence(); break;
    case 'prev-sentence': drillPrevSentence(); break;
    case 'toggle-repeat': {
      store.settings.repeatMode = (store.settings.repeatMode !== false) ? false : true;
      saveStore();
      render();
      toast(store.settings.repeatMode ? '🔁 반복 모드 ON · 마지막 단계에서 목표 횟수만큼 반복해요' : '반복 모드 OFF · 한 번 통과하면 완료예요');
      break;
    }
    case 'set-variant': {
      if (!d) break;
      const cur = drillItem();
      if (!cur || !cur.variantCount) break;
      const vi = Math.max(0, Math.min(parseInt(btn.dataset.vi, 10) || 0, cur.variantCount - 1));
      const no = d.nos[d.idx];
      if (drillVariantIndex(d, no) === vi) break;
      cancelKoGuide();
      stopListeningAndTimer();
      if (typeof window !== 'undefined' && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
      state.micNotice = ''; state.liveTranscript = '';
      d.variants[String(no)] = vi;
      rememberVariant(no, vi);
      d.grade = null; d.transcript = ''; d.textMode = false; d.textDraft = ''; d.revealed = false; d.hint = false; d.nonce++;
      // 메뉴가 열려 있는 동안에는 자동 재생을 미뤄 두고, 메뉴를 닫을 때 이어서 들려준다
      state.autoKey = `d:${no}:${d.idx}:${d.nonce}`;
      state.autoKoKey = `k:${no}:${d.idx}:${d.stage}:${d.nonce}`;
      saveSessionPos();
      render();
      toast(`예시 ${vi + 1}/${cur.variantCount}로 바꿨어요`);
      break;
    }
    case 'summary-weak': {
      const nos = weakNos();
      if (!nos.length) { toast('약점 문장이 없어요.'); break; }
      startDrill(`약점·오답 복습 (${nos.length}문장)`, nos, { kind: 'weak' });
      break;
    }
    case 'summary-again': {
      if (!d) break;
      startDrill(d.title, d.nos, { kind: d.kind, part: d.part, day: d.day, q: d.q });
      break;
    }
    case 'summary-home': {
      stopAllAudio();
      state.drill = null;
      state.autoKey = '';
      render();
      window.scrollTo(0, 0);
      break;
    }
    /* ---- roleplay ---- */
    case 'rp-filter': {
      state.rpFilter = btn.dataset.filter || '';
      render();
      break;
    }
    case 'rp-search-clear': {
      state.rpSearch = '';
      const inp = document.getElementById('rpSearchInput');
      if (inp) { inp.value = ''; inp.focus(); }
      updateRpDynamic();
      break;
    }
    case 'rp-search-suggest': {
      state.rpSearch = btn.dataset.q || '';
      state.rpFilter = '';
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'rp-retry-load': {
      dayScenError = '';
      ensureDayScenarios()
        .then(() => { if (state.tab === 'roleplay' && !state.roleplay) render(); })
        .catch(() => { if (state.tab === 'roleplay' && !state.roleplay) render(); });
      render();
      break;
    }
    case 'open-scenario': {
      const id = btn.dataset.id;
      if (!scnMap.get(id)) break;
      stopAllAudio();
      state.sheet = null;
      state.tab = 'roleplay';
      state.roleplay = makeRoleplay(id);
      state.autoKey = '';
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'back-scenarios': {
      stopAllAudio();
      state.sheet = null;
      state.roleplay = null;
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'rp-toggle-log': {
      if (!r) break;
      r.logOpen = !r.logOpen;
      render();
      break;
    }
    case 'rp-speak-npc': {
      if (!r) break;
      const scn = scnMap.get(r.id);
      cancelKoGuide();
      speakEnglishText(scn.turns[r.turnIdx].npc.en);
      break;
    }
    case 'rp-toggle-kr': {
      if (!r) break;
      r.showKr = !r.showKr; render(); break;
    }
    case 'rp-toggle-hint': {
      if (!r) break;
      r.showHint = !r.showHint; render(); break;
    }
    case 'rp-toggle-model': {
      if (!r) break;
      r.showModel = !r.showModel; render(); break;
    }
    case 'rp-speak-model': {
      if (!r) break;
      const scn = scnMap.get(r.id);
      const t = rpTurn(scn, r);
      cancelKoGuide();
      speakEnglishText(t.model, t.no || 0, { variant: (t.variantIdx != null) ? t.variantIdx : null });
      break;
    }
    case 'rp-toggle-mic': toggleMic(); break;
    case 'rp-self-pass': selfCheck(true); break;
    case 'rp-self-fail': selfCheck(false); break;
    case 'rp-toggle-text': {
      if (!r) break;
      stopListeningAndTimer();
      state.micNotice = '';
      r.grade = null;
      r.textMode = !r.textMode;
      r.textDraft = '';
      render();
      break;
    }
    case 'rp-grade-text': {
      const inp = document.getElementById('textInput');
      const val = inp ? inp.value.trim() : '';
      if (!val) { toast('영어로 대답을 입력해 주세요.'); break; }
      state.micNotice = '';
      gradeActive(val, 'text');
      break;
    }
    case 'rp-retry': {
      if (!r) break;
      stopListeningAndTimer();
      stopMp3Audio();
      cancelSpeechSynth();
      state.micNotice = ''; state.liveTranscript = '';
      r.grade = null; r.transcript = ''; r.textMode = false; r.textDraft = '';
      render();
      break;
    }
    case 'rp-next-turn': rpNextTurn(); break;
    case 'rp-restart': {
      if (!r) break;
      stopAllAudio();
      state.sheet = null;
      state.roleplay = makeRoleplay(r.id);
      state.autoKey = '';
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'rp-complete-home': {
      stopAllAudio();
      state.roleplay = null;
      render();
      window.scrollTo(0, 0);
      break;
    }
    /* ---- settings ---- */
    case 'profile-set': {
      const p = btn.dataset.profile;
      if (p === 'custom') {
        store.profile = 'custom';
        if (!store.customName) store.customName = 'Seongje';
      } else {
        store.profile = p;
      }
      saveStore();
      state.autoKey = '';
      render();
      toast(`프로필을 ${profileLabel()}(으)로 바꿨어요`);
      break;
    }
    case 'profile-apply-custom': {
      const inp = document.getElementById('customNameInput');
      const val = inp ? inp.value.trim().slice(0, 20) : '';
      if (!val) { toast('이름을 입력해 주세요.'); break; }
      store.customName = val;
      store.profile = 'custom';
      saveStore();
      state.autoKey = '';
      render();
      toast(`프로필을 ${val}(으)로 바꿨어요`);
      break;
    }
    case 'toggle-theme': {
      const next = isDark() ? 'light' : 'dark';
      store.theme = next;
      saveStore();
      applyTheme();
      render();
      toast(next === 'dark' ? '🌙 다크 모드로 바꿨어요' : '☀️ 라이트 모드로 바꿨어요');
      break;
    }
    case 'toggle-browser-voice': {
      store.settings.browserVoice = !store.settings.browserVoice;
      saveStore();
      stopAllAudio();
      render();
      toast(store.settings.browserVoice ? '음성 엔진: 기기 브라우저 음성' : '음성 엔진: ✨ 고음질 신경망 음성 (MP3)');
      break;
    }
    case 'set-theme': {
      const t = btn.dataset.theme || 'auto';
      store.theme = (t === 'light' || t === 'dark') ? t : 'auto';
      saveStore();
      applyTheme();
      render();
      toast(store.theme === 'auto' ? '화면 테마: 기기 설정에 맞춤' : (store.theme === 'dark' ? '🌙 다크 모드' : '☀️ 라이트 모드'));
      break;
    }
    case 'toggle-autospeak': {
      store.settings.autoSpeak = !store.settings.autoSpeak;
      saveStore();
      render();
      toast(store.settings.autoSpeak ? '🔊 자동 듣기 ON' : '🔇 자동 듣기 OFF');
      break;
    }
    case 'reset-progress': {
      if (typeof window !== 'undefined' && window.confirm && !window.confirm('이 기기에 저장된 진도·오답·즐겨찾기·시나리오 기록을 모두 지울까요?')) break;
      store.progress = {};
      store.scenario = {};
      store.lastSession = null;
      store.drillProgress = {};
      saveStore();
      render();
      toast('이 기기의 진도를 초기화했어요.');
      break;
    }
    default: break;
  }
}

function onInput(e) {
  const t = e.target;
  if (!t || !t.id) return;
  if (t.id === 'searchInput') {
    state.search = t.value;
    updateHomeDynamic();
  } else if (t.id === 'rpSearchInput') {
    state.rpSearch = t.value;
    updateRpDynamic();
  } else if (t.id === 'textInput') {
    const a = activeSess();
    if (a) a.s.textDraft = t.value;
  }
}

function onKeydown(e) {
  const t = e.target;
  if (!t || t.id !== 'textInput') return;
  if (e.key === 'Enter') {
    e.preventDefault();
    const a = activeSess();
    if (!a) return;
    const val = t.value.trim();
    if (!val) { toast('영어 문장을 입력해 주세요.'); return; }
    state.micNotice = '';
    gradeActive(val, 'text');
  }
}

/* =========================================================================
   10. INIT
   ========================================================================= */
function onChange(e) {
  const t = e.target;
  if (!t || !t.dataset || !t.dataset.setting) return;
  const k = t.dataset.setting;
  if (k === 'voiceEn' || k === 'voiceKo') {
    store.settings[k] = t.value || '';
    saveStore();
    refreshVoices();
    const v = pickVoiceFor(k === 'voiceKo' ? 'ko-KR' : 'en-US');
    toast(t.value ? `🗣 목소리를 바꿨어요: ${v ? v.name : ''}` : (k === 'voiceKo' ? '🇰🇷 한국어 목소리: 자동(추천)' : '🇺🇸 영어 목소리: 자동(추천)'));
    if (state.tab === 'settings') render();
  }
}

function bindEvents() {
  const app = document.getElementById('app');
  if (!app) return;
  app.addEventListener('click', onClick);
  app.addEventListener('input', onInput);
  app.addEventListener('change', onChange);
  app.addEventListener('keydown', onKeydown);
  // 앱을 닫거나 백그라운드로 보내는 순간 진행 중인 드릴 위치를 즉시 저장
  if (typeof window !== 'undefined') window.addEventListener('pagehide', persistActiveDrill);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistActiveDrill(); });
  }
}

async function init() {
  try {
    const bust = `v=${DATA_VERSION}&t=${Math.floor(Date.now() / 86400000)}`;
    const [sres, cres] = await Promise.all([
      fetch(`data/sentences.json?${bust}`, { cache: 'no-cache' }),
      fetch(`data/scenarios.json?${bust}`, { cache: 'no-cache' })
    ]);
    if (!sres.ok || !cres.ok) throw new Error('data http ' + sres.status + '/' + cres.status);
    DATA = await sres.json();
    SCEN = await cres.json();
  } catch (err) {
    const app = document.getElementById('app');
    if (app) app.innerHTML = `<div class="boot"><div class="boot-icon">😢</div><div class="boot-title">널스픽</div><div class="boot-msg">문장을 불러오지 못했어요<br>인터넷 연결을 확인한 뒤 새로고침해 주세요.<br><small>${esc(String(err && err.message || err))}</small></div></div>`;
    return;
  }
  DATA.items.forEach(it => byNo.set(it.no, it));
  DATA.days.forEach(d => dayMap.set(d.part + '-' + d.day, d));
  DATA.days.forEach(d => dayIndex.set(d.part + '-' + d.day, []));
  DATA.items.forEach(it => {
    const k = it.part + '-' + it.day;
    if (!dayIndex.has(k)) dayIndex.set(k, []);
    dayIndex.get(k).push(it.no);
  });
  SCEN.scenarios.forEach(s => scnMap.set(s.id, s));
  buildTopicIndex();
  if (window.speechSynthesis) {
    refreshVoices();
    try { window.speechSynthesis.onvoiceschanged = () => { refreshVoices(); if (DATA && state.tab === 'settings') render(); }; } catch (e) {}
  }
  // 시스템 테마 변경 시 '자동'이면 즉시 반영
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onThemeChange = () => {
      if ((store.theme || 'auto') === 'auto') { applyTheme(); render(); }
    };
    if (mq.addEventListener) mq.addEventListener('change', onThemeChange);
    else if (mq.addListener) mq.addListener(onThemeChange);
  } catch (e) {}
  applyTheme();
  bindEvents();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeTokens, withinOneEdit, tokMatch, getAlternatives, getGradedAlternatives, parseDisplay, alignTokens,
    gradeDrill, buildGradeDisplay, mapVariantTokensToFull, makeBlanks, splitSentenceGroups, firstLetterHint,
    matchKeywordGroups, cleanForSpeech, cleanForKoreanSpeech, isContentChunk, isContentToken,
    wordCountForItem, actualWordCount, stageTemplateForWords, stagePlanOf, stageInfo, repTargetForWords, repTargetOf,
    chunkMaskWeight, tokenMaskWeight, splitTrailingPunct
  };
}
