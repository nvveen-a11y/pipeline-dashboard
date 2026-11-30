/**
 * All Supabase queries live here. Every call runs as the signed-in user; row-level
 * security limits rows to that user, so nothing here filters on `owner`.
 */
import type { PostgrestError, Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type {
  BatchRow,
  DailyRow,
  DealRow,
  DealsDailyRow,
  EventRow,
  GoalMetric,
  GoalPeriod,
  GoalRow,
  PipelineRow,
  ProductRow,
  Stage,
} from './types';
import { STAGES } from './types';
import { DateRange, rangeInstants } from '../lib/time';

export const HUBSPOT_PORTAL_ID = '148276904';
export const PAGE_SIZE = 50;

export function hubspotUrl(recordId: string | null | undefined): string | null {
  return recordId
    ? `https://app-eu1.hubspot.com/contacts/${HUBSPOT_PORTAL_ID}/record/0-1/${encodeURIComponent(recordId)}`
    : null;
}

export function websiteUrl(site: string | null | undefined): string | null {
  if (!site) return null;
  const s = site.trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

// ---- Errors ------------------------------------------------------------------

export function errorMessage(e: unknown): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === 'object' && e && 'message' in e
        ? String((e as { message: unknown }).message)
        : String(e);
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return 'Could not reach Supabase. Check your internet connection and try again.';
  }
  if (/jwt expired|invalid jwt|not authenticated/i.test(raw)) {
    return 'Your session has expired. Sign out and sign in again.';
  }
  if (/permission denied|row-level security/i.test(raw)) {
    return `Not allowed by the database: ${raw}`;
  }
  return raw || 'Something went wrong.';
}

function check<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** Pages through a query 1000 rows at a time (the PostgREST maximum). */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: PostgrestError | null }>,
): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const res = await page(from, from + size - 1);
    if (res.error) throw new Error(res.error.message);
    const rows = (res.data ?? []) as T[];
    out.push(...rows);
    if (rows.length < size) return out;
  }
}

/** PostgREST `in` list with quoted values, safe for spaces and commas. */
function inList(values: string[]): string {
  return `(${values.map((v) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`;
}

// ---- Auth --------------------------------------------------------------------

export async function getSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onAuthChange(cb: (session: Session | null) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(
      /invalid login credentials/i.test(error.message)
        ? 'Email or password is incorrect.'
        : error.message,
    );
  }
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

// ---- Brands ------------------------------------------------------------------

/** Distinct non-empty brands of a view, fetched one at a time (cheap: a handful of brands). */
async function distinctBrands(source: string): Promise<string[]> {
  const found: string[] = [];
  for (let i = 0; i < 50; i++) {
    const base = supabase.from(source).select('brand').not('brand', 'is', null).neq('brand', '');
    const q = found.length ? base.not('brand', 'in', inList(found)) : base;
    const rows = check(await q.limit(1)) as { brand: string }[];
    if (!rows.length) break;
    found.push(rows[0].brand);
  }
  return found;
}

export async function fetchBrands(): Promise<string[]> {
  const [a, b] = await Promise.all([distinctBrands('v_pipeline'), distinctBrands('v_daily')]);
  return [...new Set([...a, ...b])].sort((x, y) => x.localeCompare(y, 'nl'));
}

// ---- Daily activity ------------------------------------------------------------

const DAILY_COLS =
  'day,brand,dials,connects,mails_sent,voicemails,no_answers,not_interested,follow_ups,leads_worked,talk_seconds';

export function fetchDaily(range: DateRange, brand: string | null): Promise<DailyRow[]> {
  return fetchAll<DailyRow>((from, to) => {
    let q = supabase.from('v_daily').select(DAILY_COLS).gte('day', range.from).lte('day', range.to);
    if (brand) q = q.eq('brand', brand);
    return q.order('day').order('brand').range(from, to);
  });
}

export function fetchDealsDaily(range: DateRange, brand: string | null): Promise<DealsDailyRow[]> {
  return fetchAll<DealsDailyRow>((from, to) => {
    let q = supabase
      .from('v_deals_daily')
      .select('day,brand,deals,commission_eur')
      .gte('day', range.from)
      .lte('day', range.to);
    if (brand) q = q.eq('brand', brand);
    return q.order('day').order('brand').range(from, to);
  });
}

// ---- Pipeline ------------------------------------------------------------------

