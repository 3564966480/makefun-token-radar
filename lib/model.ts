// Token Launch Radar — the model.
//
// One sealed DefiLlama snapshot in, one ranked board out. The board covers every
// watchlist slug (the house floor) plus the pre-token protocols below that floor
// that pass the same wrapped/staked screen the watchlist itself uses: the early
// rows a radar exists to find. Protocols whose token already trades are never
// ranked; they are the comparable set the valuation is anchored to.
//
// Implied value — "what would a token be worth if this record stayed as it is":
//
//   implied = tvl_usd
//           x category_multiple   (what the market pays per TVL dollar in this
//                                  category, measured from the snapshot's own
//                                  live-token protocols, shrunk toward the
//                                  global median when a category has few comps)
//           x growth_multiplier   1 + 0.35 * tanh(change_7d / 25)
//           x maturity_multiplier 0.55 + 0.45 * (1 - exp(-age_days / 540))
//           x breadth_multiplier  1 + 0.02 * min(chains - 1, 10)
//
// No protocol name is special-cased anywhere: the same function scores every
// row, and every constant is stated on the dashboard's Method tab.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'comps-anchored-2';

export const MODEL = {
  growth_weight: 0.35,
  growth_scale_pct: 25,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_tau_days: 540,
  unknown_age_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_chains: 10,
  shrink_prior_comps: 4,
  multiple_floor: 0.03,
  multiple_cap: 1.5,
  range_low: 0.55,
  range_high: 1.8,
};

export interface CategoryMultiple {
  category: string;
  comps: number;
  median_ratio: number | null;
  multiple: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  segment: 'watchlist' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  implied_range_usd: [number, number];
  model: {
    category_multiple: number;
    category_comps: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  symbol: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: typeof MODEL;
  global_median_ratio: number;
  live_comp_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  category_multiples: CategoryMultiple[];
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// ---------------------------------------------------------------- screening

/** Categories that are a wrapped/staked/bridged claim on a token that already trades, or an exchange. */
const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** A protocol records no token in the snapshot: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a pre-token protocol is a launch candidate rather than a derivative of
 * a token that already trades — the watchlist's own screen, applied to the
 * early rows too, so WBTC-style wrappers never enter the board from below.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || DERIVATIVE_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

// ---------------------------------------------------------------- valuation

/**
 * The comparable set: live-token protocols outside the derivative categories.
 * Their mcap/TVL ratios are what the market currently pays for a TVL dollar.
 */
export function liveComps(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) =>
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.tvl_usd > 0 &&
      (p.category === null || !DERIVATIVE_CATEGORIES.has(p.category)),
  );
}

/**
 * One multiple per category: the median mcap/TVL of that category's live comps,
 * shrunk toward the global median in log space with a prior worth
 * `shrink_prior_comps` observations, then clamped. A category with no comps
 * gets the global median; a category with one wild comp cannot dominate.
 */
export function categoryMultiples(snapshot: Snapshot): {
  globalMedian: number;
  compCount: number;
  byCategory: Map<string, CategoryMultiple>;
} {
  const comps = liveComps(snapshot);
  const globalMedian = median(comps.map((p) => p.mcap_usd! / p.tvl_usd));
  const ratios = new Map<string, number[]>();
  for (const p of comps) {
    const key = p.category ?? 'Uncategorised';
    const list = ratios.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    ratios.set(key, list);
  }
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, list] of ratios) {
    const med = median(list);
    const w = list.length;
    const shrunk = Math.exp(
      (w * Math.log(med) + MODEL.shrink_prior_comps * Math.log(globalMedian)) /
        (w + MODEL.shrink_prior_comps),
    );
    byCategory.set(category, {
      category,
      comps: w,
      median_ratio: round4(med),
      multiple: round4(clamp(shrunk, MODEL.multiple_floor, MODEL.multiple_cap)),
    });
  }
  return { globalMedian: round4(globalMedian), compCount: comps.length, byCategory };
}

export interface Valuation {
  implied: number;
  multiple: number;
  comps: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
}

