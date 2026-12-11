// Token Launch Radar model (radar-2): one sealed snapshot in, one ranked board out.
//
// Improvements over the house starter:
//  1. The value multiple is CALIBRATED FROM THE SNAPSHOT: per category, the median market-cap/TVL
//     of live-token protocols, shrunk toward the global median by sample size. Curators/allocators
//     (TVL = other people's managed assets) are capped far below owned-TVL protocols.
//  2. Momentum is a saturating tanh curve; a +200% week cannot manufacture a ranking.
//  3. Maturity rises with time tracked without a token, then decays after ~3 years.
//  4. Reach (chains) and data confidence are explicit and shown in the dashboard.
//  5. Every rankable pre-token protocol is scored (289 rows here), not a top-200 slice.
//  6. Each row carries a launch-probability proxy and expected airdrop pool (5% of implied FDV
//     weighted by probability), answering "what is farming this worth?".
//
//   implied = TVL x category_multiple x momentum x maturity x reach
//   momentum = 1 + 0.35*tanh(clamp(change_7d,-80,200)/30)   (missing: 0.97)
//   maturity = 0.55 + 0.45*(1-exp(-age_days/540)), decayed after 3y (unknown age: 0.80)
//   reach    = 1 + 0.04*log2(chains), capped 1.16
// No protocol name is special-cased; constants shown in the UI are computed at run time.

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: SnapshotProtocol[]; watchlist: string[]; }
export interface ModelConstants {
  base_multiple: number; growth_weight: number; growth_floor: number; growth_cap: number;
  maturity_floor: number; maturity_range: number; maturity_days: number; unknown_age_days: number;
}
export const MODEL: ModelConstants = {
  base_multiple: 0.24, growth_weight: 0.35, growth_floor: -80, growth_cap: 200,
  maturity_floor: 0.55, maturity_range: 0.45, maturity_days: 540, unknown_age_days: 365,
};
export const MODEL_VERSION = 'radar-2';
export const EARLY_ROWS = 400;
export const LIVE_ROWS = 24;
export interface FarmStep { text: string; cost: string; time: string; }
export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null; listed_at: string | null;
  gecko_id: string | null; symbol: string | null; token_status: 'pre-token';
  age_days: number | null; implied_value_usd: number;
  model: { base_multiple: number; growth_pct: number; growth_multiplier: number; maturity_multiplier: number; age_days: number | null };
  farm_steps: string[];
}
export interface RadarRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null; listed_at: string | null;
  age_days: number | null; implied_value_usd: number; growth_multiplier: number; maturity_multiplier: number;
  multiple: number; reach_multiplier: number; probability: number; confidence: number;
  signal: string; watchlist: boolean; pool_usd: number; farm_steps: string[];
}
export interface LiveRow { slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number; mcap_usd: number | null; change_7d: number | null; }
export interface RadarData {
  as_of: string; source: string; floor_usd: number; model: ModelConstants; model_version: string;
  watchlist_size: number; board_size: number; early_size: number; live_size: number;
  global_multiple: number; category_multiples: { category: string; multiple: number; live_count: number }[];
  rows: RadarRow[]; live: LiveRow[];
}
export class SnapshotError extends Error { constructor(message: string) { super(message); this.name = 'SnapshotError'; } }
const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`); const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
export function isPreToken(p: SnapshotProtocol): boolean { return p.mcap_usd === null && p.gecko_id === null && p.symbol === null; }
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'Stablecoin Wrapper']);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
// Mirrors the snapshot's own watchlist definition at any TVL: a wrapped, staked, bridged or
// exchange product of a token that already trades is not a protocol waiting on its own launch.
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !EXCLUDED_CATEGORIES.has(p.category ?? '') && !VERSIONED.test(p.name)
    && !EXCHANGE_PREFIX.test(p.name) && !WRAPPED_WORD.test(p.name);
}

// TVL that is mostly other people's managed/wrapped assets cannot be claimed by a token at par.
const CATEGORY_CAP: Record<string, number> = {
  'Risk Curators': 0.09, 'Onchain Capital Allocator': 0.10, 'Liquid Staking': 0.06,
  'Liquid Restaking': 0.06, 'Restaking': 0.08, 'Staking Pool': 0.08, 'Canonical Bridge': 0.35,
  'Bridge': 0.35, 'Cross Chain Bridge': 0.40, 'CDP': 0.20, 'Stablecoin Wrapper': 0.08,
  'Payments': 0.15, 'Chain': 0.30, 'Yield Aggregator': 0.16, 'Liquidity Manager': 0.16,
};
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
export interface Calibration { global: number; byCategory: Map<string, { multiple: number; live_count: number }>; }
export function calibrate(snapshot: Snapshot): Calibration {
  const ratios: number[] = []; const perCat = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0 || p.category === 'CEX' || p.category === null) continue;
    const r = clamp(p.mcap_usd / p.tvl_usd, 0.01, 1.5);
    ratios.push(r);
    const arr = perCat.get(p.category) ?? []; arr.push(r); perCat.set(p.category, arr);
  }
  const global = ratios.length ? median(ratios) : MODEL.base_multiple;
  const byCategory = new Map<string, { multiple: number; live_count: number }>();
  for (const [cat, arr] of perCat) {
    const shrunk = (arr.length * median(arr) + 12 * global) / (arr.length + 12);
    byCategory.set(cat, { multiple: clamp(shrunk, 0.04, CATEGORY_CAP[cat] ?? 0.85), live_count: arr.length });
  }
  return { global, byCategory };
}
export function multipleFor(p: SnapshotProtocol, cal: Calibration): number {
  const hit = p.category ? cal.byCategory.get(p.category) : undefined;
  return clamp(hit ? hit.multiple : cal.global, 0.04, (p.category && CATEGORY_CAP[p.category]) || 0.85);
}
export interface Scored { implied: number; growthPct: number; growthMult: number; maturityMult: number; reachMult: number; multiple: number; age: number | null; probability: number; confidence: number; }
export function scoreProtocol(p: SnapshotProtocol, asOf: string, cal: Calibration): Scored {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = p.change_7d === null ? 0 : clamp(p.change_7d, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = p.change_7d === null ? 0.97 : 1 + MODEL.growth_weight * Math.tanh(growthPct / 30);
  let maturityMult = age === null ? 0.80 : MODEL.maturity_floor + MODEL.maturity_range * (1 - Math.exp(-age / MODEL.maturity_days));
  if (age !== null && age > 1095) maturityMult *= Math.max(0.85, 1 - (age - 1095) / 3650);
  const reachMult = Math.min(1.16, 1 + 0.04 * Math.log2(Math.max(1, p.chains.length)));
  const multiple = multipleFor(p, cal);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * reachMult));
  const z = -1.15 + 0.55 * Math.log10(Math.max(1e6, p.tvl_usd) / 1e7)
    + 0.9 * (age === null ? 0.35 : 1 - Math.exp(-age / 700))
    + 0.45 * Math.tanh(growthPct / 30) + 0.10 * Math.log2(Math.max(1, p.chains.length));
  const probability = clamp(1 / (1 + Math.exp(-z)), 0.03, 0.92);
  const confidence = clamp(0.45 + (p.change_7d !== null ? 0.2 : 0) + (age !== null ? 0.2 : 0) + (p.category ? 0.15 : 0), 0, 1);
  return { implied, growthPct, growthMult, maturityMult, reachMult, multiple, age, probability, confidence };
}
function signalFor(implied: number, probability: number, watchlist: boolean): string {
  if (watchlist && implied >= 5e7 && probability >= 0.45) return 'Prime';
  if (implied >= 2e7 && probability >= 0.4) return 'Strong';
  if (implied >= 5e6) return 'Watch';
  if (probability >= 0.45) return 'Early';
  return 'Speculative';
}

function chainOf(p: SnapshotProtocol): string { return p.chains.length > 0 ? p.chains[0]! : 'its main chain'; }
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5e9) return 500; if (p.tvl_usd >= 1e9) return 300;
  if (p.tvl_usd >= 2.5e8) return 200; if (p.tvl_usd >= 5e7) return 120; return 60;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 45; if (age < 180) return 75; if (age < 365) return 60; if (age < 730) return 45; return 35;
}
function gasNote(chain: string): string {
  const cheap = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Solana', 'Monad', 'Ink', 'Plasma', 'Flare', 'Sui', 'Stellar'];
  return cheap.includes(chain) ? 'under $1 of gas on this chain' : 'about $3-8 of gas; batch actions in one session';
}
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase(); const name = p.name;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} curated vault on ${chain}; pick the vault with the longest track record, note its curator fee, and keep the vault shares untouched.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('cdp manager')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow about 25% back and repay it a week later so both sides of the market see your wallet.`;
  if (c.includes('dex') || c.includes('liquidity')) return `Add $${capital} to ${name}'s deepest stable or blue-chip pool on ${chain} (not a memecoin pair), stake the LP token if the app offers it, and leave it earning.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC through ${name} to ${chain}, use the funds once in the destination app, then bridge a small amount back so both directions are recorded.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the native asset through ${name} on ${chain}, keep the liquid receipt in the same wallet, and delegate or vote if the app asks.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC margin on ${name}, open one small delta-neutral hedge (long spot, short perp) and close it after a week; volume, not leverage, is the signal.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and take two small, opposite-sided market positions over separate weeks so the account looks like a real user.`;
  if (c.includes('stable') || c.includes('wrapper')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it; if there is a savings module, park half there.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain}, complete any in-app verification it requires, and hold through at least one yield distribution.`;
  if (c.includes('insurance')) return `Buy about $${capital} of cover through ${name} on ${chain} for a position you actually hold, and keep the policy until it expires.`;
  if (c.includes('yield') || c.includes('farm') || c.includes('leveraged')) return `Deposit $${capital} into ${name}'s main strategy vault on ${chain}, check the strategy's underlying assets first, and auto-compound rather than harvesting weekly.`;
  if (c.includes('chain')) return `Bridge $${capital} onto ${name}'s chain, make a swap and one lending deposit there, and keep a small native-gas balance so the wallet stays active.`;
  if (c.includes('payments') || c.includes('card')) return `Load $${capital} through ${name}, make two small real payments in different weeks, and keep the account verified and in good standing.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its official app and keep the position open; verify the contract address from the protocol's own site first.`;
}
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p); const capital = capitalFor(p); const hold = holdDaysFor(age);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const steps: FarmStep[] = [
    { text: `Create a fresh farming wallet, back up its seed offline, and fund it only with the $${capital} position plus gas. One wallet per protocol keeps eligibility clean and limits blast radius.`, cost: gasNote(chain), time: '10 minutes' },
    { text: actionFor(p, capital, chain), cost: `$${capital} capital at risk, ${gasNote(chain)}`, time: '15 minutes to set up' },
    { text: `Check ${p.name}'s official points, quests or rewards page weekly and complete only free, on-chain actions it lists; never pay a third party for points or a claim.`, cost: 'about $1-2 of gas a week', time: '10 minutes a week' },
  ];
  if (secondChain) steps.push({ text: `Repeat a smaller $${Math.round(capital / 2)} position on ${secondChain} as well: multi-chain activity is harder to dismiss as one-off and hedges a single-chain snapshot.`, cost: `$${Math.round(capital / 2)} extra capital, ${gasNote(secondChain)}`, time: '15 minutes' });
  steps.push(
    { text: `Hold for at least ${hold} days and vary amounts and timing slightly each week; identical round-number deposits on a fixed schedule read as sybil farming and get filtered.`, cost: `the $${capital} stays deployed; budget the opportunity cost`, time: `${hold} days` },
    { text: `Set a weekly calendar check: TVL trend, any token or points announcement, and contract-risk news. Exit early if TVL falls more than 40% in a week or the team goes silent.`, cost: 'nothing but attention', time: '5 minutes a week' },
    { text: `If a token is announced, claim only from the link on ${p.name}'s official site or verified social account, verify the contract, and never sign a permit or approval to claim.`, cost: 'gas only; a claim that asks for payment is a scam', time: '10 minutes' },
    { text: `Log wallet, dates, amounts and transaction hashes in a farm log so you can prove activity, repeat what worked, or unwind cleanly.`, cost: 'nothing but the log', time: '5 minutes' },
  );
  return steps.slice(0, 8);
}
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

