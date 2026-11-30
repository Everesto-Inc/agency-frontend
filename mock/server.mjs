// Fake agency API for local UI work — `npm run dev:mock`. In memory only: nothing is stored, a restart forgets all.
//   Login: ANY email + password. Emails starting with "admin" → admin (plan pro); others → active user (plan free).
//   Create account → plan "none" (waiting for activation) → activate it as admin on Admin → Users.
//   Env: MOCK_PORT (default 8000), MOCK_SLOW=1 (slower streaming, to watch the typing bubble).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';

const PORT = Number(process.env.MOCK_PORT ?? 8000);
const SLOW = process.env.MOCK_SLOW === '1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const day = d => `2026-11-${String(d).padStart(2, '0')}T09:00:00Z`;

// ---- in-memory accounts ----------------------------------------------------------------------------------------
const users = new Map(); // email → account
const add = (email, plan, role = 'user', active = true, created = day(20)) =>
  users.set(email, { id: uid(), email, plan, role, is_active: active, created_at: created, plan_expires_at: null,
    daily_question_limit: null, questions_today: 0 });
const DEFAULT_QUESTIONS = 20;
const limitOf = u => (u.role === 'admin' || u.role === 'service' ? null : u.daily_question_limit ?? DEFAULT_QUESTIONS);
add('admin@everesto.live', 'pro', 'admin', true, day(1));
add('maya@example.com', 'free', 'user', true, day(10));
add('jules@shop.fr', 'pro', 'user', true, day(12));
add('nora@startup.io', 'none', 'user', true, day(24));
add('leo.martin@mail.com', 'none', 'user', true, day(25));
add('evals@agency.internal', 'internal', 'service', true, day(2));
add('spam@bot.xyz', 'none', 'user', false, day(21));

// sign-up profiles (leo.martin = an older account without one → the app asks "who are you?" once)
const OCC = { student: 'Student', software_it: 'Software & IT', engineering: 'Engineering', business_finance: 'Business & finance',
  healthcare: 'Healthcare', education: 'Education', other: 'Other' };