const PIPELINE_COLS =
  'name,lead_key,batch,phone,website,locality,score10,tier,label,angle,discard,hubspot_record_id,attempts,logs,first_activity_at,last_activity_at,last_outcome,last_outcome_text,last_reason_text,next_follow_up_at,last_note,talk_seconds,brand,won_at,commission_eur,stage';

export interface CallNextItem {
  lead: PipelineRow;
  kind: 'due' | 'overdue' | 'new' | 'attempted';
}

/** Up to `limit` leads to call now: due follow-ups, then new by score, then retries. */
export async function fetchCallNext(brand: string | null, limit = 15): Promise<CallNextItem[]> {
  const nowIso = new Date().toISOString();
  const base = () => {
    const q = supabase.from('v_pipeline').select(PIPELINE_COLS);
    return brand ? q.eq('brand', brand) : q;
  };
  const [due, fresh, retry] = await Promise.all([
    base()
      .eq('stage', 'follow_up')
      .lte('next_follow_up_at', nowIso)
      .order('next_follow_up_at', { ascending: true })
      .limit(limit),
    base().eq('stage', 'new').order('score10', { ascending: false, nullsFirst: false }).limit(limit),
    base()
      .eq('stage', 'attempted')
      .lt('attempts', 6)
      .order('last_activity_at', { ascending: true, nullsFirst: true })
      .limit(limit),
  ]);
  const twoDaysAgo = Date.now() - 2 * 86400_000;
  const items: CallNextItem[] = [
    ...(check(due) as PipelineRow[]).map((lead) => ({
      lead,
      kind: (new Date(lead.next_follow_up_at!).getTime() < twoDaysAgo ? 'overdue' : 'due') as CallNextItem['kind'],
    })),
    ...(check(fresh) as PipelineRow[]).map((lead) => ({ lead, kind: 'new' as const })),
    ...(check(retry) as PipelineRow[]).map((lead) => ({ lead, kind: 'attempted' as const })),
  ];
  return items.slice(0, limit);
}

export interface StageSummary {
  counts: Record<Stage, number>;
  wonCommission: number;
}

export async function fetchStageSummary(brand: string | null): Promise<StageSummary> {
  const countFor = async (stage: Stage) => {
    let q = supabase.from('v_pipeline').select('lead_key', { count: 'exact', head: true }).eq('stage', stage);
    if (brand) q = q.eq('brand', brand);
    const res = await q;
    if (res.error) throw new Error(res.error.message);
    return res.count ?? 0;
  };
  const wonRows = fetchAll<{ commission_eur: number | null }>((from, to) => {
    let q = supabase.from('v_pipeline').select('commission_eur').eq('stage', 'won');
    if (brand) q = q.eq('brand', brand);
    return q.range(from, to);
  });
  const [counts, won] = await Promise.all([Promise.all(STAGES.map(countFor)), wonRows]);
  return {
    counts: Object.fromEntries(STAGES.map((s, i) => [s, counts[i]])) as Record<Stage, number>,
    wonCommission: won.reduce((sum, r) => sum + Number(r.commission_eur ?? 0), 0),
  };
}

export type PipelineSortKey =
  | 'name'
  | 'brand'
  | 'stage'
  | 'score10'
  | 'attempts'
  | 'last_outcome'
  | 'next_follow_up_at'
  | 'last_activity_at'
  | 'commission_eur';

export interface PipelineQuery {
  brand: string | null;
  stage: Stage | null;
  search: string;
  sort: PipelineSortKey;
  ascending: boolean;
  page: number; // 0-based
}