export function valueProtocol(
  p: SnapshotProtocol,
  asOf: string,
  multiples: Map<string, CategoryMultiple>,
  globalMedian: number,
): Valuation {
  const age = ageDays(asOf, p.listed_at);
  const entry = multiples.get(p.category ?? 'Uncategorised');
  const multiple = entry?.multiple ?? clamp(globalMedian, MODEL.multiple_floor, MODEL.multiple_cap);
  const change = p.change_7d === null || !Number.isFinite(p.change_7d) ? 0 : p.change_7d;
  const growthMult = 1 + MODEL.growth_weight * Math.tanh(change / MODEL.growth_scale_pct);
  const ageForModel = age ?? MODEL.unknown_age_days;
  const maturityMult =
    MODEL.maturity_floor + MODEL.maturity_range * (1 - Math.exp(-ageForModel / MODEL.maturity_tau_days));
  const breadthMult =
    1 + MODEL.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_chains);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * breadthMult));
  return { implied, multiple, comps: entry?.comps ?? 0, growthMult, maturityMult, breadthMult, age };
}

// ---------------------------------------------------------------- farm plans

/** Cheapest sensible chain the protocol already runs on, for gas; else its first chain. */
const CHEAP_CHAINS = ['Base', 'Arbitrum', 'Solana', 'Polygon', 'Optimism', 'Avalanche', 'Binance', 'Monad', 'Hyperliquid L1'];
function farmChain(p: SnapshotProtocol): string {
  for (const chain of CHEAP_CHAINS) if (p.chains.includes(chain)) return chain;
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 300;
  if (p.tvl_usd >= 50_000_000) return 200;
  if (p.tvl_usd >= 20_000_000) return 120;
  return 75;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 75;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 35;
}

interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${capital} of USDC into ${name}'s largest ${chain} vault and keep the vault shares in the same wallet; curator points usually weight balance x days, so do not split it across wallets`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay within a week, so the wallet shows both sides of the market`;
  if (c.includes('dex') || c.includes('yield') || c.includes('basis'))
    return `Provide $${capital} of liquidity to ${name}'s deepest ${chain} pool (stable pair if offered, to cap impermanent loss) and leave the LP position staked wherever the app asks`;
  if (c.includes('rwa'))
    return `Mint or buy $${capital} of ${name}'s yield asset on ${chain} through its own app and hold it in the farming wallet; keep any KYC or allowlist confirmation with the wallet record`;
  if (c.includes('perpetual') || c.includes('derivative'))
    return `Deposit $${capital} of USDC as margin on ${name}, open one small delta-neutral hedge, and close it after a few days so the account shows real volume, not just a deposit`;
  if (c.includes('prediction'))
    return `Fund the wallet with $${capital} and take two or three small positions on ${name} in different markets, settling each one rather than leaving them open`;
  if (c.includes('stable'))
    return `Mint $${capital} of ${name}'s stable asset on ${chain} (or deposit USDC into its savings module if it has one) and hold the balance instead of swapping straight back`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover through ${name} on ${chain} for a position you actually hold, and keep the policy active for its full term`;
  if (c.includes('restak') || c.includes('staking'))
    return `Stake $${capital} of the native asset through ${name} on ${chain} and keep the receipt token unstaked-from, so the position stays attributable to this wallet`;
  if (c.includes('payment'))
    return `Route one real payment of about $${capital} through ${name} on ${chain} and keep the receipt; payments protocols weight genuine flow over idle balances`;
  if (c.includes('governance'))
    return `Deposit $${capital} into ${name}'s ${chain} market and delegate or vote once if the app exposes it, so the wallet reads as a participant, not a passer-by`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open in the farming wallet`;
}

function weeklyAction(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('yield') || c.includes('basis'))
    return 'Once a week, add or remove a small amount of liquidity and make one swap through the pool, so activity spans several weekly snapshots';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('prediction'))
    return 'Once a week, open and settle one small position; volume in separate weeks counts for more than one large day';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return 'Once a week, top up or partially repay the position so the wallet shows activity in separate weeks, and keep health factor comfortably above liquidation';
  return 'Once a week, make one small qualifying action in the app (a top-up, a claim of accrued yield, or a vote) so activity spans several weekly snapshots';
}