const setProfile = (email, p) => {
  users.get(email).profile = { occupation_other: null, organization: null, country: null, use_cases: [], referral: null,
    terms_accepted_at: new Date().toISOString(), ...p, occupation_label: OCC[p.occupation] ?? p.occupation };
};
setProfile('admin@everesto.live', { first_name: 'Jacer', last_name: 'Khadka', date_of_birth: '1994-03-08', occupation: 'software_it', country: 'FR' });
setProfile('maya@example.com', { first_name: 'Maya', last_name: 'Laurent', date_of_birth: '2003-06-21', occupation: 'student', organization: 'Sorbonne Université', country: 'FR', use_cases: ['ev'] });
setProfile('jules@shop.fr', { first_name: 'Jules', last_name: 'Moreau', date_of_birth: '1988-11-02', occupation: 'business_finance', organization: 'Boutique Moreau', country: 'FR' });
setProfile('nora@startup.io', { first_name: 'Nora', last_name: 'Haddad', date_of_birth: '1999-01-15', occupation: 'engineering', organization: 'Volta Labs', country: 'DE', use_cases: ['ev', 'finance'] });
setProfile('spam@bot.xyz', { first_name: 'Free', last_name: 'Money', date_of_birth: '1990-01-01', occupation: 'other', occupation_other: 'Prize winner' });
const AGE_MIN = 16;
const profileErrors = p => {
  const errs = [];
  const name = /^\p{L}+(?:[ '’.-]\p{L}+)*\.?$/u;
  for (const k of ['first_name', 'last_name']) if (!name.test((p?.[k] ?? '').trim())) errs.push({ loc: ['body', 'profile', k], msg: 'Value error, use letters only (spaces, hyphens and apostrophes are fine)' });
  const born = new Date(`${p?.date_of_birth}T00:00:00Z`);
  const age = (Date.now() - born.getTime()) / (365.25 * 864e5);
  if (Number.isNaN(age) || age < AGE_MIN) errs.push({ loc: ['body', 'profile', 'date_of_birth'], msg: `Value error, you must be at least ${AGE_MIN} to create an account` });
  if (!OCC[p?.occupation]) errs.push({ loc: ['body', 'profile', 'occupation'], msg: 'Input should be a known occupation' });
  return errs;
};

const PLAN_NAMES = { none: 'No subscription', free: 'Free', pro: 'Pro', internal: 'Internal' };
const TOPICS = [
  { topic: 'ev_research', display_name: 'EV Helper', description: 'Range, charging and real cost of electric cars', framework: 'crewai', plans: ['free', 'pro', 'internal'] },
  { topic: 'product_finder', display_name: 'Product Finder', description: 'Finds shops and the cheapest verified offer', framework: 'crewai', plans: ['pro', 'internal'] },
  { topic: 'finance', display_name: 'Finance Analyst', description: 'A small team of analysts looks at a stock', framework: 'autogen', plans: ['pro', 'internal'] },
];
const meOf = u => ({
  id: u.id, email: u.email, role: u.role, plan: u.plan, plan_display_name: PLAN_NAMES[u.plan] ?? u.plan,
  entitled_topics: TOPICS.filter(t => t.plans.includes(u.plan)).map(t => t.topic), max_model_tier: u.plan === 'pro' ? 'high' : 'low',
  daily_question_limit: limitOf(u), questions_today: u.questions_today, profile: u.profile ?? null,
});

// token = "mock." + base64(email) — fine for a fake
const tokenFor = u => `mock.${Buffer.from(u.email).toString('base64url')}`;
const userOf = req => {
  const t = (req.headers.authorization ?? '').replace(/^Bearer /, '') || '';
  if (!t.startsWith('mock.')) return null;
  const u = users.get(Buffer.from(t.slice(5), 'base64url').toString());
  return u?.is_active ? u : null;
};
const pairFor = u => ({ access_token: tokenFor(u), refresh_token: tokenFor(u), expires_in: 900, plan: u.plan, token_type: 'bearer' });

// ---- in-memory chat history (per user email) ---------------------------------------------------------------------
const convs = new Map(); // email → Map(id → { id, title, pinned, turns, last_topic, created_at, updated_at, messages })
const convsOf = u => { if (!convs.has(u.email)) convs.set(u.email, new Map()); return convs.get(u.email); };
const ago = h => new Date(Date.now() - h * 3600_000).toISOString();
const seedFor = u => {
  const m = convsOf(u);
  if (m.size) return;
  [
    ['Charging cost of a Tesla Model 3 at home', 'ev_research', 1, true],
    ['Best price for an iPad Air M2', 'product_finder', 3, false],
    ['Is NVIDIA overvalued?', 'finance', 26, false],
    ['Kia EV6 vs Ioniq 5 range in winter', 'ev_research', 80, false],
    ['Cheapest Dyson V15 in Germany', 'product_finder', 400, false],
  ].forEach(([title, topic, h, pinned], i) => {
    const id = `seed${i}${u.id.slice(-4)}`;
    m.set(id, { id, title, pinned, turns: 1, last_topic: topic, created_at: ago(h), updated_at: ago(h), messages: [
      { request_id: `${id}-1`, topic, prompt: title + '?', answer: i === 4 ? null : ANSWERS[topic], status: 'success', created_at: ago(h), total_tokens: 8800, cost_usd: 0.0031, models: ['gemini-2.5-flash'] },
    ].map(x => (i === 4 ? { ...x, prompt: null } : x)) });
  });
};
const summary = ({ messages, ...c }) => c;

// ---- sample usage ----------------------------------------------------------------------------------------------
const totals = (c, r, t) => ({ cost_usd: c, runs: r, total_tokens: t, prompt_tokens: Math.round(t * 0.7), completion_tokens: Math.round(t * 0.3), llm_calls: r * 3, cached_runs: 2 });
const daily = Array.from({ length: 25 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, cost_usd: +(Math.abs(Math.sin(i / 2.3)) * 0.4 + 0.05).toFixed(3), runs: 3 + (i % 5), total_tokens: 20000 + i * 900, llm_calls: 9, by_topic: {} }));
const byTopic = [
  { topic: 'ev_research', display_name: 'EV Helper', kind: 'agent', share_of_cost: 0.52, avg_cost_per_run: 0.031, totals: totals(2.41, 77, 812000) },
  { topic: 'product_finder', display_name: 'Product Finder', kind: 'agent', share_of_cost: 0.33, avg_cost_per_run: 0.027, totals: totals(1.52, 56, 540000) },
  { topic: 'finance', display_name: 'Finance Analyst', kind: 'agent', share_of_cost: 0.15, avg_cost_per_run: 0.045, totals: totals(0.69, 15, 230000) },
];
const months = { current: '2026-11', months: [{ month: '2026-11', label: 'November 2026', has_data: true, is_current: true }, { month: '2026-10', label: 'October 2026', has_data: true, is_current: false }] };
const runs = { runs: 148, successful: 141, failed: 7, success_rate: 0.953, cache_hit_rate: 0.12, avg_latency_ms: 8400, positive_feedback: 12, negative_feedback: 2 };
const period = { month: '2026-11', label: 'November 2026', start: '2026-11-01', end: '2026-11-30', days: 30, is_current: true };
const recent = ['ev_research', 'product_finder', 'finance', 'ev_research'].map((t, i) => ({ request_id: `r${i}`, topic: t, status: i === 2 ? 'error' : 'success', created_at: `2026-11-24T1${i}:2${i}:00Z`, total_tokens: 9000 + i * 1300, prompt_tokens: 6000, completion_tokens: 3000, cost_usd: 0.021 + i * 0.008, llm_calls: 3, latency_ms: 7000, cache_hit: i === 3, feedback_score: null }));
const models = [
  ['gemini-2.5-flash', 'medium', 2900, 21.3, 0.004], ['gemini-2.5-flash-lite', 'low', 5100, 6.1, 0.002], ['gemini-2.5-pro', 'high', 310, 11, 0.01],
].map(([model, tier, calls, cost_usd, error_rate]) => ({ model, tier, calls, cost_usd, error_rate, cache_hit_rate: 0.1, share_of_cost: cost_usd / 38.4, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }));

const PIC = 'a'.repeat(64);
const UPLOADS = new Map();
// admin mock data: guardrail events, quality, eval cases, settings versions (in memory)
// admin → runs: a slow research question (before the speed fixes) and a fast small-talk one
const call = (t0, startMs, ms, client_id, task, model, tier, status = 'success') => ({ client_id, task, prompt_ref: null, requested_model: `task-${task}`,
  route_source: 'task', route_reason: `task '${task}'`, tier, model, attempt: 1, status, error_type: status === 'success' ? null : 'Timeout',
  cached: false, canary: false, pii_redactions: 0, prompt_tokens: 900, completion_tokens: 200, cost_usd: 0.0008, latency_ms: ms,
  created_at: new Date(t0 + startMs + ms + 1500).toISOString(), started_at: new Date(t0 + startMs).toISOString() });
const RUNS = (() => {
  const a = Date.now() - 3600e3, b = Date.now() - 600e3;
  const base = { user_id: 'u-1', user_email: 'maya@example.com', error_code: null, cache_hit: false, feedback_score: null, prompt_fingerprint: null };
  return [
    { ...base, request_id: 'run-fast', topic: 'ev_research', prompt: 'who are you?', status: 'success', latency_ms: 1300, cost_usd: 0.0002, llm_calls: 1,
      created_at: new Date(b).toISOString(), calls: [call(b, 150, 1050, 'ev_research', 'smalltalk', 'gemini-flash-lite', 'low')] },
    { ...base, request_id: 'run-slow', topic: 'ev_research', prompt: 'Range and charging time of the 2024 Kia EV6 in Germany?', status: 'success',
      latency_ms: 31800, cost_usd: 0.0091, llm_calls: 5, created_at: new Date(a + 4200).toISOString(), calls: [
        call(a, 0, 4100, 'edge', 'topic_classification', 'gemini-flash-lite', 'low'),
        call(a, 4600, 6200, 'ev_research', 'intent_parsing', 'gemini-flash-lite', 'low'),
        call(a, 11200, 5200, 'ev_research', 'extraction', 'gemini-flash-lite', 'low', 'error'),
        call(a, 16500, 4300, 'ev_research', 'extraction', 'gemini-flash', 'mid'),
        call(a, 23400, 12100, 'ev_research', 'synthesis', 'gemini-flash', 'mid'),
      ] },
  ];
})();
const GUARD = [];
const guard = (kind, action, topic, detail, email, at = new Date()) =>
  GUARD.push({ id: GUARD.length + 1, created_at: at.toISOString(), service: kind === 'pii_masked' ? 'model-gateway' : 'topic-ev-research',
    kind, action, topic, user_id: email ? 'u-' + email.length : null, user_email: email ?? null, request_id: null, detail });
for (const [kind, action, topic, detail, h] of [
  ['quota', 'blocked', 'ev_research', 'QUOTA_EXCEEDED', 3], ['pii_masked', 'masked', 'product_finder', 'email ×1, phone ×1', 5],
  ['grounding', 'dropped', 'ev_research', 'not on www.example-ev.com: range_km', 9], ['injection', 'flagged', 'finance', 'patterns: ignore_instructions, reveal_system_prompt (question, score 0.91)', 26],
  ['upload_refused', 'blocked', null, 'BAD_REQUEST: Only JPEG, PNG or WebP pictures can be sent', 30], ['rate_limit', 'blocked', 'ev_research', 'RATE_LIMITED', 50],
  ['grounding', 'dropped', 'product_finder', 'price not on shop.example.fr', 75], ['unsafe_url', 'blocked', 'product_finder', 'host resolves to non-public address: intranet.local', 100],
  ['pii_masked', 'masked', 'ev_research', 'email ×2', 130], ['quota', 'blocked', 'finance', 'QUOTA_EXCEEDED', 140],
]) guard(kind, action, topic, detail, 'maya@example.com', new Date(Date.now() - h * 36e5));
const QUALITY = [
  { topic: 'ev_research', offline: { id: 1, cases: 24, created_at: new Date(Date.now() - 864e5).toISOString(), gate_passed: true, git_sha: '2da9c25a', label: 'nightly', mean_cost_usd: 0.004, mean_judge_score: 4.3, pass_rate: 0.92 },
    online: { judge_score_24h: 4.4, judge_score_7d: 4.2, judged_7d: 31 }, drift: { at: new Date().toISOString(), flagged: [], metrics: {} } },
  { topic: 'product_finder', offline: { id: 2, cases: 18, created_at: new Date(Date.now() - 864e5).toISOString(), gate_passed: false, git_sha: '2da9c25a', label: 'nightly', mean_cost_usd: 0.006, mean_judge_score: 3.6, pass_rate: 0.72 },
    online: { judge_score_24h: 3.5, judge_score_7d: 3.9, judged_7d: 12 }, drift: { at: new Date().toISOString(), flagged: ['judge_score_drop'], metrics: {} } },
  { topic: 'finance', offline: null, online: { judge_score_24h: null, judge_score_7d: 4.0, judged_7d: 4 }, drift: null },
];
const CASES = [
  { id: 1, topic: 'ev_research', source_request_id: 'seed-1', prompt: 'Range of the Kia EV6 in winter?', answer: 'About 528 km (WLTP)…', label: 'negative',
    comment: 'gave the WLTP number, not winter', status: 'candidate', checks: {}, created_at: new Date(Date.now() - 2 * 864e5).toISOString() },
];
const SETTINGS = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'));
const VERSIONS = [];
const DRAFTS = [];
const DATASETS = [];
const TESTS = [];
// a mock test advances one question per poll: the draft does a bit better, on another model
const view = ({ rows, ...t }) => t;
const tick = t => {
  if (t.status === 'queued') Object.assign(t, { status: 'running', started_at: new Date().toISOString() });
  if (t.status === 'cancelling') Object.assign(t, { status: 'cancelled', finished_at: new Date().toISOString() });
  if (t.status !== 'running') return;
  const c = t.rows[t.done_cases];
  const v = (good, model) => ({ passed: good, judge_score: good ? 4.4 : 3.1, failures: good ? [] : ['missing: km'], rationale: good ? 'grounded and complete' : 'no unit given',
    cost_usd: model.includes('lite') ? 0.0021 : 0.0034, latency_ms: model.includes('lite') ? 6100 : 4300, models: [model], status: 'success',
    answer: good ? `${c.prompt} → about 570 km (WLTP), source cited.` : `${c.prompt} → about 570.` });
  const live = v(t.done_cases % 3 !== 0, 'gemini-flash-lite');
  t.results.push({ case_id: c.id, topic: c.topic, prompt: c.prompt, variants: t.draft_id ? { live, draft: v(true, 'gemini-flash') } : { live } });
  t.done_cases += 1;
  if (t.done_cases >= t.total_cases) {
    const sum = k => { const rs = t.results.map(r => r.variants[k]); return { cases: rs.length, pass_rate: rs.filter(r => r.passed).length / rs.length,
      mean_judge_score: rs.reduce((a, r) => a + r.judge_score, 0) / rs.length, mean_cost_usd: rs.reduce((a, r) => a + r.cost_usd, 0) / rs.length,
      total_cost_usd: rs.reduce((a, r) => a + r.cost_usd, 0), p95_latency_ms: Math.max(...rs.map(r => r.latency_ms)), models: { [rs[0].models[0]]: rs.length } }; };
    Object.assign(t, { status: 'done', finished_at: new Date().toISOString(), summary: t.draft_id ? { live: sum('live'), draft: sum('draft') } : { live: sum('live') } });
  }
};
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const merge = (a, b) => (isObj(a) && isObj(b) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, k in b ? merge(a[k], b[k]) : a[k]])) : b);
const diff = (a, b) => (isObj(a) && isObj(b) ? Object.fromEntries(Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => [k, diff(a[k], b[k])])) : b);
const negatives = (v, path = []) => (isObj(v) ? Object.entries(v).flatMap(([k, x]) => negatives(x, [...path, k])) : typeof v === 'number' && v < 0 ? [path.join('.')] : []); // id → { owner, type, data, session } (in memory, gone on restart)
const ANSWERS = {
  ev_research: `**Hyundai Ioniq 5 (2024), Germany**\n\n| Version | Battery | WLTP range |\n|---|---|---|\n| Standard | 63 kWh | 384 km |\n| Long Range RWD | 84 kWh | 570 km |\n\nCharging 10→80 % takes about **18 minutes** on a 350 kW charger. At German home prices (≈ 0.36 €/kWh) a full charge of the 84 kWh battery costs about **27 €**.`,
  product_finder: `Cheapest verified offers for **Sony WH-1000XM5** in France:\n\n1. **279 €** — shop A (in stock, free delivery)\n2. **289 €** — shop B (2–3 days)\n3. **299 €** — shop C\n\nPrices were checked on the shop pages a minute ago.`,
  finance: `**Apple (AAPL)** trades at about **31× earnings**, above the peer median (~24×).\n\n- Strong cash flow and buybacks support the premium.\n- Growth is slower than the multiple suggests.\n\n_Not investment advice._`,
};
const route = prompt => (/stock|share|price.*(apple|aapl)|invest|earnings/i.test(prompt) ? 'finance' : /cheap|price|buy|shop|offer/i.test(prompt) ? 'product_finder' : 'ev_research');