export async function fetchPipelinePage(p: PipelineQuery): Promise<{ rows: PipelineRow[]; total: number }> {
  let q = supabase.from('v_pipeline').select(PIPELINE_COLS, { count: 'exact' });
  if (p.brand) q = q.eq('brand', p.brand);
  if (p.stage) q = q.eq('stage', p.stage);
  const term = p.search.trim();
  if (term) q = q.ilike('name', `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  q = q.order(p.sort, { ascending: p.ascending, nullsFirst: false });
  if (p.sort !== 'name') q = q.order('name', { ascending: true });
  const from = p.page * PAGE_SIZE;
  const res = await q.range(from, from + PAGE_SIZE - 1);
  if (res.error) throw new Error(res.error.message);
  return { rows: (res.data ?? []) as unknown as PipelineRow[], total: res.count ?? 0 };
}

export async function fetchLead(leadKey: string): Promise<PipelineRow | null> {
  const rows = check(
    await supabase.from('v_pipeline').select(PIPELINE_COLS).eq('lead_key', leadKey).limit(1),
  ) as unknown as PipelineRow[];
  return rows[0] ?? null;
}

// ---- Lead detail -----------------------------------------------------------------

export type TimelineEvent = Pick<
  EventRow,
  | 'id'
  | 'kind'
  | 'occurred_at'
  | 'outcome'
  | 'outcome_text'
  | 'reason_text'
  | 'note'
  | 'follow_up_at'
  | 'tile'
  | 'duration_s'
>;

export async function fetchLeadEvents(leadKey: string): Promise<TimelineEvent[]> {
  return check(
    await supabase
      .from('events')
      .select('id,kind,occurred_at,outcome,outcome_text,reason_text,note,follow_up_at,tile,duration_s')
      .eq('lead_key', leadKey)
      .order('occurred_at', { ascending: false })
      .limit(500),
  ) as TimelineEvent[];
}

export async function fetchLeadDeals(leadKey: string): Promise<DealRow[]> {
  return check(
    await supabase
      .from('deals')
      .select('id,lead_name,lead_key,hubspot_record_id,brand,product_id,commission_eur,won_at,note')
      .eq('lead_key', leadKey)
      .order('won_at', { ascending: false }),
  ) as DealRow[];
}

export interface NewDeal {
  lead_name: string;
  lead_key: string;
  hubspot_record_id: string | null;
  brand: string | null;
  product_id: string;
  commission_eur: number;
  won_at?: string;
  note: string | null;
}

export async function createDeal(d: NewDeal): Promise<void> {
  check(await supabase.from('deals').insert({ ...d, won_at: d.won_at ?? new Date().toISOString() }));
}

export async function deleteDeal(id: string): Promise<void> {
  check(await supabase.from('deals').delete().eq('id', id));
}

// ---- Insights --------------------------------------------------------------------

export type InsightEvent = Pick<EventRow, 'kind' | 'outcome' | 'reason_text' | 'occurred_at'>;

/** call_start and outcome events in a date range (only the columns the charts need). */
export function fetchInsightEvents(range: DateRange, brand: string | null): Promise<InsightEvent[]> {
  const { fromIso, toIso } = rangeInstants(range);
  return fetchAll<InsightEvent>((from, to) => {
    let q = supabase
      .from('events')
      .select('kind,outcome,reason_text,occurred_at')
      .in('kind', ['call_start', 'outcome'])
      .gte('occurred_at', fromIso)
      .lt('occurred_at', toIso);
    if (brand) q = q.eq('brand', brand);
    return q.order('occurred_at').range(from, to);
  });
}

// ---- Settings --------------------------------------------------------------------

export async function fetchGoals(): Promise<GoalRow[]> {
  return check(await supabase.from('goals').select('period,metric,target')) as GoalRow[];
}

export async function saveGoal(period: GoalPeriod, metric: GoalMetric, target: number | null): Promise<void> {
  if (target == null) {
    check(await supabase.from('goals').delete().eq('period', period).eq('metric', metric));
  } else {
    check(
      await supabase.from('goals').upsert({ period, metric, target }, { onConflict: 'owner,period,metric' }),
    );
  }
}

export async function fetchProducts(activeOnly = false): Promise<ProductRow[]> {
  let q = supabase.from('products').select('id,name,commission_eur,active');
  if (activeOnly) q = q.eq('active', true);
  return check(await q.order('name')) as ProductRow[];
}

export async function createProduct(name: string, commission_eur: number): Promise<void> {
  check(await supabase.from('products').insert({ name, commission_eur, active: true }));
}

export async function updateProduct(
  id: string,
  patch: Partial<Pick<ProductRow, 'name' | 'commission_eur' | 'active'>>,
): Promise<void> {
  check(await supabase.from('products').update(patch).eq('id', id));
}

export async function fetchBatches(): Promise<BatchRow[]> {
  return check(
    await supabase
      .from('batches')
      .select('name,brand,loaded_at,lead_count')
      .order('loaded_at', { ascending: false, nullsFirst: false }),
  ) as BatchRow[];
}

export async function updateBatchBrand(name: string, brand: string | null): Promise<void> {
  check(await supabase.from('batches').update({ brand }).eq('name', name));
}