/** Six concrete steps derived from the protocol's own record: category, chains, TVL, age. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = farmChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = chain === 'Ethereum' ? 'about $12 of gas' : 'under $2 of gas';
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet for ${p.name} alone, fund it on ${chain} (the cheapest chain it runs on), and keep the seed phrase offline; one protocol per wallet keeps any future claim clean`,
      cost: `${gas} to fund`,
      time: '10 minutes',
    },
    {
      text: coreAction(p, capital, chain),
      cost: `$${capital} of capital plus ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyAction(p),
      cost: chain === 'Ethereum' ? 'about $6 of gas a week' : 'under $1 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position at least ${hold} days${age !== null && age < 365 ? ' — this protocol is under a year old, so a longer qualifying window is likelier to be rewarded' : ''}; check the balance weekly and never let it sit at zero between snapshots`,
      cost: `the $${capital} stays deployed; budget a 5-15% drawdown buffer`,
      time: `${hold} days`,
    },
    {
      text: `Watch only ${p.name}'s own site and docs for a points page, snapshot notice or claim link; verify the contract address there before signing, and never pay a fee to claim`,
      cost: 'nothing to check; a paid claim is a scam',
      time: '5 minutes a week',
    },
    {
      text: `Log the wallet, dates, amounts and transaction hashes for ${p.name}; if a token launches, claim from this wallet first, then decide hold-or-sell against the implied range on this board`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
  return steps.map((s) => {
    const text = `${s.text}. Cost: ${s.cost}. Time: ${s.time}.`;
    return text.length > 600 ? `${text.slice(0, 596)}...` : text;
  });
}

// ---------------------------------------------------------------- the board

export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { globalMedian, compCount, byCategory } = categoryMultiples(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Early rows: every launch candidate below the watchlist floor, by TVL.
  // Above-floor protocols the watchlist left out stay out: the house screen
  // (parent protocols, derivatives) already judged them, and re-adding a
  // curator's sub-vault would double-count its parent.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isLaunchCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({
    p,
    v: valueProtocol(p, snapshot.as_of, byCategory, globalMedian),
  }));
  scored.sort(
    (a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1),
  );
  const board: BoardRow[] = scored.map(({ p, v }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    segment: watchlist.has(p.slug) ? 'watchlist' : 'early',
    age_days: v.age,
    implied_value_usd: v.implied,
    implied_range_usd: [
      Math.max(1, Math.round(v.implied * MODEL.range_low)),
      Math.round(v.implied * MODEL.range_high),
    ],
    model: {
      category_multiple: v.multiple,
      category_comps: v.comps,
      growth_multiplier: round4(v.growthMult),
      maturity_multiplier: round4(v.maturityMult),
      breadth_multiplier: round4(v.breadthMult),
      age_days: v.age,
    },
    farm_steps: farmSteps(p, v.age),
  }));

  const live: LiveRow[] = liveComps(snapshot)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, 30)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      symbol: p.symbol,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
      change_7d: p.change_7d,
    }));

  const multiplesTable = [...byCategory.values()].sort(
    (a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1),
  );
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: MODEL,
    global_median_ratio: globalMedian,
    live_comp_count: compCount,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => r.segment === 'early').length,
    category_multiples: multiplesTable,
    rows: board,
    live,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null. Mirrors the gate's own rows. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100-row floor`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd)
      return `row ${i + 1} outranks row ${i} on implied value`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0)
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12)
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps)
      if (s.trim().length < 20 || s.trim().length > 600)
        return `${r.slug} has a farm step of ${s.trim().length} characters`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd)
    return 'every row shares one implied value: a board that ranks nothing';
  return null;
}

// ---------------------------------------------------------------- snapshot IO

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of))
    throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0)
    throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string'))
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v))
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number')
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug,
      name: p.name,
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

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