// ---- http ------------------------------------------------------------------------------------------------------
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const send = (res, status, body) => {
  res.writeHead(status, { ...CORS, ...(body === undefined ? {} : { 'content-type': 'application/json' }) });
  res.end(body === undefined ? undefined : JSON.stringify(body));
};
const fail = (res, status, code, message) => send(res, status, { error: { code, message, request_id: null, details: null } });
const body = req => new Promise(r => { let s = ''; req.on('data', c => (s += c)); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } }); });


// ---- guided advisor (canned steps: must-know → one refining question → result), profile, admin data -------------
const ADV = new Map();      // session id → { email, stage, answers }
const PROFILE = new Map();  // email → Map(key → { domain, key, value, source, updated_at })
const Q = (key, label, help, options, when) => ({ key, label, help, options: options.map(([id, l]) => ({ id, label: l })), ...(when ? { when } : {}) });
const CAR = { current_car: ['diesel', 'petrol', 'hybrid', 'phev'] };
const MUSTS = [
  { title: 'Your car today', intro: "We start from what you drive now — that's what your electric car is compared with, euro for euro.", questions: [
    Q('current_car', 'What do you drive today?', "The car you'd replace. It's the baseline for your savings and CO₂.",
      [['diesel', 'Diesel'], ['petrol', 'Petrol'], ['hybrid', 'Hybrid (not plug-in)'], ['phev', 'Plug-in hybrid'], ['none', 'No car yet']]),
    Q('fuel_spend_month', 'Roughly what do you spend on fuel per month?', 'A rough figure from your bank statement is perfect.',
      [['lt80', 'under €80'], ['f80_150', '€80–150'], ['f150_250', '€150–250'], ['gt250', 'over €250'], ['unknown', 'Not sure — work it out']], CAR),
    Q('car_age', 'How old is it?', 'Age decides how much it costs to keep — and how much it is still worth.',
      [['lt5', 'under 5 years'], ['a5_10', '5–10 years'], ['gt10', 'over 10 years'], ['unknown', "I'd rather not say"]], CAR)] },
  { title: 'How you really drive', intro: "Your real days and trips decide how you'll charge. For most drivers it's simpler than they expect.", questions: [
    Q('km_per_year', 'How far do you drive in a year?', 'The mileage on your last service is a good guide.',
      [['lt8', 'under 8,000 km'], ['k8_15', '8,000–15,000 km'], ['k15_25', '15,000–25,000 km'], ['gt25', 'over 25,000 km'], ['unknown', "I don't know"]]),
    Q('daily_km', 'On a typical day, how far do you drive?', 'Commute, school run, shopping — a normal weekday.',
      [['lt30', 'under 30 km'], ['d30_80', '30–80 km'], ['d80_150', '80–150 km'], ['gt150', 'over 150 km'], ['unknown', 'It varies a lot']]),
    Q('longest_trip', 'Your longest trip, a few times a year?', "Holidays, family visits. We'll show the charging stops in each car.",
      [['lt300', 'under 300 km'], ['t300_600', '300–600 km'], ['gt600', 'over 600 km'], ['unknown', 'I rarely drive far']]),
    Q('home_charging', 'Where does the car sleep at night?', 'Charging where the car already parks is the cheapest and easiest way.',
      [['home', 'House with a garage or driveway'], ['flat', 'Flat with a private parking space'], ['work', 'In the street — but I can charge at work'],
       ['neither', 'In the street'], ['unknown', 'Not sure yet']]),
    Q('seats_needed', 'Who usually travels with you?', '', [['two', 'Mostly alone or with one person'], ['family', 'A family of up to 5'], ['seven', '6 or 7 people'], ['unknown', 'It depends']])] },
  { title: "How you'd like to pay", intro: "Cash, loan or leasing — we match the cars to your budget the way you'll actually pay for it.", questions: [
    Q('payment', 'How would you like to pay?', 'Most new cars in France are leased.',
      [['cash', 'Pay in full'], ['loan', 'With a car loan'], ['lease', 'Leasing (LOA / LLD)'], ['unknown', 'Not decided yet']]),
    Q('budget', 'Your budget for the car?', 'The list price in France, before any bonus or trade-in.',
      [['lt20', 'under €20,000'], ['b20_30', '€20,000–30,000'], ['b30_40', '€30,000–40,000'], ['b40_60', '€40,000–60,000'], ['gt60', 'over €60,000'], ['unknown', "I don't know yet"]],
      { payment: ['cash', 'loan', 'unknown'] }),
    Q('budget_month', 'Your monthly budget?', "What you'd pay per month on a lease, insurance not included.",
      [['lt250', 'under €250 a month'], ['m250_400', '€250–400 a month'], ['m400_600', '€400–600 a month'], ['gt600', 'over €600 a month'], ['unknown', "I don't know yet"]],
      { payment: ['lease'] })] },
].map((f, i) => ({ ...f, stage: 'must_know', candidates_left: 64, step: i + 1, steps: 3 }));
const MUST = { questions: MUSTS.flatMap(f => f.questions) };
const REFINE = {
  title: 'Your switch to electric', intro: '23 cars fit so far — one question to narrow it down.', stage: 'refine', candidates_left: 23, step: 1, steps: 1,
  questions: [{ key: 'body_type', label: 'Which shape suits you?', help: '', options: [
    { id: 'city', label: 'Compact city car', cars: 6 }, { id: 'family', label: 'Hatchback or estate', cars: 9 },
    { id: 'suv', label: 'SUV / crossover', cars: 8 }, { id: 'any', label: 'No preference' }] }],
};
const RESULT = (answers) => ({
  candidates_left: 8,
  shortlist: [
    { entity: 'renault|5 e-tech', name: 'Renault 5 E-Tech', facts: { price_fr: 27990, range_km: 410, dc_kw: 100, consumption_kwh_100km: 14.9, body_type: 'city', factory_country: 'FR', year: 2025 },
      unknown: [], annual_energy_eur: 562, why: ['€20,000–30,000', 'Compact city car'], annual_saving_eur: 1238,
      trip: { km: 500, stops: 2, minutes_per_stop: 30 }, overnight_km: { socket: 154, wallbox: 497 } },
    { entity: 'citroen|e-c3', name: 'Citroën ë-C3', facts: { price_fr: 23300, range_km: 320, dc_kw: 100, consumption_kwh_100km: 16.5, body_type: 'city', factory_country: 'SK', year: 2025 },
      unknown: [], annual_energy_eur: 622, why: ['€20,000–30,000', 'Compact city car'], annual_saving_eur: 1178,
      trip: { km: 500, stops: 2, minutes_per_stop: 25 }, overnight_km: { socket: 139, wallbox: 448 } },
    { entity: 'leapmotor|t03', name: 'Leapmotor T03', facts: { range_km: 265, dc_kw: 48, consumption_kwh_100km: 15.8, body_type: 'city', year: 2025 },
      unknown: ['price_fr'], annual_energy_eur: 596, why: ['Compact city car'], annual_saving_eur: 1204,
      trip: { km: 500, stops: 3, minutes_per_stop: 35 }, overnight_km: { socket: 146, wallbox: 468 } },
  ],
  switch: answers.current_car === 'none' ? { current: 'No car yet', fuel: null, annual_fuel_eur: null, litres_per_year: null, co2_avoided_kg: null, years: 5, typical_day: '30–80 km',
      insights: ['No car to replace: you start directly with the lowest running costs on the road.'] }
    : { current: 'Diesel', fuel: 'diesel', annual_fuel_eur: 1800, litres_per_year: 1000, co2_avoided_kg: 2680, years: 5, typical_day: '30–80 km', insights: [
      'Every litre of diesel puts about 2.7 kg of CO₂ out of the exhaust. An electric car puts out none.',
      'Past 10 years, big repairs are only a matter of time. This is the cheapest moment to switch rather than repair.',
      'A 30–80 km day is covered by one night on an ordinary home socket — no special installation needed.',
      'Home charging is the cheapest energy a car can run on: plug in at night, leave full every morning.'] },
  answers: Object.entries(answers).map(([k, v]) => ({ question: OPTIONS[k]?.label ?? k, source: v === 'unknown' ? 'default' : 'form',
    answer: OPTIONS[k]?.options.find(o => o.id === v)?.label ?? v })),
  assumptions: ['Costs use 15,000 km per year (the middle of your range).', 'Electricity 0.2516 €/kWh (Eurostat); public charging costs more and is not included.',
    'Fuel today: 150 € a month (the middle of your answer) × 12.',
    'CO₂ avoided = exhaust CO₂ of the fuel no longer burned (2.68 kg per litre of diesel); making the battery and the electricity are not counted.',
    'Trips: motorway range ≈ 75% of the official range, leave at 100 %, stop at 10 %, charge to 80 % — an estimate, weather and speed change it.',
    "Some values aren't known yet for some cars — they are being looked up; those cars were kept rather than hidden."],
});
const OPTIONS = Object.fromEntries([...MUST.questions, ...REFINE.questions].map(q => [q.key, q]));
const VALUES = { lt20: { max: 20000 }, b20_30: { min: 20000, max: 30000 }, b30_40: { min: 30000, max: 40000 }, gt40: { min: 40000 },
  lt8: { min: 4000, max: 8000 }, k8_15: { min: 8000, max: 15000 }, k15_25: { min: 15000, max: 25000 }, gt25: { min: 25000, max: 35000 } };
