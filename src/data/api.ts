/**
 * All Supabase queries live here. Every call runs as the signed-in user; row-level
 * security limits rows to that user, so nothing here filters on `owner`.
 */
import type { PostgrestError, Session } from '@supabase/supabase-js';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';
import type {
  BatchRow,
  OppLine,
  OpportunityView,
  OpportunityWithLines,
  RecordSalePayload,
  SaveOpportunityPayload,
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
import { brandValues, NO_BRAND, orderBrands, STAGES } from './types';
import type { ImportantNote, NeedsAttentionItem, SetAttentionArgs } from './types';
import type { DeleteOpportunityResult, DeleteSaleResult, NewSaleLine, Sale, SaleLine, UpdateDealPayload } from './types';
import { ruleCommission } from './types';
import type { Briefing, DailyGoals, DailyGoalsPayload, LeadRead, LeadReadPayload, Priority, PriorityRow, QuickList, SetPriorityPayload } from './types';
import { PRIORITIES } from './types';
import type { CalendarItem } from './types';
import type { DailyPerformance, WorkDay, WorkItem, WorkItemInput } from './types';
import type { FollowUpGap } from './types';
import type { PerfDay, PerfMonth, PerfMonthDay, PerformanceReport } from './types';
import type { MailItem, MailQueue } from './types';
import type { WorkCategory, WorkDayDraft, WorkHours, WorkHoursDay, WorkLine } from './types';
import type { FollowUpType, LeadPick, UpcomingItem } from './types';
import type { MyProfile } from './types';
import type { LeadMails } from './types';
import type { ExtraWork, SharedTodos, ShareError, WorkProjectRow } from './types';
import type { CommissionMonth, CommissionReport, CommissionReportError, CommissionShareState, CommissionStatus } from './types';
import { addDays, amsDate, DateRange, rangeInstants, startOfDayInstant, startOfWeek } from '../lib/time';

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

/**
 * Applies the global brand filter. "Online Essentials EU" also matches the older
 * values Telenet and OE Belgium; NO_BRAND matches leads without a brand.
 */
type BrandFilterable = { in(c: string, v: string[]): unknown; is(c: string, v: null): unknown; or(f: string): unknown };
function withBrand<T>(q: T, brand: string | null, unknownLabel = false): T {
  if (!brand) return q;
  const f = q as unknown as BrandFilterable;
  if (brand === NO_BRAND) return (unknownLabel ? f.or('brand.is.null,brand.eq.Unknown') : f.is('brand', null)) as T;
  return f.in('brand', brandValues(brand)) as T;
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

/** Online Essentials EU and Cylex NL first, then other brands found (legacy names folded in). */
export async function fetchBrands(): Promise<string[]> {
  const [a, b] = await Promise.all([distinctBrands('v_pipeline'), distinctBrands('v_daily')]);
  return orderBrands([...a, ...b]);
}

// ---- Daily activity ------------------------------------------------------------

const DAILY_COLS =
  'day,brand,dials,connects,mails_sent,voicemails,no_answers,not_interested,follow_ups,leads_worked,talk_seconds';

export function fetchDaily(range: DateRange, brand: string | null): Promise<DailyRow[]> {
  return fetchAll<DailyRow>((from, to) => {
    let q = supabase.from('v_daily').select(DAILY_COLS).gte('day', range.from).lte('day', range.to);
    q = withBrand(q, brand);
    return q.order('day').order('brand').range(from, to);
  });
}

export function fetchDealsDaily(range: DateRange, brand: string | null): Promise<DealsDailyRow[]> {
  return fetchAll<DealsDailyRow>((from, to) => {
    let q = supabase
      .from('v_deals_daily')
      .select('day,brand,deals,commission_eur,sales,value_eur')
      .gte('day', range.from)
      .lte('day', range.to);
    // v_deals_daily labels a missing brand "Unknown".
    q = withBrand(q, brand, true);
    return q.order('day').order('brand').range(from, to);
  });
}

// ---- Pipeline ------------------------------------------------------------------

const PIPELINE_COLS =
  'name,lead_key,batch,phone,website,locality,score10,tier,label,angle,discard,hubspot_record_id,attempts,logs,first_activity_at,last_activity_at,last_outcome,last_outcome_text,last_reason_text,next_follow_up_at,last_note,talk_seconds,brand,won_at,commission_eur,stage,opportunity_stage,opportunity_probability,opportunity_commission_eur,opportunity_weighted_eur,opportunity_expected_close,my_score10,my_note,effective_score10,my_updated_at,opportunity_products,opportunity_value_eur,opportunity_next_step,opportunity_next_step_at,opportunity_updated_at';

/** v_priority = every v_pipeline column plus the priority columns. */
const PRIORITY_COLS = `${PIPELINE_COLS},priority,priority_rank,priority_reason,priority_source,priority_auto,priority_auto_reason,priority_manual,priority_escalate,priority_set_at,next_due_at,days_overdue,last_conversation_at,days_since_conversation,last_missed_at,days_untouched,tries,deal_open,escalated`;

const OPP_COLS =
  'id,lead_name,lead_key,hubspot_record_id,brand,stage,probability,expected_close,next_step,next_step_at,note,lost_reason,created_at,updated_at,closed_at,lines,products,value_eur,commission_eur,weighted_commission_eur';

export type CallNextItem =
  | { kind: 'next_step'; overdue: boolean; opp: OpportunityView; priority: Priority | null; phone: string | null; lead?: undefined }
  | { kind: 'due' | 'overdue' | 'new' | 'attempted'; lead: PipelineRow; opp?: undefined };

/**
 * Up to `limit` leads to call now: open opportunities whose next step is due,
 * then due follow-ups, then new by score, then retries.
 */
export async function fetchCallNext(brand: string | null, limit = 15): Promise<CallNextItem[]> {
  const nowIso = new Date().toISOString();
  let oq = supabase
    .from('v_opportunities')
    .select(OPP_COLS)
    .in('stage', ['discussed', 'proposal', 'negotiation', 'verbal'])
    .lte('next_step_at', nowIso)
    .order('next_step_at', { ascending: true })
    .limit(limit);
  oq = withBrand(oq, brand);
  const oppsDue = oq;
  const base = () => {
    const q = supabase.from('v_priority').select(PRIORITY_COLS);
    return withBrand(q, brand);
  };
  const [due, fresh, retry] = await Promise.all([
    base()
      .eq('stage', 'follow_up')
      .lte('next_follow_up_at', nowIso)
      .order('next_follow_up_at', { ascending: true })
      .limit(limit),
    base().eq('stage', 'new').order('effective_score10', { ascending: false, nullsFirst: false }).limit(limit),
    base()
      .eq('stage', 'attempted')
      .lt('attempts', 6)
      .order('last_activity_at', { ascending: true, nullsFirst: true })
      .limit(limit),
  ]);
  const twoDaysAgo = Date.now() - 2 * 86400_000;
  const opps = check(await oppsDue) as unknown as OpportunityView[];
  const seen = new Set(opps.map((o) => o.lead_key));
  const oppPriority = await fetchPrioritiesFor(opps.map((o) => o.lead_key));
  const leadItems: CallNextItem[] = [
    ...(check(due) as PipelineRow[]).map((lead) => ({
      lead,
      kind: (new Date(lead.next_follow_up_at!).getTime() < twoDaysAgo ? 'overdue' : 'due') as 'due' | 'overdue',
    })),
    ...(check(fresh) as PipelineRow[]).map((lead) => ({ lead, kind: 'new' as const })),
    ...(check(retry) as PipelineRow[]).map((lead) => ({ lead, kind: 'attempted' as const })),
  ];
  const items: CallNextItem[] = [
    ...opps.map((opp) => ({
      kind: 'next_step' as const,
      opp,
      overdue: new Date(opp.next_step_at!).getTime() < twoDaysAgo,
      priority: oppPriority.get(opp.lead_key)?.priority ?? null,
      phone: oppPriority.get(opp.lead_key)?.phone ?? null,
    })),
    ...leadItems.filter((i) => !seen.has(i.lead!.lead_key)),
  ];
  return items.slice(0, limit);
}

export interface StageSummary {
  /** All leads (stage tiles overlap: Follow-up includes opportunities with a next step). */
  total: number;
  counts: Record<Stage, number>;
  wonCommission: number;
  opportunityWeighted: number;
}

/**
 * "Important note" filter: only these lead keys (null = no filter). An empty list
 * matches nothing.
 */
/** Only these lead keys, or (`{ not }`) every lead except these. */
export type KeyFilter = string[] | { not: string[] };
type KeyFilterable = { in(c: string, v: string[]): unknown; not(c: string, op: string, v: string): unknown };
/** A PostgREST in-list value, quoted so names with commas, brackets or accents are safe. */
const pgList = (keys: string[]) => `(${keys.map((k) => `"${k.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`;
function withKeys<T>(q: T, keys: KeyFilter | null | undefined): T {
  if (!keys) return q;
  const f = q as unknown as KeyFilterable;
  if (!Array.isArray(keys)) return (keys.not.length ? f.not('lead_key', 'in', pgList(keys.not)) : q) as T;
  return f.in('lead_key', keys.length ? keys : ['\u0000none']) as T;
}

/**
 * Stage filter. "Follow-up" also covers opportunities that have a next step planned:
 * their stage stays Opportunity, but they are something to follow up.
 */
type StageFilterable = { eq(c: string, v: string): unknown; or(f: string): unknown };
function withStage<T>(q: T, stage: Stage | null): T {
  if (!stage) return q;
  const f = q as unknown as StageFilterable;
  if (stage === 'follow_up') {
    return f.or('stage.eq.follow_up,and(stage.eq.opportunity,opportunity_next_step_at.not.is.null)') as T;
  }
  return f.eq('stage', stage) as T;
}

export async function fetchStageSummary(brand: string | null, leadKeys: KeyFilter | null = null): Promise<StageSummary> {
  const countFor = async (stage: Stage | null) => {
    let q = supabase.from('v_pipeline').select('lead_key', { count: 'exact', head: true });
    q = withStage(q, stage);
    q = withBrand(q, brand);
    q = withKeys(q, leadKeys);
    const res = await q;
    if (res.error) throw new Error(res.error.message);
    return res.count ?? 0;
  };
  const wonRows = fetchAll<{ commission_eur: number | null }>((from, to) => {
    let q = supabase.from('v_pipeline').select('commission_eur').eq('stage', 'won');
    q = withBrand(q, brand);
    q = withKeys(q, leadKeys);
    return q.range(from, to);
  });
  const oppRows = fetchAll<{ opportunity_weighted_eur: number | null }>((from, to) => {
    let q = supabase.from('v_pipeline').select('opportunity_weighted_eur').eq('stage', 'opportunity');
    q = withBrand(q, brand);
    q = withKeys(q, leadKeys);
    return q.range(from, to);
  });
  const [counts, won, opp, total] = await Promise.all([Promise.all(STAGES.map(countFor)), wonRows, oppRows, countFor(null)]);
  return {
    total,
    counts: Object.fromEntries(STAGES.map((s, i) => [s, counts[i]])) as Record<Stage, number>,
    wonCommission: won.reduce((sum, r) => sum + Number(r.commission_eur ?? 0), 0),
    opportunityWeighted: opp.reduce((sum, r) => sum + Number(r.opportunity_weighted_eur ?? 0), 0),
  };
}

export type PipelineSortKey =
  | 'priority_rank'
  | 'next_due_at'
  | 'name'
  | 'brand'
  | 'stage'
  | 'effective_score10'
  | 'opportunity_commission_eur'
  | 'attempts'
  | 'mails_sent'
  | 'last_outcome'
  | 'next_follow_up_at'
  | 'last_activity_at'
  | 'commission_eur';

export interface PipelineQuery {
  brand: string | null;
  stage: Stage | null;
  list: QuickList | null;
  /** Priority chips (multi-select); empty = all. */
  priorities: Priority[];
  /** "Important note" filter: only these leads (null = off). */
  leadKeys?: KeyFilter | null;
  /** Emails per lead, needed to sort on "mails_sent" (not a column of v_priority). */
  mails?: Map<string, LeadMails>;
  search: string;
  /** null = the quick list's own order (or last activity, newest first). */
  sort: PipelineSortKey | null;
  ascending: boolean;
  page: number; // 0-based
}

const OPEN_OPP = '(discussed,proposal,negotiation,verbal)';

interface ListMoments {
  startOfToday: string;
  endOfToday: string;
  now: string;
  weekEnd: string; // 'YYYY-MM-DD' (Sunday)
  weekEndInstant: string;
  sevenDaysAgo: string;
  twoDaysAgo: string;
}

function listMoments(): ListMoments {
  const today = amsDate();
  const sunday = addDays(startOfWeek(today), 6);
  return {
    startOfToday: startOfDayInstant(today).toISOString(),
    endOfToday: startOfDayInstant(addDays(today, 1)).toISOString(),
    now: new Date().toISOString(),
    weekEnd: sunday,
    weekEndInstant: startOfDayInstant(addDays(sunday, 1)).toISOString(),
    sevenDaysAgo: new Date(Date.now() - 7 * 86400_000).toISOString(),
    twoDaysAgo: new Date(Date.now() - 2 * 86400_000).toISOString(),
  };
}

type ListFilterable = {
  gte(c: string, v: unknown): ListFilterable;
  in(c: string, v: string[]): ListFilterable;
  or(f: string): ListFilterable;
  not(c: string, op: string, v: unknown): ListFilterable;
  order(c: string, o: { ascending: boolean; nullsFirst?: boolean }): ListFilterable;
};

/** The filter of a quick list, all in Supabase so each list is one query. */
function withList<T>(q: T, list: QuickList | null, m: ListMoments): T {
  if (!list) return q;
  const f = q as unknown as ListFilterable;
  switch (list) {
    case 'hot':
      return f
        .gte('effective_score10', 7)
        .in('stage', ['new', 'attempted', 'follow_up', 'opportunity'])
        .or(`last_activity_at.is.null,last_activity_at.lt.${m.startOfToday}`) as T;
    case 'money':
      // Expected to close or next step this week, or already overdue.
      return f
        .in('opportunity_stage', ['discussed', 'proposal', 'negotiation', 'verbal'])
        .or(`opportunity_expected_close.lte.${m.weekEnd},opportunity_next_step_at.lt.${m.weekEndInstant}`) as T;
    case 'due':
      return f.or(
        `and(stage.eq.follow_up,next_follow_up_at.lt.${m.endOfToday}),and(opportunity_stage.in.${OPEN_OPP},opportunity_next_step_at.lt.${m.endOfToday})`,
      ) as T;
    case 'cold':
      return f.or(
        `and(opportunity_stage.in.${OPEN_OPP},opportunity_updated_at.lt.${m.sevenDaysAgo}),and(stage.eq.follow_up,next_follow_up_at.lt.${m.twoDaysAgo})`,
      ) as T;
    case 'picks':
      return f.not('my_score10', 'is', null) as T;
  }
}

function withListOrder<T>(q: T, list: QuickList | null): T {
  const f = q as unknown as ListFilterable;
  switch (list) {
    case 'hot':
      return f
        .order('effective_score10', { ascending: false, nullsFirst: false })
        .order('opportunity_weighted_eur', { ascending: false, nullsFirst: false })
        .order('last_activity_at', { ascending: true, nullsFirst: true }) as T;
    case 'money':
      return f.order('opportunity_weighted_eur', { ascending: false, nullsFirst: false }) as T;
    case 'cold':
      return f
        .order('opportunity_updated_at', { ascending: true, nullsFirst: false })
        .order('next_follow_up_at', { ascending: true, nullsFirst: false }) as T;
    case 'picks':
      return f.order('my_score10', { ascending: false }).order('name', { ascending: true }) as T;
    default:
      // Priority first, then the money, the score and how late it is.
      return f
        .order('priority_rank', { ascending: true, nullsFirst: false })
        .order('opportunity_weighted_eur', { ascending: false, nullsFirst: false })
        .order('effective_score10', { ascending: false, nullsFirst: false })
        .order('days_overdue', { ascending: false, nullsFirst: false }) as T;
  }
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** When something is due for a row: the earlier of its follow-up and its opportunity next step. */
export function dueAt(r: Pick<PipelineRow, 'stage' | 'next_follow_up_at' | 'opportunity_stage' | 'opportunity_next_step_at'>): string | null {
  const a = r.stage === 'follow_up' ? r.next_follow_up_at : null;
  const b =
    r.opportunity_stage && !['won', 'lost'].includes(r.opportunity_stage) ? r.opportunity_next_step_at : null;
  if (a && b) return a < b ? a : b;
  return a ?? b;
}

export async function fetchPipelinePage(p: PipelineQuery): Promise<{ rows: PipelineRow[]; total: number }> {
  const m = listMoments();
  const build = () => {
    let q = supabase.from('v_priority').select(PRIORITY_COLS, { count: 'exact' });
    if (p.priorities.length) q = q.in('priority', p.priorities);
    q = withBrand(q, p.brand);
    q = withKeys(q, p.leadKeys);
    q = withStage(q, p.stage);
    q = withList(q, p.list, m);
    const term = p.search.trim();
    if (term) q = q.ilike('name', `%${escapeLike(term)}%`);
    return q;
  };

  // "Due today" mixes two dates; order by the earlier one, so fetch the (small) list whole.
  if (p.list === 'due' && !p.sort) {
    const all = await fetchAll<PipelineRow>((from, to) => build().order('name').range(from, to));
    all.sort((a, b) => (dueAt(a) ?? '').localeCompare(dueAt(b) ?? '') || a.name.localeCompare(b.name));
    return { rows: all.slice(p.page * PAGE_SIZE, (p.page + 1) * PAGE_SIZE), total: all.length };
  }

  // Emails are counted in v_lead_mails, not in v_priority: fetch the matches whole and sort here.
  if (p.sort === 'mails_sent') {
    const all = await fetchAll<PipelineRow>((from, to) => build().order('name').range(from, to));
    const n = (r: PipelineRow) => p.mails?.get(r.lead_key)?.mails_sent ?? 0;
    const dir = p.ascending ? 1 : -1;
    all.sort((a, b) => (n(a) - n(b)) * dir || a.name.localeCompare(b.name));
    return { rows: all.slice(p.page * PAGE_SIZE, (p.page + 1) * PAGE_SIZE), total: all.length };
  }

  let q = build();
  if (p.sort) {
    q = q.order(p.sort, { ascending: p.ascending, nullsFirst: false });
    if (p.sort !== 'name') q = q.order('name', { ascending: true });
  } else {
    q = withListOrder(q, p.list);
  }
  const from = p.page * PAGE_SIZE;
  const res = await q.range(from, from + PAGE_SIZE - 1);
  if (res.error) throw new Error(res.error.message);
  return { rows: (res.data ?? []) as unknown as PipelineRow[], total: res.count ?? 0 };
}

/** Count per quick list (same filters as the lists, plus brand and search). */
export async function fetchQuickListCounts(
  brand: string | null,
  search: string,
  priorities: Priority[] = [],
  leadKeys: KeyFilter | null = null,
): Promise<Record<QuickList | 'all', number>> {
  const m = listMoments();
  const keys: (QuickList | null)[] = [null, 'hot', 'money', 'due', 'cold', 'picks'];
  const counts = await Promise.all(
    keys.map(async (list) => {
      let q = supabase.from('v_priority').select('lead_key', { count: 'exact', head: true });
      q = withBrand(q, brand);
      q = withKeys(q, leadKeys);
      if (priorities.length) q = q.in('priority', priorities);
      q = withList(q, list, m);
      if (search.trim()) q = q.ilike('name', `%${escapeLike(search.trim())}%`);
      const res = await q;
      if (res.error) throw new Error(res.error.message);
      return res.count ?? 0;
    }),
  );
  return Object.fromEntries(keys.map((k, i) => [k ?? 'all', counts[i]])) as Record<QuickList | 'all', number>;
}

/**
 * "Closing this week" on Today: the deals of "Money this week" that close soonest
 * (overdue first), then by next step, with the weighted amount only as a tie-break.
 */
export async function fetchMoneyTop(brand: string | null, limit = 5): Promise<PipelineRow[]> {
  let q = supabase.from('v_priority').select(PRIORITY_COLS);
  q = withBrand(q, brand);
  q = withList(q, 'money', listMoments());
  q = q
    .order('opportunity_expected_close', { ascending: true, nullsFirst: false })
    .order('opportunity_next_step_at', { ascending: true, nullsFirst: false })
    .order('opportunity_weighted_eur', { ascending: false, nullsFirst: false });
  return check(await q.limit(limit)) as unknown as PipelineRow[];
}

export interface MoneySummary {
  count: number;
  commission: number;
  weighted: number;
}

/** Totals for "Money this week" (one query, two columns). */
export async function fetchMoneySummary(
  brand: string | null,
  search = '',
  priorities: Priority[] = [],
  leadKeys: KeyFilter | null = null,
): Promise<MoneySummary> {
  const m = listMoments();
  const rows = await fetchAll<{ opportunity_commission_eur: number | null; opportunity_weighted_eur: number | null }>(
    (from, to) => {
      let q = supabase.from('v_priority').select('opportunity_commission_eur,opportunity_weighted_eur');
      q = withBrand(q, brand);
      q = withKeys(q, leadKeys);
      if (priorities.length) q = q.in('priority', priorities);
      q = withList(q, 'money', m);
      if (search.trim()) q = q.ilike('name', `%${escapeLike(search.trim())}%`);
      return q.range(from, to);
    },
  );
  return {
    count: rows.length,
    commission: rows.reduce((s, r) => s + Number(r.opportunity_commission_eur ?? 0), 0),
    weighted: rows.reduce((s, r) => s + Number(r.opportunity_weighted_eur ?? 0), 0),
  };
}

// ---- Your read -----------------------------------------------------------------

/** Saves the user's own read; only the keys present in the payload change. */
export async function setLeadRead(payload: LeadReadPayload): Promise<LeadRead> {
  return check(await supabase.rpc('set_lead_read', { payload })) as LeadRead;
}

export async function fetchLeadRead(leadName: string): Promise<LeadRead | null> {
  return (check(await supabase.rpc('get_lead', { p_lead_name: leadName })) as LeadRead | null) ?? null;
}

export async function fetchLead(leadKey: string): Promise<PipelineRow | null> {
  const rows = check(
    await supabase.from('v_priority').select(PRIORITY_COLS).eq('lead_key', leadKey).limit(1),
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
  | 'meta'
> & { voided_at?: string | null };

export async function fetchLeadEvents(leadKey: string): Promise<TimelineEvent[]> {
  return check(
    await supabase
      .from('events')
      .select('id,kind,occurred_at,outcome,outcome_text,reason_text,note,follow_up_at,tile,duration_s,meta,voided_at')
      .eq('lead_key', leadKey)
      .order('occurred_at', { ascending: false })
      .limit(500),
  ) as TimelineEvent[];
}

const DEAL_COLS =
  'id,client_id,opportunity_id,lead_name,lead_key,hubspot_record_id,brand,product_id,product_group,tier_name,qty,price_eur,commission_eur,won_at,note';

export async function fetchLeadDeals(leadKey: string): Promise<DealRow[]> {
  return check(
    await supabase.from('deals').select(DEAL_COLS).eq('lead_key', leadKey).order('won_at', { ascending: false }),
  ) as DealRow[];
}

/** Deals won in an Amsterdam date range (one row per product line). */
export function fetchDealsInRange(range: DateRange, brand: string | null): Promise<DealRow[]> {
  const { fromIso, toIso } = rangeInstants(range);
  return fetchAll<DealRow>((from, to) => {
    let q = supabase.from('deals').select(DEAL_COLS).gte('won_at', fromIso).lt('won_at', toIso);
    q = withBrand(q, brand);
    return q.order('won_at', { ascending: false }).order('id').range(from, to);
  });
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
    q = withBrand(q, brand);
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

const PRODUCT_COLS = 'id,name,product_group,tier,price_eur,commission_eur,sort,active';

/** The catalog, ordered by group, then `sort`. */
export async function fetchProducts(activeOnly = false): Promise<ProductRow[]> {
  let q = supabase.from('products').select(PRODUCT_COLS);
  if (activeOnly) q = q.eq('active', true);
  return check(
    await q.order('product_group', { nullsFirst: false }).order('sort').order('name'),
  ) as ProductRow[];
}

export interface NewProduct {
  name: string;
  product_group: string | null;
  tier: string | null;
  price_eur: number | null;
  commission_eur: number;
  sort: number;
}

export async function createProduct(p: NewProduct): Promise<void> {
  check(await supabase.from('products').insert({ ...p, active: true }));
}

export async function updateProduct(
  id: string,
  patch: Partial<Pick<ProductRow, 'name' | 'product_group' | 'tier' | 'price_eur' | 'commission_eur' | 'active' | 'sort'>>,
): Promise<void> {
  check(await supabase.from('products').update(patch).eq('id', id));
}

/** Loads or refreshes the standard catalog for the signed-in user. Returns rows touched. */
export async function seedCatalog(): Promise<number> {
  return Number(check(await supabase.rpc('seed_catalog')) ?? 0);
}

// ---- Opportunities -----------------------------------------------------------------

/** Open opportunities (not won / lost). Small set: the board filters it in the browser. */
export function fetchOpenOpportunities(brand: string | null): Promise<OpportunityView[]> {
  return fetchAll<OpportunityView>((from, to) => {
    let q = supabase
      .from('v_opportunities')
      .select(OPP_COLS)
      .in('stage', ['discussed', 'proposal', 'negotiation', 'verbal']);
    q = withBrand(q, brand);
    return q.order('expected_close', { ascending: true, nullsFirst: false }).order('lead_name').range(from, to);
  });
}

/** Won / lost opportunities closed within an Amsterdam date range. */
export function fetchClosedOpportunities(range: DateRange, brand: string | null): Promise<OpportunityView[]> {
  const { fromIso, toIso } = rangeInstants(range);
  return fetchAll<OpportunityView>((from, to) => {
    let q = supabase
      .from('v_opportunities')
      .select(OPP_COLS)
      .in('stage', ['won', 'lost'])
      .gte('closed_at', fromIso)
      .lt('closed_at', toIso);
    q = withBrand(q, brand);
    return q.order('closed_at', { ascending: false }).range(from, to);
  });
}

export interface OpenPipelineSummary {
  count: number;
  total: number;
  weighted: number;
}

export async function fetchOpenPipelineSummary(brand: string | null): Promise<OpenPipelineSummary> {
  const rows = await fetchAll<{ commission_eur: number | null; weighted_commission_eur: number | null }>(
    (from, to) => {
      let q = supabase
        .from('v_opportunities')
        .select('commission_eur,weighted_commission_eur')
        .in('stage', ['discussed', 'proposal', 'negotiation', 'verbal']);
      q = withBrand(q, brand);
      return q.range(from, to);
    },
  );
  return {
    count: rows.length,
    total: rows.reduce((s, r) => s + Number(r.commission_eur ?? 0), 0),
    weighted: rows.reduce((s, r) => s + Number(r.weighted_commission_eur ?? 0), 0),
  };
}

/** The lead's opportunity with its lines, or null. */
export async function fetchOpportunity(leadName: string): Promise<OpportunityWithLines | null> {
  const data = check(await supabase.rpc('get_opportunity', { p_lead_name: leadName })) as
    | OpportunityWithLines
    | null;
  if (!data) return null;
  return {
    ...data,
    lines: (data.lines ?? []).map((l: OppLine) => ({
      ...l,
      qty: Number(l.qty),
      price_eur: Number(l.price_eur),
      commission_eur: Number(l.commission_eur),
    })),
  };
}

function newClientId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}:${uuid}`;
}

/** Creates or updates the lead's opportunity. Every save adds a timeline event. */
export async function saveOpportunity(payload: SaveOpportunityPayload): Promise<string> {
  return check(
    await supabase.rpc('save_opportunity', { payload: { ...payload, client_id: newClientId('opp') } }),
  ) as string;
}

/** Records a sale: one deal per line, opportunity set to won. Returns the number of deals written. */
export async function recordSale(payload: Omit<RecordSalePayload, 'client_id'>): Promise<number> {
  return Number(
    check(await supabase.rpc('record_sale', { payload: { ...payload, client_id: newClientId('sale') } })) ?? 0,
  );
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

// ---- Priority -----------------------------------------------------------------------

export type PriorityCounts = Record<Priority, number> & { total: number };

/**
 * Count per priority in ONE query (the priority column only), with the same brand,
 * search and quick-list filters as the table, so chips, plan line and board agree.
 */
export async function fetchPriorityCounts(
  brand: string | null,
  search = '',
  list: QuickList | null = null,
  leadKeys: KeyFilter | null = null,
): Promise<PriorityCounts> {
  const m = listMoments();
  const rows = await fetchAll<{ priority: Priority | null }>((from, to) => {
    let q = supabase.from('v_priority').select('priority').not('priority', 'is', null);
    q = withBrand(q, brand);
    q = withKeys(q, leadKeys);
    q = withList(q, list, m);
    if (search.trim()) q = q.ilike('name', `%${escapeLike(search.trim())}%`);
    return q.range(from, to);
  });
  const counts = Object.fromEntries(PRIORITIES.map((p) => [p.key, 0])) as Record<Priority, number>;
  for (const r of rows) if (r.priority && r.priority in counts) counts[r.priority] += 1;
  return { ...counts, total: rows.length };
}

/** Board: the first `perColumn` cards of each priority, in table order. */
export async function fetchPriorityBoard(
  brand: string | null,
  search: string,
  list: QuickList | null,
  priorities: Priority[],
  perColumn = 30,
  leadKeys: KeyFilter | null = null,
): Promise<Record<Priority, PriorityRow[]>> {
  const m = listMoments();
  const keys = (priorities.length ? priorities : PRIORITIES.map((p) => p.key)) as Priority[];
  const cols = await Promise.all(
    keys.map(async (p) => {
      let q = supabase.from('v_priority').select(PRIORITY_COLS).eq('priority', p);
      q = withBrand(q, brand);
      q = withKeys(q, leadKeys);
      q = withList(q, list, m);
      if (search.trim()) q = q.ilike('name', `%${escapeLike(search.trim())}%`);
      q = withListOrder(q, null);
      return check(await q.limit(perColumn)) as unknown as PriorityRow[];
    }),
  );
  const out = Object.fromEntries(PRIORITIES.map((p) => [p.key, [] as PriorityRow[]])) as Record<Priority, PriorityRow[]>;
  keys.forEach((k, i) => (out[k] = cols[i]));
  return out;
}

/** Up to `limit` critical leads, the money first. */
export async function fetchCriticalNow(brand: string | null, limit = 7): Promise<PriorityRow[]> {
  let q = supabase.from('v_priority').select(PRIORITY_COLS).eq('priority', 'critical');
  q = withBrand(q, brand);
  q = q
    .order('opportunity_weighted_eur', { ascending: false, nullsFirst: false })
    .order('days_overdue', { ascending: false, nullsFirst: false })
    .order('effective_score10', { ascending: false, nullsFirst: false });
  return check(await q.limit(limit)) as unknown as PriorityRow[];
}

/** Priority per lead key, for lists that come from other views (deals, opportunities). */
export interface LeadBrief {
  priority: Priority | null;
  phone: string | null;
  hubspot_record_id: string | null;
}

/** Priority and phone per lead key, for lists that come from other views (deals, opportunities). */
export async function fetchPrioritiesFor(leadKeys: string[]): Promise<Map<string, LeadBrief>> {
  const keys = [...new Set(leadKeys.filter(Boolean))];
  const map = new Map<string, LeadBrief>();
  for (let i = 0; i < keys.length; i += 100) {
    const rows = check(
      await supabase
        .from('v_priority')
        .select('lead_key,priority,phone,hubspot_record_id')
        .in('lead_key', keys.slice(i, i + 100)),
    ) as ({ lead_key: string } & LeadBrief)[];
    for (const r of rows) map.set(r.lead_key, { priority: r.priority, phone: r.phone, hubspot_record_id: r.hubspot_record_id });
  }
  return map;
}

/** Sets the priority by hand (null = back to automatic). */
export async function setPriority(payload: SetPriorityPayload): Promise<void> {
  check(await supabase.rpc('set_priority', { payload }));
}

export async function fetchPriorityRow(leadKey: string): Promise<PriorityRow | null> {
  const rows = check(
    await supabase.from('v_priority').select(PRIORITY_COLS).eq('lead_key', leadKey).limit(1),
  ) as unknown as PriorityRow[];
  return rows[0] ?? null;
}

// ---- Sales this month ------------------------------------------------------------------

export interface SalesSummary {
  /** Products sold: each product (and each unit of a product) is one sale. */
  sales: number;
  commission: number;
  value: number;
}

export async function fetchSalesSummary(range: DateRange, brand: string | null): Promise<SalesSummary> {
  const { fromIso, toIso } = rangeInstants(range);
  const rows = await fetchAll<{ qty: number | null; commission_eur: number | null; price_eur: number | null }>((from, to) => {
    let q = supabase.from('deals').select('qty,commission_eur,price_eur').gte('won_at', fromIso).lt('won_at', toIso);
    q = withBrand(q, brand);
    return q.range(from, to);
  });
  return {
    sales: rows.reduce((s, r) => s + Math.max(1, Number(r.qty ?? 1)), 0),
    commission: rows.reduce((s, r) => s + Number(r.commission_eur ?? 0), 0),
    value: rows.reduce((s, r) => s + Number(r.price_eur ?? 0), 0),
  };
}

// ---- Sales hero (Today) -----------------------------------------------------------------

export interface SalesHero {
  /** Products sold this month (v_deals_daily.sales). */
  sales: number;
  commission: number;
  value: number;
  /** Sales per day this month, up to today. */
  perDay: { day: string; sales: number }[];
  /** Sales last month up to the same day of the month. */
  lastMonthToDate: number;
  goalSales: number | null;
  goalCommission: number | null;
}

export async function fetchSalesHero(brand: string | null): Promise<SalesHero> {
  const today = amsDate();
  const monthStart = `${today.slice(0, 8)}01`;
  const prevStart = (() => {
    const [y, m] = today.split('-').map(Number);
    return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
  })();
  const prevEnd = addDays(monthStart, -1);
  const dayOfMonth = Number(today.slice(8, 10));
  const prevSameDay = addDays(prevStart, dayOfMonth - 1);
  const prevTo = prevSameDay < prevEnd ? prevSameDay : prevEnd;

  const [rows, prevRows, goals] = await Promise.all([
    fetchDealsDaily({ from: monthStart, to: today }, brand),
    fetchDealsDaily({ from: prevStart, to: prevTo }, brand),
    fetchGoals(),
  ]);
  const perDay: { day: string; sales: number }[] = [];
  for (let d = monthStart; d <= today; d = addDays(d, 1)) perDay.push({ day: d, sales: 0 });
  for (const r of rows) {
    const p = perDay.find((x) => x.day === r.day);
    if (p) p.sales += Number(r.sales ?? 0);
  }
  const goal = (m: string) => {
    const g = goals.find((x) => x.period === 'month' && x.metric === m);
    return g && Number(g.target) > 0 ? Number(g.target) : null;
  };
  return {
    sales: rows.reduce((s, r) => s + Number(r.sales ?? 0), 0),
    commission: rows.reduce((s, r) => s + Number(r.commission_eur ?? 0), 0),
    value: rows.reduce((s, r) => s + Number(r.value_eur ?? 0), 0),
    perDay,
    lastMonthToDate: prevRows.reduce((s, r) => s + Number(r.sales ?? 0), 0),
    goalSales: goal('deals'),
    goalCommission: goal('commission_eur'),
  };
}

// ---- Daily briefing ---------------------------------------------------------------------

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

/** Everything for one day in one call, so pop-up, page and report always agree. */
export async function fetchBriefing(day?: string): Promise<Briefing> {
  const raw = check(await supabase.rpc('get_day_briefing', day ? { p_day: day } : {})) as Partial<Briefing> | null;
  return normalizeBriefing(raw);
}

function normalizeBriefing(raw: Partial<Briefing> | null): Briefing {
  if (!raw) throw new Error('The briefing came back empty.');
  const money = (raw.money ?? {}) as Partial<Briefing['money']>;
  return {
    ...(raw as Briefing),
    done: { ...ZERO_DONE, ...(raw.done ?? {}) },
    sales_items: arr(raw.sales_items),
    agenda: arr<Briefing['agenda'][number]>(raw.agenda).sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? '')),
    tomorrow: arr(raw.tomorrow),
    attention: arr(raw.attention),
    call_first: arr(raw.call_first),
    money: { count: money.count ?? 0, commission_eur: money.commission_eur ?? 0, weighted_eur: money.weighted_eur ?? 0, deals: arr(money.deals) },
    goals: raw.goals ?? null,
    suggested_goals: raw.suggested_goals ?? { calls: 0, follow_ups: 0, opportunities: 0, sales: 0 },
  };
}

const ZERO_DONE: Briefing['done'] = {
  calls: 0,
  talk_seconds: 0,
  conversations: 0,
  follow_ups: 0,
  mails_sent: 0,
  no_answer: 0,
  not_interested: 0,
  opportunities: 0,
  leads_touched: 0,
  sales: 0,
  commission_eur: 0,
  value_eur: 0,
};

/** Saves today's goals (or `day`'s); only the keys present change. Returns the row. */
export async function setDailyGoals(payload: DailyGoalsPayload): Promise<DailyGoals> {
  return check(await supabase.rpc('set_daily_goals', { payload })) as DailyGoals;
}

/** Today's goals, always re-read: the HubSpot card can change them too. */
export async function fetchTodayGoals(): Promise<DailyGoals | null> {
  return (check(await supabase.rpc('get_today_goals')) as DailyGoals | null) ?? null;
}

// ---- Sales: list, edit, remove, undo -------------------------------------------------------
//
// Why not v_sales / delete_sale / add_sale_line: those take the sale id as the text
// before the FIRST ":" of client_id, but sales recorded here (and by the HubSpot card)
// use client ids like "sale:<id>:1", so every sale would get the id "sale": the view
// would merge them and delete_sale would remove all of them. The dashboard therefore
// groups deals by client_id minus the trailing ":n" itself, removes a sale line by line
// (delete_deal), and adds lines directly. update_deal and delete_deal work per deal id.

/** Sale id of a deal: client_id without its trailing ":n". */
export function saleIdOf(clientId: string): string {
  return clientId.replace(/:[^:]*$/, '');
}

/** Groups deal rows into sales. */
export function groupSales(rows: DealRow[]): Sale[] {
  return toSales(rows);
}

function toSales(rows: DealRow[]): Sale[] {
  const map = new Map<string, Sale>();
  for (const d of rows) {
    const legacy = !d.client_id;
    const key = legacy ? `deal:${d.id}` : saleIdOf(d.client_id!);
    const line: SaleLine = {
      id: d.id,
      group: d.product_group,
      tier: d.tier_name || 'Product',
      qty: Math.max(1, Number(d.qty ?? 1)),
      price_eur: Number(d.price_eur ?? 0),
      commission_eur: Number(d.commission_eur ?? 0),
      note: d.note,
      product_id: d.product_id,
      client_id: d.client_id,
    };
    const s = map.get(key);
    if (!s) {
      map.set(key, {
        sale_id: key,
        legacy,
        lead_name: d.lead_name ?? '',
        lead_key: d.lead_key ?? '',
        hubspot_record_id: d.hubspot_record_id,
        brand: d.brand,
        won_at: d.won_at,
        sales: line.qty,
        value_eur: line.price_eur,
        commission_eur: line.commission_eur,
        opportunity_id: d.opportunity_id,
        lines: [line],
      });
    } else {
      s.lines.push(line);
      s.sales += line.qty;
      s.value_eur += line.price_eur;
      s.commission_eur += line.commission_eur;
      if (d.won_at < s.won_at) s.won_at = d.won_at;
      s.hubspot_record_id ??= d.hubspot_record_id;
      s.opportunity_id ??= d.opportunity_id;
    }
  }
  for (const s of map.values()) s.lines.sort((a, b) => (a.client_id ?? '').localeCompare(b.client_id ?? '', undefined, { numeric: true }));
  return [...map.values()].sort((a, b) => b.won_at.localeCompare(a.won_at));
}

/** Sales won in an Amsterdam date range, grouped per sale. */
export async function fetchSalesInRange(range: DateRange, brand: string | null): Promise<Sale[]> {
  return toSales(await fetchDealsInRange(range, brand));
}

/** All sales of one lead. */
export async function fetchLeadSales(leadKey: string): Promise<Sale[]> {
  return toSales(await fetchLeadDeals(leadKey));
}

/** Changes one product line (per-unit prices in, line totals stored). */
export async function updateDeal(payload: UpdateDealPayload): Promise<void> {
  check(await supabase.rpc('update_deal', { payload }));
}

/** Removes one product line; removing the last line of a lead undoes the sale. */
export async function deleteDealLine(id: string, keepOpportunity = true): Promise<DeleteSaleResult> {
  const r = check(await supabase.rpc('delete_deal', { p_deal_id: id, p_keep_opportunity: keepOpportunity })) as {
    commission_removed_eur: number;
    lead_still_won: boolean;
  };
  return { removed_lines: 1, commission_removed_eur: Number(r.commission_removed_eur ?? 0), lead_still_won: !!r.lead_still_won };
}

/** Removes a whole sale, line by line (see the note above on why not delete_sale). */
export async function deleteSale(sale: Sale, keepOpportunity = true): Promise<DeleteSaleResult> {
  let last: DeleteSaleResult = { removed_lines: 0, commission_removed_eur: 0, lead_still_won: true };
  let commission = 0;
  for (const l of sale.lines) {
    last = await deleteDealLine(l.id, keepOpportunity);
    commission += last.commission_removed_eur;
  }
  return { removed_lines: sale.lines.length, commission_removed_eur: commission, lead_still_won: last.lead_still_won };
}

/** Adds a product line to an existing sale (same lead, date and note). */
export async function addSaleLine(sale: Sale, line: NewSaleLine): Promise<void> {
  if (sale.legacy) throw new Error('Older sales have one product; record a new sale to add more.');
  if (!line.tier.trim()) throw new Error('Name the product.');
  const n =
    sale.lines.reduce((m, l) => {
      const k = Number((l.client_id ?? '').split(':').pop());
      return Number.isFinite(k) ? Math.max(m, k) : m;
    }, 0) + 1;
  const qty = Math.max(1, Math.round(line.qty ?? 1));
  const unitCommission = line.unit_commission_eur ?? ruleCommission(line.unit_price_eur);
  const first = sale.lines[0];
  check(
    await supabase.from('deals').insert({
      client_id: `${sale.sale_id}:${n}`,
      opportunity_id: sale.opportunity_id,
      lead_name: sale.lead_name,
      hubspot_record_id: sale.hubspot_record_id,
      brand: sale.brand,
      product_id: line.product_id ?? null,
      product_group: line.group || null,
      tier_name: line.tier.trim(),
      qty,
      price_eur: Math.round(line.unit_price_eur * qty * 100) / 100,
      commission_eur: Math.round(unitCommission * qty * 100) / 100,
      won_at: sale.won_at,
      note: first?.note ?? null,
    }),
  );
}

/** Puts a removed sale back exactly (same sale id, lines per unit). */
export async function restoreSale(sale: Sale): Promise<void> {
  const clientId = sale.legacy ? newClientId('sale') : sale.sale_id;
  check(
    await supabase.rpc('record_sale', {
      payload: {
        client_id: clientId,
        lead_name: sale.lead_name,
        hubspot_record_id: sale.hubspot_record_id,
        brand: sale.brand,
        won_at: sale.won_at,
        note: sale.lines[0]?.note ?? null,
        lines: sale.lines.map((l) => ({
          product_id: l.product_id ?? null,
          tier: l.tier,
          group: l.group,
          qty: l.qty,
          price_eur: Math.round((l.price_eur / l.qty) * 100) / 100,
          commission_eur: Math.round((l.commission_eur / l.qty) * 100) / 100,
        })),
      },
    }),
  );
}

// ---- Opportunities: remove and undo -------------------------------------------------------------

export async function deleteOpportunity(leadName: string): Promise<DeleteOpportunityResult> {
  return check(await supabase.rpc('delete_opportunity', { p_lead_name: leadName })) as DeleteOpportunityResult;
}

/** Re-creates a removed opportunity from its full previous state. */
export async function restoreOpportunity(o: OpportunityWithLines): Promise<void> {
  await saveOpportunity({
    lead_name: o.lead_name,
    hubspot_record_id: o.hubspot_record_id,
    brand: o.brand,
    stage: o.stage,
    probability: o.probability,
    expected_close: o.expected_close,
    next_step: o.next_step,
    next_step_at: o.next_step_at,
    note: o.note,
    lost_reason: o.lost_reason,
    lines: o.lines,
  });
}

// ---- Commissions (Update 8) ------------------------------------------------------------------
//
// get_commission_report checks the password inside the database (security definer), so it
// works with the anon key and no session. Without a password it returns the signed-in
// user's own report.

export type CommissionReportResult = { report: CommissionReport } | { error: CommissionReportError };

export async function fetchCommissionReport(password?: string): Promise<CommissionReportResult> {
  const raw = check(
    await supabase.rpc('get_commission_report', password == null ? {} : { p_password: password }),
  ) as (Partial<CommissionReport> & { error?: CommissionReportError }) | null;
  if (raw?.error) return { error: raw.error };
  const months: CommissionMonth[] = (raw?.months ?? []).map((m) => ({
    month: String(m.month).slice(0, 10),
    total_eur: Number(m.total_eur ?? 0),
    confirmed_eur: Number(m.confirmed_eur ?? 0),
    open_eur: Number(m.open_eur ?? 0),
    cancelled_eur: Number(m.cancelled_eur ?? 0),
    // Every product unit is a sale (Duda Basic ×2 = 2 sales), as on Earned; the database counts lines.
    sales: m.items?.length ? m.items.reduce((n, i) => n + Math.max(1, Number(i.qty ?? 1)), 0) : Number(m.sales ?? 0),
    items: (m.items ?? []).map((i) => ({
      ...i,
      date: i.date ? String(i.date).slice(0, 10) : null,
      qty: Math.max(1, Number(i.qty ?? 1)),
      commission_eur: Number(i.commission_eur ?? 0),
      status: (i.status ?? 'pending') as CommissionStatus,
    })),
  }));
  return {
    report: {
      title: raw?.title || 'Commissions',
      generated_at: raw?.generated_at ?? new Date().toISOString(),
      months: months.sort((a, b) => b.month.localeCompare(a.month)),
    },
  };
}

/** Owner only. At least 10 characters (checked in the database too). */
export async function setCommissionPassword(password: string, title: string | null): Promise<void> {
  const res = await supabase.rpc('set_commission_password', { p_password: password, p_title: title || null });
  if (res.error && /already in use/i.test(res.error.message)) {
    throw new Error('Choose another password: this one is already in use by someone else.');
  }
  check(res);
}

/** Owner only: switch the shared link off or on without changing the password. */
export async function setCommissionSharing(enabled: boolean): Promise<void> {
  check(await supabase.rpc('set_commission_sharing', { p_enabled: enabled }));
}

/** Owner only. null = pending. Returns the number of deal lines changed. */
export async function setSaleConfirmation(saleId: string, status: CommissionStatus | null): Promise<number> {
  const s = status === 'pending' ? null : status;
  return Number(check(await supabase.rpc('set_sale_confirmation', { p_sale_id: saleId, p_status: s })) ?? 0);
}

/** Owner only: current share settings, or null when none are set or they cannot be read. */
export async function fetchCommissionShare(): Promise<CommissionShareState | null> {
  const res = await supabase.from('commission_share').select('title,enabled,updated_at').maybeSingle();
  if (res.error) return null;
  return (res.data as CommissionShareState | null) ?? null;
}

// ---- Calendar (Update 10) --------------------------------------------------------------------

/** Callbacks, deal next steps, expected closes and sales dated in [from, to] (Amsterdam days). */
export async function fetchCalendar(from: string, to: string): Promise<CalendarItem[]> {
  const raw = (check(await supabase.rpc('get_calendar', { p_from: from, p_to: to })) ?? []) as CalendarItem[];
  const num = (v: unknown) => (v == null ? null : Number(v));
  return raw.map((i) => ({
    ...i,
    day: String(i.day).slice(0, 10),
    lead_name: i.lead_name ?? '',
    title: i.title ?? '',
    commission_eur: num(i.commission_eur),
    weighted_eur: num(i.weighted_eur),
    probability: num(i.probability),
  }));
}

// ---- Important notes ----------------------------------------------------------------------

export async function fetchImportantNotes(): Promise<ImportantNote[]> {
  return check(
    await supabase
      .from('v_important_notes')
      .select('lead_key,lead_name,hubspot_record_id,client_id,note,noted_at')
      .order('noted_at', { ascending: false }),
  ) as ImportantNote[];
}

/** Marks the lead's important note as handled (it stays in the history). Returns how many were cleared. */
export async function clearImportantNote(leadName: string): Promise<number> {
  return Number(check(await supabase.rpc('clear_important_note', { p_lead_name: leadName })) ?? 0);
}

// ---- Needs attention ----------------------------------------------------------------------

export async function fetchAttention(): Promise<NeedsAttentionItem[]> {
  const data = check(await supabase.rpc('get_attention')) as NeedsAttentionItem[] | null;
  return Array.isArray(data) ? data : [];
}

export async function setAttention(args: SetAttentionArgs): Promise<void> {
  check(await supabase.rpc('set_attention', args));
}

// ---- Daily performance (Update 14) ----------------------------------------------------

export async function fetchDailyPerformance(day: string): Promise<DailyPerformance> {
  const raw = check(await supabase.rpc('get_daily_performance', { p_day: day })) as Partial<DailyPerformance> | null;
  if (!raw) throw new Error('Daily performance came back empty.');
  const work = arr<WorkItem>(raw.work).slice().sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
  return {
    day: raw.day ?? day,
    briefing: normalizeBriefing(raw.briefing as Partial<Briefing> | null),
    goals: raw.goals ?? null,
    first_call_at: raw.first_call_at ?? null,
    last_call_at: raw.last_call_at ?? null,
    hours: arr<{ hour: number; calls: number }>(raw.hours).map((h) => ({ hour: Number(h.hour), calls: Number(h.calls) })),
    outcomes: arr<{ outcome: string; label: string; count: number }>(raw.outcomes).map((o) => ({ ...o, count: Number(o.count) })),
    summary: raw.summary ?? null,
    work,
    work_minutes: Number(raw.work_minutes ?? 0),
  };
}

export async function fetchWorkDays(from: string, to: string): Promise<WorkDay[]> {
  return arr<WorkDay>(check(await supabase.rpc('get_work_days', { p_from: from, p_to: to })));
}

/** Adds a work item at the end of the day's list. owner comes from its default. */
export async function addWorkItem(day: string, input: WorkItemInput, sort: number): Promise<WorkItem> {
  return check(
    await supabase
      .from('work_log')
      .insert({ day, ...input, sort })
      .select('id, title, details, category, minutes, link, sort, created_at')
      .single(),
  ) as WorkItem;
}

export async function updateWorkItem(id: string, input: Partial<WorkItemInput>): Promise<void> {
  check(await supabase.from('work_log').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id));
}

export async function deleteWorkItem(id: string): Promise<void> {
  check(await supabase.from('work_log').delete().eq('id', id));
}

/** Puts a deleted item back with its id, so a later edit still finds it. */
export async function restoreWorkItem(day: string, item: WorkItem): Promise<void> {
  const { id, title, details, category, minutes, link, sort, created_at } = item;
  check(await supabase.from('work_log').insert({ id, day, title, details, category, minutes, link, sort, created_at }));
}

/** Saves the new order: sort = position. Only rows whose position changed are written. */
export async function reorderWorkItems(items: { id: string; sort: number }[]): Promise<void> {
  await Promise.all(items.map((i) => supabase.from('work_log').update({ sort: i.sort }).eq('id', i.id).then(check)));
}

/** Upserts the day's conclusion; owner is left to its default. */
export async function saveWorkDaySummary(day: string, summary: string): Promise<void> {
  check(await supabase.from('work_days').upsert({ day, summary, updated_at: new Date().toISOString() }, { onConflict: 'owner,day' }));
}

// ---- Close the day (Update 23) ---------------------------------------------------------
//
// Drafts come from the 18:00 Claude run. Only approved lines reach the manager
// (get_performance_report and get_extra_work filter on that in the database).

const WORK_LINE_COLS = 'id, day, title, details, category, minutes, sort, created_at, status, source, minutes_basis';

/** All work_log lines of a day, drafts included, in their list order. */
export async function fetchWorkLines(day: string): Promise<WorkLine[]> {
  const rows = check(await supabase.from('work_log').select(WORK_LINE_COLS).eq('day', day).order('sort').order('created_at')) as WorkLine[] | null;
  return (rows ?? []).map((r) => ({ ...r, minutes: r.minutes == null ? null : Number(r.minutes) }));
}

/** Days in a range that still have draft lines or a draft summary waiting. */
export async function fetchDraftDays(from: string, to: string): Promise<Map<string, number>> {
  const [lines, days] = await Promise.all([
    supabase.from('work_log').select('day').eq('status', 'draft').gte('day', from).lte('day', to).then(check),
    supabase.from('work_days').select('day').not('summary_draft', 'is', null).gte('day', from).lte('day', to).then(check),
  ]);
  const out = new Map<string, number>();
  for (const r of (lines ?? []) as { day: string }[]) out.set(r.day, (out.get(r.day) ?? 0) + 1);
  for (const r of (days ?? []) as { day: string }[]) if (!out.has(r.day)) out.set(r.day, 0);
  return out;
}

export async function fetchWorkDayDraft(day: string): Promise<WorkDayDraft> {
  const row = check(await supabase.from('work_days').select('summary, summary_draft, draft_at, notes').eq('day', day).maybeSingle()) as WorkDayDraft | null;
  return row ?? { summary: null, summary_draft: null, draft_at: null, notes: null };
}

/** Upserts one field of the day (notes or summary_draft); owner is left to its default. */
export async function saveWorkDayField(day: string, field: 'notes' | 'summary_draft', value: string): Promise<void> {
  check(await supabase.from('work_days').upsert({ day, [field]: value, updated_at: new Date().toISOString() }, { onConflict: 'owner,day' }));
}

export type WorkLineInput = Partial<Pick<WorkLine, 'title' | 'details' | 'category' | 'minutes' | 'minutes_basis'>>;

export async function updateWorkLine(id: string, input: WorkLineInput): Promise<void> {
  check(await supabase.from('work_log').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id));
}

/** A manual line: approved straight away. */
export async function addManualWorkLine(day: string, input: { title: string; category: WorkCategory; minutes: number | null; details?: string | null }, sort: number): Promise<WorkLine> {
  return check(
    await supabase
      .from('work_log')
      .insert({ day, ...input, sort, status: 'approved', source: 'manual', minutes_basis: null })
      .select(WORK_LINE_COLS)
      .single(),
  ) as WorkLine;
}

/** Turns the day's drafts into approved lines; the draft summary becomes the summary if there is none. */
export async function approveWorkDay(day: string): Promise<{ ok: boolean; approved: number }> {
  const r = check(await supabase.rpc('approve_work_day', { p_day: day })) as { ok?: boolean; approved?: number } | null;
  return { ok: !!r?.ok, approved: Number(r?.approved ?? 0) };
}

// ---- Hours worked (Update 23) ------------------------------------------------------------

export type WorkHoursResult = { hours: WorkHours } | { error: CommissionReportError };

/** First to last activity per day. password null = the signed-in owner. */
export async function fetchWorkHours(password: string | null, from: string, to: string): Promise<WorkHoursResult> {
  const raw = check(await supabase.rpc('get_work_hours', { p_password: password, p_from: from, p_to: to })) as
    | (Partial<WorkHours> & { error?: CommissionReportError })
    | null;
  if (!raw) throw new Error('Hours came back empty.');
  if (raw.error) return { error: raw.error };
  const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v));
  return {
    hours: {
      days: arr<WorkHoursDay>(raw.days).map((d) => ({
        ...d,
        day: String(d.day).slice(0, 10),
        span_h: n(d.span_h),
        hours: n(d.hours),
        extra_h: n(d.extra_h),
        weekend: !!d.weekend,
      })),
      total_hours: n(raw.total_hours),
      extra_hours: n(raw.extra_hours),
      days_worked: n(raw.days_worked),
    },
  };
}

// ---- Mail prompts (Update 23) ----------------------------------------------------------

/** Saves first and business name on the open mail(s) of this lead. Empty values keep what is there. */
export async function setMailNames(leadName: string, firstName: string, businessName: string): Promise<number> {
  return Number(check(await supabase.rpc('set_mail_names', { p_lead_name: leadName, p_first_name: firstName, p_business_name: businessName })) ?? 0);
}

// ---- Needs follow-up (Update 15) ------------------------------------------------------

/** Spoken-to leads that dropped out of every list; ordered by priority, then latest conversation. */
export async function fetchFollowUpGaps(): Promise<FollowUpGap[]> {
  return arr<FollowUpGap>(check(await supabase.rpc('get_follow_up_gaps')));
}

/** Lead keys called (call_start) on an Amsterdam day. */
export async function fetchCalledLeadKeys(day: string): Promise<Set<string>> {
  const { fromIso, toIso } = rangeInstants({ from: day, to: day });
  const rows = await fetchAll<{ lead_key: string | null }>((from, to) =>
    supabase.from('events').select('lead_key').eq('kind', 'call_start').gte('occurred_at', fromIso).lt('occurred_at', toIso).range(from, to),
  );
  return new Set(rows.map((r) => r.lead_key).filter((k): k is string => !!k));
}

// ---- Shared performance report (Update 16) --------------------------------------------
//
// Same password, on/off switch and lockout as the commissions report (checked in the
// database). password null = the signed-in owner's own report.

export type PerformanceReportResult = { report: PerformanceReport } | { error: CommissionReportError };

const num = (v: unknown) => (v == null || v === '' ? 0 : Number(v));
const numOrNull = (v: unknown) => (v == null || v === '' ? null : Number(v));

export async function fetchPerformanceReport(
  password: string | null,
  ask: { day?: string | null; month?: string | null },
): Promise<PerformanceReportResult> {
  const raw = check(
    await supabase.rpc('get_performance_report', {
      p_password: password,
      p_day: ask.month ? null : ask.day ?? null,
      p_month: ask.month ? `${ask.month.slice(0, 7)}-01` : null,
    }),
  ) as (Partial<PerformanceReport> & { error?: CommissionReportError }) | null;
  if (!raw) throw new Error('The report came back empty.');
  if (raw.error) return { error: raw.error };
  const d = raw.day as PerfDay | null | undefined;
  const m = raw.month as PerfMonth | null | undefined;
  return {
    report: {
      title: raw.title || 'Daily performance',
      generated_at: raw.generated_at ?? new Date().toISOString(),
      months: arr<string>(raw.months).map((x) => String(x).slice(0, 10)),
      day: d
        ? {
            day: String(d.day).slice(0, 10),
            numbers: {
              calls: num(d.numbers?.calls), talk_seconds: num(d.numbers?.talk_seconds), conversations: num(d.numbers?.conversations),
              follow_ups: num(d.numbers?.follow_ups), no_contact: num(d.numbers?.no_contact), not_interested: num(d.numbers?.not_interested),
              leads_touched: num(d.numbers?.leads_touched), first_call_at: d.numbers?.first_call_at ?? null, last_activity_at: d.numbers?.last_activity_at ?? null,
            },
            hours: arr<{ hour: number; calls: number }>(d.hours).map((h) => ({ hour: num(h.hour), calls: num(h.calls) })),
            outcomes: arr<{ label: string; count: number }>(d.outcomes).map((o) => ({ label: o.label, count: num(o.count) })),
            opportunities: arr<PerfDay['opportunities'][number]>(d.opportunities).map((o) => ({ ...o, probability: numOrNull(o.probability), potential_commission_eur: numOrNull(o.potential_commission_eur) })),
            sales: arr<PerfDay['sales'][number]>(d.sales).map((s) => ({ ...s, qty: Math.max(1, num(s.qty)), commission_eur: num(s.commission_eur) })),
            goals: d.goals ?? null,
            work: arr<PerfDay['work'][number]>(d.work).map((w) => ({ ...w, minutes: numOrNull(w.minutes) })),
            summary: d.summary ?? null,
          }
        : null,
      month: m
        ? {
            month: String(m.month).slice(0, 10),
            days: arr<PerfMonthDay>(m.days).map((x) => ({
              day: String(x.day).slice(0, 10), calls: num(x.calls), talk_seconds: num(x.talk_seconds), conversations: num(x.conversations),
              follow_ups: num(x.follow_ups), opportunities: num(x.opportunities), sales: num(x.sales), commission_eur: num(x.commission_eur),
              work_items: num(x.work_items), work_minutes: num(x.work_minutes), has_summary: !!x.has_summary,
            })),
            totals: Object.fromEntries(
              ['working_days', 'calls', 'talk_seconds', 'conversations', 'follow_ups', 'opportunities', 'sales', 'commission_eur', 'work_items', 'work_minutes'].map((k) => [k, num((m.totals as Record<string, unknown> | undefined)?.[k])]),
            ) as PerfMonth['totals'],
            averages: Object.fromEntries(
              ['calls_per_day', 'talk_minutes_per_day', 'conversations_per_day', 'follow_ups_per_day', 'conversation_rate_pct', 'sales_per_week'].map((k) => [k, numOrNull((m.averages as Record<string, unknown> | undefined)?.[k])]),
            ) as PerfMonth['averages'],
            best_day: m.best_day ? { day: String(m.best_day.day).slice(0, 10), calls: num(m.best_day.calls) } : null,
          }
        : null,
    },
  };
}

// ---- Mails to send (Update 17) --------------------------------------------------------

export async function fetchMailQueue(): Promise<MailQueue> {
  const raw = check(await supabase.rpc('get_mail_queue')) as Partial<MailQueue> | null;
  return {
    open: arr<MailItem>(raw?.open).map((m) => ({ ...m, days_waiting: Number(m.days_waiting ?? 0), recent_notes: arr(m.recent_notes) })),
    sent_today: Number(raw?.sent_today ?? 0),
  };
}

/** 'sent' ticks it off, 'cancel' removes it, 'todo' adds or updates (null fields stay as they are). */
export async function setMail(
  leadName: string,
  status: 'sent' | 'cancel' | 'todo',
  fields: { hubspot_record_id?: string | null; email?: string | null; phone?: string | null; note?: string | null; context?: string | null } = {},
): Promise<void> {
  check(
    await supabase.rpc('set_mail', {
      p_lead_name: leadName,
      p_status: status,
      p_hubspot_record_id: fields.hubspot_record_id ?? null,
      p_email: fields.email ?? null,
      p_phone: fields.phone ?? null,
      p_note: fields.note ?? null,
      p_context: fields.context ?? null,
    }),
  );
}

/** Mails ticked off on an Amsterdam day. */

// ---- Schedule a callback (Update 18) ----------------------------------------------------

/** Plans (or moves) the lead's callback. Voids an earlier future plan; not a call or an outcome. */
export async function scheduleFollowUp(
  leadName: string,
  at: Date,
  type: FollowUpType,
  note: string | null,
  hubspotRecordId: string | null,
): Promise<{ id: string; at: string; type: FollowUpType }> {
  return check(
    await supabase.rpc('schedule_follow_up', {
      p_lead_name: leadName,
      p_at: at.toISOString(),
      p_type: type,
      p_note: note && note.trim() ? note.trim() : null,
      p_hubspot_record_id: hubspotRecordId ?? null,
    }),
  ) as { id: string; at: string; type: FollowUpType };
}

/** Voids the lead's future planned callbacks; returns how many. */
export async function cancelFollowUp(leadName: string): Promise<number> {
  return Number(check(await supabase.rpc('cancel_follow_up', { p_lead_name: leadName })) ?? 0);
}

export async function fetchUpcoming(days: number): Promise<UpcomingItem[]> {
  const raw = check(await supabase.rpc('get_upcoming', { p_days: days })) as UpcomingItem[] | null;
  return (Array.isArray(raw) ? raw : []).map((i) => ({ ...i, potential_eur: i.potential_eur == null ? null : Number(i.potential_eur) }));
}

/** Leads by name for the calendar's "plan a callback here" search. */
export async function searchLeads(term: string, limit = 8): Promise<LeadPick[]> {
  const t = term.trim();
  if (!t) return [];
  return check(
    await supabase
      .from('v_pipeline')
      .select('name,lead_key,hubspot_record_id,last_note,last_outcome_text,brand')
      .ilike('name', `%${escapeLike(t)}%`)
      .order('last_activity_at', { ascending: false, nullsFirst: false })
      .limit(limit),
  ) as LeadPick[];
}

// ---- Colleagues: own login (Update 19) ------------------------------------------------------

export async function fetchMyProfile(): Promise<MyProfile> {
  const p = check(await supabase.rpc('get_my_profile')) as Partial<MyProfile> | null;
  return { display_name: p?.display_name ?? null, must_change_password: p?.must_change_password === true, email: p?.email ?? null };
}

/** New password for the signed-in user, then clears must_change_password. */
export async function changePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    throw new Error(
      /different from the old/i.test(error.message)
        ? 'Choose a password that is different from your current one.'
        : /weak|short|characters/i.test(error.message)
          ? `This password is too weak: ${error.message}`
          : error.message,
    );
  }
  check(await supabase.rpc('password_changed'));
}

/** Only display_name can be changed. Returns false when the profile row does not exist. */
export async function saveDisplayName(userId: string, name: string): Promise<boolean> {
  const rows = check(
    await supabase.from('profiles').update({ display_name: name.trim() || null }).eq('owner', userId).select('display_name'),
  ) as unknown[];
  return rows.length > 0;
}

/** The dashboard address the reset link returns to. */
export function dashboardUrl(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: dashboardUrl() });
  if (error) throw new Error(/rate limit|security purposes/i.test(error.message) ? 'Please wait a minute before asking for another link.' : error.message);
}

/** Has this user logged anything yet? (new colleagues: 0 → empty states and the tour nudge) */
export async function countMyEvents(): Promise<number> {
  const { count, error } = await supabase.from('events').select('id', { count: 'exact', head: true });
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Fires when Supabase signs the user in from a password-reset link. */
export function onPasswordRecovery(cb: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => event === 'PASSWORD_RECOVERY' && cb());
  return () => data.subscription.unsubscribe();
}

// ---- Emails sent per lead (Update 20) -------------------------------------------------------

/** v_lead_mails for the signed-in user (row-level security limits the rows). */
export function fetchLeadMails(): Promise<LeadMails[]> {
  return fetchAll<LeadMails>((from, to) =>
    supabase
      .from('v_lead_mails')
      .select('lead_key,mails_sent,last_mail_at,from_call_notes,from_mail_list,from_mailbox')
      .order('lead_key')
      .range(from, to),
  );
}

/**
 * Emails sent on an Amsterdam day: v_mails_sent has one row per mail moment (call-note
 * mails, ticked mails and mailbox mails), already de-duplicated within 3 minutes.
 */
export async function fetchEmailsSentOn(day: string): Promise<number> {
  const { fromIso, toIso } = rangeInstants({ from: day, to: day });
  const res = await supabase.from('v_mails_sent').select('lead_key', { count: 'exact', head: true }).gte('sent_at', fromIso).lt('sent_at', toIso);
  if (res.error) throw new Error(res.error.message);
  return res.count ?? 0;
}

/** Emails per month ('YYYY-MM-01' → n) from get_shared_todos; password null = signed in. */
export async function fetchEmailsPerMonth(password: string | null): Promise<Map<string, number> | null> {
  const { data, error } = await supabase.rpc('get_shared_todos', { p_password: password });
  if (error) throw new Error(error.message);
  const d = data as { error?: string; mails_sent?: { month: string; mails: number }[] } | null;
  if (!d || d.error) return null;
  return new Map((d.mails_sent ?? []).map((m) => [m.month.slice(0, 10), Number(m.mails)]));
}

// ---- Total extra work and To-dos (Update 21) ---------------------------------------------------

export type Shared<T> = { data: T } | { error: ShareError };

function sharedResult<T>(data: unknown): Shared<T> {
  const d = data as { error?: string } | null;
  if (d && typeof d === 'object' && 'error' in d && d.error) {
    const e = d.error;
    return { error: e === 'locked' || e === 'password_required' ? e : 'wrong_password' };
  }
  return { data: data as T };
}

/** get_extra_work: password null when signed in (the database then uses auth.uid()). */
export async function fetchExtraWork(password: string | null): Promise<Shared<ExtraWork>> {
  return sharedResult<ExtraWork>(check(await supabase.rpc('get_extra_work', { p_password: password })));
}

export async function fetchSharedTodos(password: string | null): Promise<Shared<SharedTodos>> {
  return sharedResult<SharedTodos>(check(await supabase.rpc('get_shared_todos', { p_password: password })));
}

export async function setTodoListSharing(listKey: string, visible: boolean): Promise<void> {
  check(await supabase.rpc('set_todo_list_sharing', { p_list_key: listKey, p_visible: visible }));
}

const WORK_PROJECT_COLS =
  'id,title,subtitle,category,initiative,period_start,period_end,hours,hours_low,hours_high,hours_basis,hours_note,summary,highlights,breakdown,status,report_prefix,report_entry,cover_path,visible_to_manager,sort';

/** The owner's own projects (row-level security limits the rows). */
export async function fetchWorkProjects(): Promise<WorkProjectRow[]> {
  return check(
    await supabase.from('work_projects').select(WORK_PROJECT_COLS).order('sort').order('period_start', { ascending: false, nullsFirst: false }),
  ) as WorkProjectRow[];
}

export type WorkProjectInput = Omit<WorkProjectRow, 'id' | 'report_prefix' | 'report_entry' | 'cover_path'> &
  Partial<Pick<WorkProjectRow, 'report_prefix' | 'report_entry' | 'cover_path'>>;

/** Insert (no id) or update. Never sends owner: the database fills it in. */
export async function saveWorkProject(id: string | null, input: Partial<WorkProjectInput>): Promise<WorkProjectRow> {
  const q = id
    ? supabase.from('work_projects').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id)
    : supabase.from('work_projects').insert(input);
  const rows = check(await q.select(WORK_PROJECT_COLS)) as WorkProjectRow[];
  if (!rows.length) throw new Error('The project could not be saved.');
  return rows[0];
}

const BUCKET = 'extra-work';

/** Every file path under a storage folder (folders come back with id null). */
export async function listStorageFolder(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string) => {
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await supabase.storage.from(BUCKET).list(d, { limit: 100, offset });
      if (error) throw new Error(error.message);
      for (const it of data ?? []) {
        const full = `${d}/${it.name}`;
        if (it.id === null) await walk(full);
        else out.push(full);
      }
      if (!data || data.length < 100) break;
    }
  };
  await walk(dir.replace(/\/+$/, ''));
  return out;
}

export async function removeStorageFolder(dir: string): Promise<number> {
  const paths = await listStorageFolder(dir);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }
  return paths.length;
}

export async function uploadStorageFile(path: string, body: Blob, contentType: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { upsert: true, contentType });
  if (error) throw new Error(error.message);
}

/** Deletes the project and its uploaded report folder. */
export async function deleteWorkProject(id: string, userId: string): Promise<void> {
  await removeStorageFolder(`${userId}/${id}`);
  check(await supabase.from('work_projects').delete().eq('id', id));
}

export interface ReportFiles {
  entry: string;
  /** Stored relative path → signed URL (valid for one hour). */
  files: Record<string, string>;
}
export type ReportFilesResult = { ok: ReportFiles } | { error: 'wrong_password' | 'locked' | 'not_found' | 'password_required' | 'error'; status: number };

/**
 * Signed links to every file of a project's report, from the Edge Function
 * extra-work-files. Signed in: the user's token; the manager: the anon key plus the password.
 */
export async function fetchReportFiles(projectId: string, password: string | null): Promise<ReportFilesResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? supabaseAnonKey;
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/extra-work-files`, {
      method: 'POST',
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(password ? { project_id: projectId, password } : { project_id: projectId }),
    });
  } catch {
    return { error: 'error', status: 0 };
  }
  const body = (await res.json().catch(() => null)) as (ReportFiles & { error?: string }) | null;
  if (res.ok && body && body.files) return { ok: { entry: body.entry || 'index.html', files: body.files } };
  const e = body?.error;
  const code = res.status === 429 || e === 'locked' ? 'locked' : e === 'wrong_password' ? 'wrong_password' : e === 'password_required' ? 'password_required' : res.status === 404 ? 'not_found' : 'error';
  return { error: code, status: res.status };
}