export interface Built { board: BoardRow[]; radar: RadarData; }
export function buildBoard(snapshot: Snapshot): BoardRow[] { return buildRadar(snapshot).board; }
export function buildRadar(snapshot: Snapshot, _model: ModelConstants = MODEL): Built {
  const cal = calibrate(snapshot);
  const watch = new Set(snapshot.watchlist);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) { const p = index.get(slug); if (p) chosen.set(slug, p); }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, cal) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const board: BoardRow[] = scored.map(({ p, s }, i) => ({
    rank: i + 1, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at,
    gecko_id: p.gecko_id, symbol: p.symbol, token_status: 'pre-token', age_days: s.age,
    implied_value_usd: s.implied,
    model: { base_multiple: round4(s.multiple), growth_pct: s.growthPct, growth_multiplier: round4(s.growthMult), maturity_multiplier: round4(s.maturityMult), age_days: s.age },
    farm_steps: farmSteps(p, s.age).map(stepText),
  }));
  const rows: RadarRow[] = scored.map(({ p, s }, i) => ({
    rank: i + 1, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at,
    age_days: s.age, implied_value_usd: s.implied,
    growth_multiplier: round4(s.growthMult), maturity_multiplier: round4(s.maturityMult),
    multiple: round4(s.multiple), reach_multiplier: round4(s.reachMult),
    probability: round4(s.probability), confidence: round4(s.confidence),
    signal: signalFor(s.implied, s.probability, watch.has(p.slug)), watchlist: watch.has(p.slug),
    pool_usd: Math.round(s.implied * 0.05 * s.probability),
    farm_steps: board[i]!.farm_steps,
  }));
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model: MODEL, model_version: MODEL_VERSION, watchlist_size: snapshot.watchlist.length,
    board_size: board.length, early_size: board.length - snapshot.watchlist.length, live_size: live.length,
    global_multiple: round4(cal.global),
    category_multiples: [...cal.byCategory.entries()]
      .map(([category, v]) => ({ category, multiple: round4(v.multiple), live_count: v.live_count }))
      .sort((a, b) => b.live_count - a.live_count),
    rows, live,
  };
  return { board, radar };
}
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug, name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, gate wants 100-4000`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}
export function dataScript(radar: RadarData): string { return `window.RADAR=${JSON.stringify(radar)};\n`; }