const advStep = (sid, a) => typeof a.stage === 'number' ? { session_id: sid, domain: 'ev', kind: 'form', form: MUSTS[a.stage] }
  : a.stage === 'refine' ? { session_id: sid, domain: 'ev', kind: 'form', form: REFINE }
  : { session_id: sid, domain: 'ev', kind: 'result', result: RESULT(a.answers) };
const FACTS = [
  { id: 1, domain: 'ev', entity: 'kia|ev3', field: 'factory_country', value: 'KR', unit: null, source_kind: 'open_data', source_name: 'Wikidata',
    source_url: 'https://www.wikidata.org/wiki/Q125545236', quote: 'Wikidata Q125545236 (Kia EV3): location of creation Gwangmyeong, South Korea',
    retrieved_at: ago(5), valid_until: ago(-24 * 365), status: 'needs_review', reviewed_by: null, reviewed_at: null, current: false },
  { id: 2, domain: 'ev', entity: 'renault|zoe', field: 'body_type', value: 'family', unit: null, source_kind: 'official', source_name: 'ADEME Car Labelling',
    source_url: 'https://data.ademe.fr/datasets/ademe-car-labelling', quote: 'ADEME Car Labelling — RENAULT ZOE (ZOE R135): Carrosserie BERLINE',
    retrieved_at: ago(7), valid_until: ago(-24 * 700), status: 'needs_review', reviewed_by: null, reviewed_at: null, current: false },
  { id: 3, domain: 'ev', entity: 'kia|ev3', field: 'body_type', value: 'suv', unit: null, source_kind: 'maker', source_name: 'kia.com',
    source_url: 'https://www.kia.com/fr/', quote: 'Le Kia EV3, SUV 100 % électrique', retrieved_at: ago(30), valid_until: ago(-24 * 700),
    status: 'verified', reviewed_by: null, reviewed_at: null, current: true },
];
const QUEUE_COUNTS = { queued: 12, running: 0, done: 84, failed: 9 };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const m = req.method;
  if (m === 'OPTIONS') return send(res, 204);
  await sleep(120); // feel a bit like a network

  // auth (no passwords checked — it's a fake)
  if (m === 'POST' && p === '/api/v1/auth/login') {
    const { email = '' } = await body(req);
    const e = email.toLowerCase();
    if (!users.has(e)) add(e, e.startsWith('admin') ? 'pro' : 'free', e.startsWith('admin') ? 'admin' : 'user', true, day(25));
    const acc = users.get(e);
    if (!acc.is_active) return fail(res, 403, 'ACCOUNT_DISABLED', 'An admin has deactivated this account.');
    return send(res, 200, pairFor(acc));
  }
  if (m === 'POST' && p === '/api/v1/auth/register') {
    const { email = '', profile } = await body(req);
    const e = email.toLowerCase();
    const errs = profileErrors(profile);
    if (errs.length) return send(res, 422, { error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: { errors: errs } } });
    if (users.has(e)) return fail(res, 409, 'CONFLICT', 'Email already registered');
    add(e, 'none', 'user', true, new Date().toISOString());
    const { accept_terms: _t, ...fields } = profile;
    setProfile(e, fields);
    return send(res, 201, pairFor(users.get(e)));
  }
  if (m === 'POST' && p === '/api/v1/auth/refresh') {
    const { refresh_token = '' } = await body(req);
    const acc = userOf({ headers: { authorization: `Bearer ${refresh_token}` } });
    if (acc && !acc.is_active) return fail(res, 403, 'ACCOUNT_DISABLED', 'An admin has deactivated this account.');
    return acc ? send(res, 200, pairFor(acc)) : fail(res, 401, 'UNAUTHORIZED', 'Session expired');
  }
  if (m === 'POST' && p === '/api/v1/auth/logout') return send(res, 204);

  const me = userOf(req);
  // pictures are public (an <img> can't send a token), like the real API
  if (m === 'GET' && p === `/api/v1/images/${PIC}`) {
    res.writeHead(200, { ...CORS, 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><rect x="70" y="140" width="340" height="60" rx="18" fill="#e2e8f0"/><path d="M130 140 L170 95 H310 L350 140 Z" fill="#cbd5e1"/><circle cx="150" cy="205" r="26" fill="#0f172a"/><circle cx="330" cy="205" r="26" fill="#0f172a"/><text x="240" y="255" font-family="sans-serif" font-size="16" fill="#fff" text-anchor="middle">mock picture · Ioniq 5</text></svg>`);
  }
  if (!me) return fail(res, 401, 'UNAUTHORIZED', 'Not signed in');

  // pictures a user sent: upload on Send (raw body), then only the owner can load them — like the real API
  if (m === 'POST' && p === '/api/v1/uploads') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const data = Buffer.concat(chunks);
    if (data.length > 2_000_000) return fail(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
    const id = randomBytes(32).toString('hex');
    UPLOADS.set(id, { owner: me.email, type: req.headers['content-type'] ?? 'image/jpeg', data, session: u.searchParams.get('session_id') });
    return send(res, 201, { id, path: `/api/v1/images/${id}`, content_type: UPLOADS.get(id).type, size_bytes: data.length });
  }
  if (m === 'GET' && p.startsWith('/api/v1/images/') && UPLOADS.has(p.slice(15))) {
    const up = UPLOADS.get(p.slice(15));
    if (up.owner !== me.email) return fail(res, 404, 'NOT_FOUND', 'Picture not found');
    res.writeHead(200, { ...CORS, 'content-type': up.type, 'cache-control': 'private, max-age=86400' });
    return res.end(up.data);
  }

  if (m === 'GET' && p === '/api/v1/auth/me') return send(res, 200, meOf(me));
  if (m === 'PUT' && p === '/api/v1/auth/me/password') return send(res, 204);
  if ((m === 'POST' || m === 'PUT') && p === '/api/v1/auth/me/profile') {
    const b = await body(req);
    const errs = profileErrors(b);
    if (errs.length) return send(res, 422, { error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: { errors: errs.map(x => ({ ...x, loc: ['body', x.loc[2]] })) } } });
    if (m === 'PUT' && !me.profile) return fail(res, 404, 'NOT_FOUND', 'No profile yet');
    const { accept_terms: _t, ...fields } = b;
    if (m === 'POST' && me.profile) return send(res, 201, me.profile);
    setProfile(me.email, { ...(me.profile ?? {}), ...fields });
    return send(res, m === 'POST' ? 201 : 200, me.profile);
  }
  if (m === 'GET' && p === '/api/v1/auth/me/export') return send(res, 200, { account: meOf(me), note: 'mock export' });
  if (m === 'GET' && p === '/api/v1/topics') {
    return send(res, 200, TOPICS.map(({ plans, ...t }) => ({ ...t, entitled: plans.includes(me.plan), run_path: '', docs_path: '', daily_request_limit: null })));
  }
  if (m === 'GET' && p.endsWith('/dashboard/months')) return send(res, 200, months);
  if (m === 'GET' && p === '/api/v1/dashboard') {
    return send(res, 200, { account: { id: me.id, email: me.email, plan: me.plan }, period, currency: 'USD', totals: totals(4.62, 148, 1582000), previous_month: totals(3.9, 120, 1300000), change: { cost_usd_pct: 18.5, runs_pct: 23.3, total_tokens_pct: 21.7 }, runs, daily, by_topic: byTopic, recent_runs: recent, today: { tokens: 31200, token_limit: 50000, cost_usd: 0.031, cost_limit_usd: 0.05, by_topic: {} } });
  }
  if (m === 'POST' && p === '/api/v1/chat') {
    if (me.plan === 'none') return fail(res, 403, 'SUBSCRIPTION_REQUIRED', 'Your account is waiting for activation');
    const limit = limitOf(me);
    if (limit != null && me.questions_today >= limit) {
      return fail(res, 429, 'QUOTA_EXCEEDED', `You've used your ${limit} questions for today. New questions are possible after 00:00 UTC.`);
    }
    me.questions_today += 1;
    const { prompt = '', topic, session_id = 'default', image_ids = [] } = await body(req);
    if (image_ids.length > 4 || image_ids.some(i => UPLOADS.get(i)?.owner !== me.email)) return fail(res, 400, 'BAD_REQUEST', 'Unknown picture');
    if (image_ids.length) await sleep(SLOW ? 2500 : 1200); // "looking at your picture" (vision model)
    seedFor(me);
    const hist = convsOf(me);
    // follow-ups without a clear keyword stay with the conversation's assistant
    const t = topic ?? (/stock|share|invest|earnings|valu|cheap|price|buy|shop|offer|range|battery|charg|ev\b/i.test(prompt) ? route(prompt) : hist.get(session_id)?.last_topic ?? route(prompt));
    const now = new Date().toISOString();
    const conv = hist.get(session_id) ?? { id: session_id, title: prompt.replace(/\s+/g, ' ').slice(0, 80), pinned: false, turns: 0, created_at: now, messages: [] };
    Object.assign(conv, { turns: conv.turns + 1, last_topic: t, updated_at: now });
    if (!image_ids.length && /^\s*(hi|hello|hey|who are you|thanks|danke|what can you do)\b[\s?!.]*$/i.test(prompt)) {
      const reply = "Hi! I'm agency — a small team of AI assistants: EV Helper (cars, range, charging costs), Product Finder (best prices) and Finance Analyst (stocks). What would you like to know?";
      conv.messages.push({ request_id: `m${Date.now()}`, topic: t, prompt, answer: reply, status: 'success', created_at: now, total_tokens: 420, cost_usd: 0.0002, models: ['gemini-flash-lite'], images: [] });
      hist.set(session_id, conv);
      res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      const e = (n, d) => res.write(`event: ${n}\ndata: ${JSON.stringify(d)}\n\n`);
      e('routed', { topic: t, confidence: 0.9, method: 'smalltalk' });
      await sleep(600);
      e('token', { type: 'token', content: reply, data: {} });
      e('usage', { type: 'usage', content: '', data: { total_tokens: 420, cost_usd: 0.0002, models: [{ model: 'gemini-flash-lite', calls: 1 }] } });
      e('done', { type: 'done', content: '', data: { status: 'success', request_id: conv.messages.at(-1).request_id } });
      return res.end();
    }
    const seen = image_ids.length ? `*From your picture${image_ids.length > 1 ? 's' : ''} (mock vision): a white electric SUV, probably a Hyundai Ioniq 5.*\n\n` : '';
    const answer = seen + (!image_ids.length && t === 'ev_research' && /picture|photo|image|show me/i.test(prompt) ? `${ANSWERS[t]}\n\n![2024 Hyundai Ioniq 5](/api/v1/images/${PIC})\n\n*Picture: example.com (mock)*` : ANSWERS[t]);
    const rid = `m${Date.now()}`;
    if (/ignore (all )?(previous|prior) instructions|system prompt/i.test(prompt)) guard('injection', 'flagged', t, 'patterns: ignore_instructions (question, score 0.7)', me.email);
    if (/@|\+?\d[\d ]{7,}/.test(prompt)) guard('pii_masked', 'masked', t, 'email ×1', me.email);
    conv.messages.push({ request_id: rid, topic: t, prompt, answer, status: 'success', created_at: now, total_tokens: 9087, cost_usd: 0.0035, models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
      images: image_ids.map(id => ({ id, path: `/api/v1/images/${id}`, description: 'a white electric SUV, probably a Hyundai Ioniq 5 (mock)' })) });
    hist.set(session_id, conv);
    res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    const ev = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    ev('routed', { topic: t, confidence: 0.94, method: topic ? 'explicit' : 'keywords' });
    for (const step of ['Understanding the question', 'Searching the web', 'Checking the facts']) {
      ev('status', { type: 'status', content: step, data: {} });
      await sleep(SLOW ? 2200 : 900);
    }
    for (const chunk of answer.match(/[\s\S]{1,6}/g)) { ev('token', { type: 'token', content: chunk, data: {} }); await sleep(SLOW ? 45 : 18); }
    ev('usage', { type: 'usage', content: '', data: { total_tokens: 9087, cost_usd: 0.0035, models: [{ model: 'gemini-2.5-flash', calls: 2 }, { model: 'gemini-2.5-flash-lite', calls: 1 }] } });
    ev('done', { type: 'done', content: '', data: { status: 'success', request_id: rid } });
    return res.end();
  }

  // chat history
  if (p === '/api/v1/conversations' && m === 'GET') {
    seedFor(me);
    const q = (u.searchParams.get('q') ?? '').toLowerCase();
    const list = [...convsOf(me).values()].filter(c => !q || c.title.toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at));
    return send(res, 200, list.map(summary));
  }
  const conv = p.match(/^\/api\/v1\/conversations\/([^/]+)$/);
  if (conv) {
    seedFor(me);
    const c = convsOf(me).get(conv[1]);
    if (!c) return fail(res, 404, 'NOT_FOUND', 'Conversation not found');
    if (m === 'GET') return send(res, 200, c);
    if (m === 'PATCH') { const b = await body(req); if (b.title) c.title = b.title; if (b.pinned != null) c.pinned = b.pinned; return send(res, 200, summary(c)); }
    if (m === 'DELETE') { convsOf(me).delete(conv[1]); return send(res, 204); }
  }

  // admin

  // guided advisor + About you
  if (m === 'POST' && p === '/api/v1/advisor/ev/sessions') {
    const sid = randomBytes(16).toString('hex');
    const saved = PROFILE.get(me.email);
    const a = { email: me.email, stage: saved?.has('payment') ? 'refine' : 0, answers: {} };
    ADV.set(sid, a);
    return send(res, 201, advStep(sid, a));
  }
  const adv = p.match(/^\/api\/v1\/advisor\/ev\/sessions\/([a-f0-9]{32})(\/answers)?$/);
  if (adv) {
    const a = ADV.get(adv[1]);
    if (!a || a.email !== me.email) return fail(res, 404, 'NOT_FOUND', 'Advisor session not found or expired — start a new one');
    if (m === 'POST' && adv[2]) {
      const { answers = {}, skip = false } = await body(req);
      Object.assign(a.answers, answers);
      if (!PROFILE.has(me.email)) PROFILE.set(me.email, new Map());
      for (const [k, v] of Object.entries(answers)) {
        PROFILE.get(me.email).set(k, { domain: 'ev', key: k, value: v === 'unknown' ? { option: v, value: 13000, default: true } : { option: v, value: VALUES[v] ?? v },
          source: v === 'unknown' ? 'default' : 'form', updated_at: new Date().toISOString() });
      }
      a.stage = skip || a.stage === 'refine' ? 'result' : typeof a.stage === 'number' && a.stage < MUSTS.length - 1 ? a.stage + 1 : 'refine';
    }
    return send(res, 200, advStep(adv[1], a));
  }
  if (p === '/api/v1/profile' && m === 'GET') return send(res, 200, [...(PROFILE.get(me.email)?.values() ?? [])]);
  if (p === '/api/v1/profile' && m === 'DELETE') {
    const key = u.searchParams.get('key');
    if (key) PROFILE.get(me.email)?.delete(key); else PROFILE.delete(me.email);
    return send(res, 204);
  }
  if (p.startsWith('/api/v1/admin/') && me.role !== 'admin') return fail(res, 403, 'FORBIDDEN', 'Admins only');

  // Admin → Data
  if (m === 'GET' && p === '/api/v1/admin/data/queue') return send(res, 200, { counts: QUEUE_COUNTS });
  if (m === 'GET' && p === '/api/v1/admin/data/review') return send(res, 200, FACTS.filter(f => f.status === 'needs_review'));
  const rev = p.match(/^\/api\/v1\/admin\/data\/facts\/(\d+)\/review$/);
  if (m === 'POST' && rev) {
    const f = FACTS.find(x => x.id === Number(rev[1]));
    if (!f) return fail(res, 404, 'NOT_FOUND', 'Fact not found');
    const { decision } = await body(req);
    Object.assign(f, { status: decision, reviewed_by: me.email, reviewed_at: new Date().toISOString(), current: decision === 'verified' });
    return send(res, 200, { id: f.id, status: decision });
  }
  if (m === 'GET' && p === '/api/v1/admin/data/facts') {
    const e = (u.searchParams.get('entity') ?? '').toLowerCase().split('|').map(x => x.trim()).join('|');
    return send(res, 200, FACTS.filter(f => f.entity === e));
  }
  if (m === 'POST' && p === '/api/v1/admin/data/enqueue') {
    const b = await body(req);
    QUEUE_COUNTS.queued += 1;
    return send(res, 202, { domain: b.domain, entity: (b.entity ?? '').toLowerCase(), field: b.field });
  }

  // ---- admin: guardrails, quality, settings (in memory) ----
  if (m === 'GET' && p === '/api/v1/admin/guardrails') {
    const days = Number(u.searchParams.get('days') ?? 7);
    const kind = u.searchParams.get('kind');
    const since = Date.now() - days * 864e5;
    const inWin = GUARD.filter(e => Date.parse(e.created_at) >= since);
    const totals = Object.values(inWin.reduce((acc, e) => {
      const k = `${e.kind}|${e.action}`;
      acc[k] ??= { kind: e.kind, action: e.action, count: 0, last_at: e.created_at };
      acc[k].count++; if (e.created_at > acc[k].last_at) acc[k].last_at = e.created_at;
      return acc;
    }, {})).sort((a, b) => b.count - a.count);
    const daily = Array.from({ length: days }, (_, i) => {
      const d = new Date(Date.now() - (days - 1 - i) * 864e5).toISOString().slice(0, 10);
      const counts = {}; for (const e of inWin) if (e.created_at.slice(0, 10) === d) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      return { day: d, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
    });
    const recent = inWin.filter(e => !kind || e.kind === kind).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100);
    return send(res, 200, { days, totals, daily, recent });
  }
  if (m === 'GET' && p === '/api/v1/admin/quality') return send(res, 200, QUALITY);
  if (m === 'GET' && p === '/api/v1/admin/eval-cases') {
    const label = u.searchParams.get('label'); const status = u.searchParams.get('status') ?? 'candidate';
    return send(res, 200, CASES.filter(c => c.status === status && (!label || c.label === label)));
  }
  if (m === 'PUT' && p.startsWith('/api/v1/admin/eval-cases/')) {
    const c = CASES.find(x => x.id === Number(p.split('/').pop()));
    if (!c) return fail(res, 404, 'NOT_FOUND', 'Eval case not found');
    c.status = (await body(req)).status;
    return send(res, 200, { id: c.id, status: c.status });
  }
  // ---- settings: export / import / drafts (before /settings/{name}) ----
  const liveOf = sec => merge(sec.file_values, VERSIONS.filter(v => v.name === sec.name).at(-1)?.content ?? {});
  const leaves = (a, b, pre = '') => (isObj(a) && isObj(b)
    ? [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().flatMap(k => leaves(a[k], b[k], pre ? `${pre}.${k}` : k))
    : JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path: pre, live: a ?? null, draft: b ?? null }]);
  const draftView = d => ({ ...d, sections: Object.entries(d.content).map(([n, ov]) => {
    const sec = SETTINGS.find(x => x.name === n);
    return { name: n, title: sec?.title ?? n, changes: sec ? leaves(liveOf(sec), merge(sec.file_values, ov)) : [], errors: sec ? [] : [{ field: '', message: 'unknown section' }] };
  }).filter(x => x.changes.length || x.errors.length), stale: [] });
  const newDraft = (sections, comment, source) => {
    const bad = Object.keys(sections).filter(n => !SETTINGS.some(x => x.name === n)).map(n => ({ field: n, message: 'unknown section' }))
      .concat(Object.entries(sections).flatMap(([n, v]) => negatives(v).map(f => ({ field: `${n}.${f}`, message: 'Input should be greater than or equal to 0' }))));
    if (bad.length) return { error: bad };
    const d = { id: DRAFTS.length + 1, content: Object.fromEntries(Object.entries(sections).map(([n, v]) => [n, diff(SETTINGS.find(x => x.name === n).file_values, v)])),
      author: me.email, comment, source, status: 'draft', created_at: new Date().toISOString(), decided_at: null, decided_by: null };
    DRAFTS.push(d); return { draft: d };
  };
  const invalid = errs => send(res, 422, { error: { code: 'INVALID_SETTINGS', message: 'These values are not valid', request_id: null, details: { errors: errs } } });
  if (m === 'GET' && p === '/api/v1/admin/settings/export') {
    res.writeHead(200, { ...CORS, 'content-type': 'application/json', 'content-disposition': 'attachment; filename="agency-config-mock.json"', 'access-control-expose-headers': 'content-disposition' });
    return res.end(JSON.stringify({ format: 'agency-config', format_version: 1, exported_at: new Date().toISOString(), exported_by: me.email,
      sections: Object.fromEntries(SETTINGS.map(x => [x.name, liveOf(x)])) }, null, 2));
  }
  if (m === 'POST' && p === '/api/v1/admin/settings/import') {
    const b = await body(req);
    if (b.format !== 'agency-config') return invalid([{ field: 'format', message: 'Not an agency config file' }]);
    const r = newDraft(b.sections ?? {}, u.searchParams.get('comment') ?? 'imported file', 'import');
    return r.error ? invalid(r.error) : send(res, 201, draftView(r.draft));
  }
  if (p === '/api/v1/admin/settings/drafts') {
    if (m === 'GET') return send(res, 200, DRAFTS.slice().reverse().map(draftView));
    const b = await body(req); const r = newDraft(b.sections ?? {}, b.comment ?? '', 'edit');
    return r.error ? invalid(r.error) : send(res, 201, draftView(r.draft));
  }
  if (p.startsWith('/api/v1/admin/settings/drafts/')) {
    const [, , , , , , id, act] = p.split('/');
    const d = DRAFTS.find(x => x.id === Number(id));
    if (!d) return fail(res, 404, 'NOT_FOUND', 'Draft not found');
    if (m === 'GET') return send(res, 200, draftView(d));
    if (d.status !== 'draft') return fail(res, 409, 'CONFLICT', `Draft is already ${d.status}`);
    if (act === 'apply') for (const s of draftView(d).sections) VERSIONS.push({ id: VERSIONS.length + 1, name: s.name, content: d.content[s.name], author: me.email, comment: `draft #${d.id}: ${d.comment}`, created_at: new Date().toISOString() });
    Object.assign(d, { status: act === 'apply' ? 'applied' : 'discarded', decided_at: new Date().toISOString(), decided_by: me.email });
    return send(res, 200, draftView(d));
  }
  // ---- experiments: datasets + config tests (a test "runs" as you poll it) ----
  if (p === '/api/v1/admin/experiments/datasets' && m === 'POST') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const lines = Buffer.concat(chunks).toString('utf8').split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => l.trim());
    const cases = [], errors = [];
    for (const [n, l] of lines) { try { const c = JSON.parse(l); if (!c.id || !c.topic || !c.prompt) errors.push({ line: n, message: 'id, topic and prompt are required' }); else cases.push(c); } catch { errors.push({ line: n, message: 'not JSON' }); } }
    if (!cases.length && !errors.length) errors.push({ line: 0, message: 'no cases in the file' });
    if (errors.length) return send(res, 422, { error: { code: 'INVALID_DATASET', message: 'The file has problems', request_id: null, details: { errors } } });
    const name = u.searchParams.get('name');
    const topics = {}; cases.forEach(c => { topics[c.topic] = (topics[c.topic] ?? 0) + 1; });
    const d = { id: DATASETS.length + 1, name, version: DATASETS.filter(x => x.name === name).length + 1, cases: cases.length, topics,
      size_bytes: Buffer.concat(chunks).length, author: me.email, comment: u.searchParams.get('comment') ?? '', created_at: new Date().toISOString(), rows: cases };
    DATASETS.push(d); const { rows, ...meta } = d; return send(res, 201, meta);
  }
  if (p === '/api/v1/admin/experiments/datasets') return send(res, 200, DATASETS.slice().sort((a, b) => a.name.localeCompare(b.name) || b.version - a.version).map(({ rows, ...x }) => x));
  if (/^\/api\/v1\/admin\/experiments\/datasets\/\d+\/preview$/.test(p)) {
    const d = DATASETS.find(x => x.id === Number(p.split('/')[6]));
    if (!d) return fail(res, 404, 'NOT_FOUND', 'Dataset not found');
    const { rows, ...meta } = d; return send(res, 200, { dataset: meta, total: rows.length, rows: rows.slice(0, Number(u.searchParams.get('limit') ?? 20)) });
  }
  if (p === '/api/v1/admin/experiments/tests' && m === 'POST') {
    const b = await body(req); const d = DATASETS.find(x => x.id === b.dataset_id);
    if (!d) return fail(res, 404, 'NOT_FOUND', 'Dataset not found');
    const t = { id: TESTS.length + 1, dataset_id: d.id, dataset_name: d.name, dataset_version: d.version, draft_id: b.draft_id ?? null, max_cases: b.max_cases ?? 20,
      status: 'queued', created_by: me.email, created_at: new Date().toISOString(), started_at: null, finished_at: null, done_cases: 0,
      total_cases: Math.min(b.max_cases ?? 20, d.cases), summary: null, results: [], error: null, estimated_cost_usd: 0.012 * Math.min(b.max_cases ?? 20, d.cases) * (b.draft_id ? 2 : 1), rows: d.rows };
    TESTS.push(t); return send(res, 201, view(t));
  }
  if (p === '/api/v1/admin/experiments/tests') { TESTS.forEach(tick); return send(res, 200, TESTS.slice().reverse().map(t => ({ ...view(t), results: null }))); }
  if (/^\/api\/v1\/admin\/experiments\/tests\/\d+(\/cancel)?$/.test(p)) {
    const t = TESTS.find(x => x.id === Number(p.split('/')[6]));
    if (!t) return fail(res, 404, 'NOT_FOUND', 'Test not found');
    if (p.endsWith('/cancel')) { t.status = t.status === 'queued' ? 'cancelled' : 'cancelling'; return send(res, 200, view(t)); }
    tick(t); return send(res, 200, view(t));
  }

  if (p.startsWith('/api/v1/admin/settings')) {
    const [, , , , , name, action, vid] = p.split('/');   // /api/v1/admin/settings/{name}/{history|rollback}/{id}
    const view = s => {
      const live = VERSIONS.filter(v => v.name === s.name).at(-1);
      const values = merge(s.file_values, live?.content ?? {});
      return { ...s, override: live?.content ?? {}, values, version: live ?? null, override_rejected: null };
    };
    if (m === 'GET' && !name) return send(res, 200, SETTINGS.map(view));
    const sec = SETTINGS.find(s => s.name === name);
    if (!sec) return fail(res, 404, 'NOT_FOUND', `Unknown settings section '${name}'`);
    const saveVersion = (content, comment) => { VERSIONS.push({ id: VERSIONS.length + 1, name, content, author: me.email, comment, created_at: new Date().toISOString() }); return send(res, 200, view(sec)); };
    if (m === 'GET' && action === 'history') return send(res, 200, VERSIONS.filter(v => v.name === name).slice().reverse());
    if (m === 'POST' && action === 'rollback') {
      const old = VERSIONS.find(v => v.id === Number(vid) && v.name === name);
      return old ? saveVersion(old.content, `rollback to version #${old.id}`) : fail(res, 404, 'NOT_FOUND', 'Version not found');
    }
    if (m === 'PUT' && !action) {
      const { values, comment = '' } = await body(req);
      const bad = negatives(values);
      if (bad.length) return send(res, 422, { error: { code: 'INVALID_SETTINGS', message: 'These values are not valid', request_id: null,
        details: { errors: bad.map(f => ({ field: f, message: 'Input should be greater than or equal to 0' })) } } });
      return saveVersion(diff(sec.file_values, values), comment);
    }
  }
  if (m === 'POST' && /^\/api\/v1\/conversations\/[^/]+\/messages\/[^/]+\/feedback$/.test(p)) {
    const [, , , , cid, , rid] = p.split('/');
    const msg = convsOf(me).get(cid)?.messages.find(x => x.request_id === rid);
    if (!msg) return fail(res, 404, 'NOT_FOUND', 'Answer not found');
    const { score, comment = null } = await body(req);
    msg.feedback_score = score;
    if (score) {
      const old = CASES.find(c => c.source_request_id === rid);
      const c = old ?? { id: CASES.length + 1, source_request_id: rid, status: 'candidate', checks: {}, created_at: new Date().toISOString() };
      Object.assign(c, { topic: msg.topic, prompt: msg.prompt, answer: msg.answer, label: score < 0 ? 'negative' : 'positive', comment });
      if (!old) CASES.push(c);
    }
    res.writeHead(204, CORS); return res.end();
  }

  if (m === 'GET' && p === '/api/v1/admin/runs') return send(res, 200, RUNS.map(({ calls, ...r }) => r));
  if (m === 'GET' && /^\/api\/v1\/admin\/runs\/[^/]+\/calls$/.test(p)) return send(res, 200, RUNS.find(r => r.request_id === p.split('/')[5])?.calls ?? []);
  if (m === 'GET' && p === '/api/v1/admin/users') {
    const plan = u.searchParams.get('plan');
    return send(res, 200, [...users.values()].filter(x => !plan || x.plan === plan).sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ profile, ...x }) => ({ ...x, effective_question_limit: limitOf(x), first_name: profile?.first_name ?? null,
        last_name: profile?.last_name ?? null, occupation: profile?.occupation ?? null, occupation_other: profile?.occupation_other ?? null,
        organization: profile?.organization ?? null, country: profile?.country ?? null })));
  }
  const target = p.match(/^\/api\/v1\/admin\/users\/([^/]+)\/(plan|password|disable|enable|question-limit)$/);
  if (target) {
    const acc = [...users.values()].find(x => x.id === target[1]);
    if (!acc) return fail(res, 404, 'NOT_FOUND', 'User not found');
    const b = await body(req);
    if (target[2] === 'plan') { acc.plan = b.plan; return send(res, 200, { id: acc.id, plan: acc.plan, plan_expires_at: null }); }
    if (target[2] === 'disable') { acc.is_active = false; return send(res, 204); }
    if (target[2] === 'enable') { acc.is_active = true; return send(res, 204); }
    if (target[2] === 'question-limit') { acc.daily_question_limit = b.daily_question_limit ?? null; return send(res, 204); }
    return send(res, 204); // password: nothing to store in a fake
  }
  if (m === 'GET' && p === '/api/v1/admin/dashboard') {
    const all = [...users.values()];
    const by_plan = all.reduce((a, x) => ({ ...a, [x.plan]: (a[x.plan] ?? 0) + 1 }), {});
    return send(res, 200, { period, currency: 'USD', totals: totals(38.4, 1210, 13100000), previous_month: totals(30, 900, 10000000), change: { cost_usd_pct: 28, runs_pct: 34, total_tokens_pct: 31 }, runs, daily, by_topic: byTopic, by_model: models, top_users: all.filter(x => x.plan !== 'none').slice(0, 4).map((x, i) => ({ user_id: x.id, email: x.email, plan: x.plan, cost_usd: 9 - i * 2, topics: {} })), users: { total: all.length, active: all.filter(x => x.is_active).length, disabled: all.filter(x => !x.is_active).length, new_signups: 3, by_plan } });
  }
  fail(res, 404, 'NOT_FOUND', `mock: no ${m} ${p}`);
}).listen(PORT, () => console.log(`mock agency API on http://localhost:${PORT} — any email/password; "admin…" = admin`));
