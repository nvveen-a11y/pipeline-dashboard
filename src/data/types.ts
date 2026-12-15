/** Types mirroring the Supabase schema. The schema is owned elsewhere: do not change it here. */

export type EventKind = 'call_start' | 'call_end' | 'outcome' | 'opportunity' | 'sale' | 'plan';

export type Outcome =
  | 'voicemail'
  | 'no_answer'
  | 'busy'
  | 'generic_callback'
  | 'personal_callback'
  | 'not_interested'
  | 'successful_sale'
  | 'transfer_customer'
  | 'number_out_of_service';

export type Stage = 'new' | 'attempted' | 'follow_up' | 'opportunity' | 'lost' | 'won' | 'discarded';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface EventRow {
  id: string;
  client_id: string | null;
  kind: EventKind;
  occurred_at: string;
  hubspot_record_id: string | null;
  task_id: string | null;
  lead_name: string | null;
  lead_key: string | null;
  brand: string | null;
  outcome: Outcome | null;
  outcome_text: string | null;
  reason: string | null;
  reason_text: string | null;
  note: string | null;
  follow_up_at: string | null;
  tile: string | null;
  duration_s: number | null;
  lead_props: Json | null;
  intel: Json | null;
  meta: Json | null;
  owner: string;
}

export interface LeadRow {
  id: string;
  name: string;
  lead_key: string;
  batch: string | null;
  phone: string | null;
  website: string | null;
  locality: string | null;
  score10: number | null;
  tier: string | null;
  label: string | null;
  angle: string | null;
  discard: boolean | null;
  updated_at: string | null;
  owner: string;
}

export interface BatchRow {
  name: string;
  brand: string | null;
  loaded_at: string | null;
  lead_count: number | null;
  owner: string;
}

export interface ProductRow {
  id: string;
  name: string;
  product_group: string | null;
  tier: string | null;
  price_eur: number | null;
  /** Stored per product (usually 1.8 × price); never computed in the app. */
  commission_eur: number;
  sort: number;
  active: boolean;
  owner: string;
}

/** One row per product line sold. price_eur and commission_eur are line totals. */
export interface DealRow {
  id: string;
  client_id: string | null;
  opportunity_id: string | null;
  lead_name: string | null;
  lead_key: string | null;
  hubspot_record_id: string | null;
  brand: string | null;
  product_id: string | null;
  product_group: string | null;
  tier_name: string | null;
  qty: number | null;
  price_eur: number | null;
  commission_eur: number;
  won_at: string;
  note: string | null;
  owner: string;
}

// ---- Opportunities ------------------------------------------------------------

export type OppStage = 'discussed' | 'proposal' | 'negotiation' | 'verbal' | 'won' | 'lost';

export const OPP_STAGES: OppStage[] = ['discussed', 'proposal', 'negotiation', 'verbal', 'won', 'lost'];
export const OPEN_OPP_STAGES: OppStage[] = ['discussed', 'proposal', 'negotiation', 'verbal'];

export const OPP_STAGE_LABEL: Record<OppStage, string> = {
  discussed: 'Discussed',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
  verbal: 'Verbal yes',
  won: 'Won',
  lost: 'Lost',
};

export const OPP_DEFAULT_PROBABILITY: Record<OppStage, number> = {
  discussed: 10,
  proposal: 30,
  negotiation: 50,
  verbal: 80,
  won: 100,
  lost: 0,
};

export interface OpportunityRow {
  id: string;
  lead_name: string;
  lead_key: string;
  hubspot_record_id: string | null;
  brand: string | null;
  stage: OppStage;
  probability: number;
  expected_close: string | null; // 'YYYY-MM-DD'
  next_step: string | null;
  next_step_at: string | null;
  note: string | null;
  lost_reason: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  owner: string;
}

export interface OpportunityLineRow {
  id: string;
  opportunity_id: string;
  product_id: string | null;
  product_group: string | null;
  tier_name: string | null;
  qty: number;
  /** Per unit. */
  price_eur: number;
  /** Per unit. */
  commission_eur: number;
  owner: string;
}

/** v_opportunities: every opportunity column plus line aggregates. */
export interface OpportunityView extends Omit<OpportunityRow, 'owner'> {
  lines: number;
  products: string | null;
  value_eur: number | null;
  commission_eur: number | null;
  weighted_commission_eur: number | null;
}

/** A line as the database functions send and receive it (per-unit amounts). */
export interface OppLine {
  product_id: string | null;
  group: string | null;
  tier: string;
  qty: number;
  price_eur: number;
  commission_eur: number;
}

/** save_opportunity(payload) */
export interface SaveOpportunityPayload {
  lead_name: string;
  hubspot_record_id?: string | null;
  brand?: string | null;
  stage?: OppStage;
  probability?: number;
  expected_close?: string | null;
  next_step?: string | null;
  next_step_at?: string | null;
  note?: string | null;
  lost_reason?: string | null;
  client_id?: string;
  /** When present, replaces all lines. */
  lines?: OppLine[];
}

/**
 * record_sale(payload). The function passes the payload on to save_opportunity
 * (stage won), so the opportunity fields are sent too, or they would be cleared.
 */
export interface RecordSalePayload
  extends Omit<SaveOpportunityPayload, 'stage' | 'probability' | 'client_id' | 'lines'> {
  client_id: string;
  won_at?: string;
  lines: OppLine[];
}

/** get_opportunity(p_lead_name) */
export type OpportunityWithLines = Omit<OpportunityRow, 'owner'> & { lines: OppLine[] };

export type GoalPeriod = 'day' | 'week' | 'month';
export type GoalMetric = 'dials' | 'connects' | 'mails_sent' | 'follow_ups' | 'deals' | 'commission_eur';

export interface GoalRow {
  period: GoalPeriod;
  metric: GoalMetric;
  target: number;
  owner: string;
}

export interface PipelineRow {
  name: string;
  lead_key: string;
  batch: string | null;
  phone: string | null;
  website: string | null;
  locality: string | null;
  score10: number | null;
  tier: string | null;
  label: string | null;
  angle: string | null;
  discard: boolean | null;
  hubspot_record_id: string | null;
  attempts: number;
  logs: number;
  first_activity_at: string | null;
  last_activity_at: string | null;
  last_outcome: Outcome | null;
  last_outcome_text: string | null;
  last_reason_text: string | null;
  next_follow_up_at: string | null;
  last_note: string | null;
  talk_seconds: number | null;
  brand: string | null;
  won_at: string | null;
  commission_eur: number | null;
  stage: Stage;
  opportunity_stage: OppStage | null;
  opportunity_probability: number | null;
  opportunity_commission_eur: number | null;
  opportunity_weighted_eur: number | null;
  opportunity_expected_close: string | null;
  my_score10: number | null;
  my_note: string | null;
  /** The user's own score, else the batch score. */
  effective_score10: number | null;
  my_updated_at: string | null;
  opportunity_products: string | null;
  opportunity_value_eur: number | null;
  opportunity_next_step: string | null;
  opportunity_next_step_at: string | null;
  opportunity_updated_at: string | null;
  // v_priority columns (present when read from v_priority)
  priority?: Priority | null;
  priority_rank?: number | null;
  priority_reason?: string | null;
  priority_source?: PrioritySource | null;
  priority_auto?: Priority | null;
  priority_auto_reason?: string | null;
  priority_manual?: Priority | null;
  priority_escalate?: boolean | null;
  priority_set_at?: string | null;
  next_due_at?: string | null;
  days_overdue?: number | null;
  last_conversation_at?: string | null;
  days_since_conversation?: number | null;
  last_missed_at?: string | null;
  days_untouched?: number | null;
  tries?: number | null;
  deal_open?: boolean | null;
  escalated?: boolean | null;
}

// ---- Priority ------------------------------------------------------------------

export type Priority = 'critical' | 'hot' | 'attention' | 'nurture' | 'parked';
export type PrioritySource = 'auto' | 'manual' | 'escalated';

export const PRIORITIES: { key: Priority; label: string; color: string; rank: number }[] = [
  { key: 'critical', label: 'Critical', color: '#C92A2A', rank: 1 },
  { key: 'hot', label: 'Hot', color: '#E8590C', rank: 2 },
  { key: 'attention', label: 'Attention', color: '#D9930D', rank: 3 },
  { key: 'nurture', label: 'Nurture', color: '#0091AE', rank: 4 },
  { key: 'parked', label: 'Parked', color: '#8A9BAD', rank: 5 },
];

export const PRIORITY_LABEL = Object.fromEntries(PRIORITIES.map((p) => [p.key, p.label])) as Record<Priority, string>;
export const isPriority = (v: string | null | undefined): v is Priority => PRIORITIES.some((p) => p.key === v);

/** v_priority: every v_pipeline column plus the priority columns. */
export type PriorityRow = PipelineRow & {
  priority: Priority | null;
  priority_rank: number | null;
  priority_reason: string | null;
  priority_source: PrioritySource | null;
};

/** set_priority(payload). priority null = back to automatic. */
export interface SetPriorityPayload {
  lead_name: string;
  priority: Priority | null;
  escalate?: boolean;
}

/** set_lead_read(payload): only the keys present change. */
export interface LeadReadPayload {
  lead_name: string;
  my_score10?: number | null;
  my_note?: string | null;
  brand?: string | null;
  hubspot_record_id?: string | null;
}

/** set_lead_read / get_lead result. */
export interface LeadRead {
  my_score10: number | null;
  my_note: string | null;
  brand: string | null;
  score10: number | null;
  my_updated_at: string | null;
}

// ---- Brands -------------------------------------------------------------------

export const BRAND_EU = 'Online Essentials EU';
export const BRAND_CYLEX = 'Cylex NL';
/** Older values that mean Online Essentials EU. */
export const LEGACY_EU_BRANDS = ['Telenet', 'OE Belgium'];
/** Filter value for leads without a brand. */
export const NO_BRAND = '__none__';

export function displayBrand(b: string | null | undefined): string | null {
  if (!b || !b.trim()) return null;
  return LEGACY_EU_BRANDS.some((x) => x.toLowerCase() === b.trim().toLowerCase()) ? BRAND_EU : b.trim();
}

/** Raw database values a brand filter must match. */
export function brandValues(b: string): string[] {
  return b === BRAND_EU ? [BRAND_EU, ...LEGACY_EU_BRANDS] : [b];
}

/** EU and Cylex first, then the rest alphabetically; legacy names folded into EU. */
export function orderBrands(list: (string | null | undefined)[]): string[] {
  const set = new Set<string>([BRAND_EU, BRAND_CYLEX]);
  const rest = [...new Set(list.map(displayBrand).filter((b): b is string => !!b && !set.has(b)))].sort((a, b) =>
    a.localeCompare(b, 'nl'),
  );
  return [BRAND_EU, BRAND_CYLEX, ...rest];
}

// ---- Quick lists ----------------------------------------------------------------

export type QuickList = 'hot' | 'money' | 'due' | 'cold' | 'picks';

export const QUICK_LISTS: { key: QuickList; label: string; empty: string }[] = [
  {
    key: 'hot',
    label: 'Hot list',
    empty: 'No hot leads right now: leads scoring 7 or more that are open and not called today show up here.',
  },
  {
    key: 'money',
    label: 'Money this week',
    empty: 'No deals expected to close this week: set an expected close date or a next step on an opportunity.',
  },
  {
    key: 'due',
    label: 'Due today',
    empty: 'Nothing due today: follow-ups and opportunity next steps dated up to today show up here.',
  },
  {
    key: 'cold',
    label: 'Going cold',
    empty: 'Nothing going cold: opportunities untouched for 7 days and follow-ups more than 2 days overdue show up here.',
  },
  {
    key: 'picks',
    label: 'My picks',
    empty: 'No picks yet: give a lead your own score under Your read in the lead drawer.',
  },
];

export interface DailyRow {
  day: string;
  brand: string | null;
  dials: number;
  connects: number;
  mails_sent: number;
  voicemails: number;
  no_answers: number;
  not_interested: number;
  follow_ups: number;
  leads_worked: number;
  talk_seconds: number;
}

export interface DealsDailyRow {
  day: string;
  brand: string | null;
  /** Deal rows. Not "sales": use `sales` for that. */
  deals: number;
  commission_eur: number;
  /** Products sold, quantities counted (2× Listings Basic = 2 sales). */
  sales: number;
  value_eur: number;
}

// ---- Labels ----------------------------------------------------------------

export const STAGES: Stage[] = ['new', 'attempted', 'follow_up', 'opportunity', 'won', 'lost', 'discarded'];

export const STAGE_LABEL: Record<Stage, string> = {
  new: 'New',
  attempted: 'Attempted',
  follow_up: 'Follow-up',
  opportunity: 'Opportunity',
  won: 'Won',
  lost: 'Lost',
  discarded: 'Discarded',
};

export const OUTCOME_LABEL: Record<Outcome, string> = {
  voicemail: 'Voicemail',
  no_answer: 'No answer',
  busy: 'Busy',
  generic_callback: 'Callback',
  personal_callback: 'Personal callback',
  not_interested: 'Not interested',
  successful_sale: 'Sale',
  transfer_customer: 'Transferred to customer',
  number_out_of_service: 'Number out of service',
};

export function outcomeLabel(outcome: string | null, text?: string | null): string {
  if (outcome && outcome in OUTCOME_LABEL) return OUTCOME_LABEL[outcome as Outcome];
  return text || outcome || '–';
}

export const GOAL_METRICS: { key: GoalMetric; label: string; money?: boolean }[] = [
  { key: 'dials', label: 'Dials' },
  { key: 'connects', label: 'Conversations' },
  { key: 'mails_sent', label: 'Mails sent' },
  { key: 'follow_ups', label: 'Follow-ups' },
  { key: 'deals', label: 'Sales (products)' },
  { key: 'commission_eur', label: 'Earned commission (€)', money: true },
];

export const GOAL_PERIODS: { key: GoalPeriod; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
];

/** Outcomes that mean a person actually answered. */
export const CONVERSATION_OUTCOMES: Outcome[] = [
  'generic_callback',
  'personal_callback',
  'not_interested',
  'successful_sale',
  'transfer_customer',
];

// ---- Daily briefing (get_day_briefing) ---------------------------------------------

export type AgendaStatus = 'open' | 'overdue' | 'no_answer' | 'talked' | 'moved' | 'deal' | 'won' | 'lost';

export interface BriefingDone {
  calls: number;
  talk_seconds: number;
  conversations: number;
  follow_ups: number;
  mails_sent: number;
  no_answer: number;
  not_interested: number;
  opportunities: number;
  leads_touched: number;
  /** Product units sold. */
  sales: number;
  commission_eur: number;
  value_eur: number;
}

export interface BriefingContact {
  lead_name: string;
  lead_key: string;
  phone: string | null;
  hubspot_record_id: string | null;
  priority: Priority | null;
  potential_eur: number | null;
}

export interface AgendaItem extends BriefingContact {
  item: 'callback' | 'next_step';
  due_at: string;
  planned_at: string | null;
  /** Planned that morning for later that day. */
  planned_same_day: boolean;
  plan_note: string | null;
  planned_as: string | null;
  status: AgendaStatus;
  /** talked, moved, deal, won or lost. */
  done: boolean;
  result_text: string | null;
  result_at: string | null;
  moved_to: string | null;
  /** Voicemail / no answer since planned. */
  misses: number;
}

export interface TomorrowItem extends BriefingContact {
  due_at: string;
  item: 'callback' | 'next_step';
  note: string | null;
}

export interface AttentionItem extends BriefingContact {
  reason: string;
  misses: number;
  last_conversation_at: string | null;
}

export interface CallFirstItem extends BriefingContact {
  reason: string;
  score10: number | null;
}

export interface MoneyDeal {
  lead_name: string;
  stage: OppStage;
  probability: number;
  products: string | null;
  commission_eur: number;
  weighted_eur: number;
  expected_close: string | null;
  next_step: string | null;
  next_step_at: string | null;
  phone: string | null;
  hubspot_record_id: string | null;
  lead_key?: string;
}

export interface DailyGoals {
  day: string;
  calls: number | null;
  follow_ups: number | null;
  opportunities: number | null;
  sales: number | null;
  commission_eur: number | null;
  focus: string | null;
}

export interface Briefing {
  day: string;
  next_day: string;
  generated_at: string;
  done: BriefingDone;
  sales_items: { lead_name: string; product: string; qty: number; commission_eur: number }[];
  agenda: AgendaItem[];
  tomorrow: TomorrowItem[];
  attention: AttentionItem[];
  call_first: CallFirstItem[];
  money: { count: number; commission_eur: number; weighted_eur: number; deals: MoneyDeal[] };
  goals: DailyGoals | null;
  suggested_goals: { calls: number; follow_ups: number; opportunities: number; sales: number };
}

/** set_daily_goals(payload): only keys present change. */
export type DailyGoalsPayload = Partial<Omit<DailyGoals, 'day'>> & { day?: string };

// ---- Sales (Update 7) ------------------------------------------------------------------

/** A product line of a sale; price and commission are line totals. */
export interface SaleLine {
  id: string;
  group: string | null;
  tier: string;
  qty: number;
  price_eur: number;
  commission_eur: number;
  note: string | null;
  product_id?: string | null;
  client_id?: string | null;
}

/** v_sales row (one per sale). */
export interface VSalesRow {
  sale_id: string;
  lead_name: string;
  lead_key: string;
  hubspot_record_id: string | null;
  brand: string | null;
  won_at: string;
  sales: number;
  value_eur: number;
  commission_eur: number;
  opportunity_id: string | null;
  lines: SaleLine[];
}

/**
 * A sale as the dashboard shows it: deals grouped by their sale id (client_id
 * without the trailing ":n"), or a single older deal without a client_id.
 */
export interface Sale extends VSalesRow {
  /** True for an older deal without client_id: one line, edited by deal id. */
  legacy: boolean;
}

/** update_deal(payload): per-unit prices; stored as line totals. */
export interface UpdateDealPayload {
  id: string;
  tier?: string;
  group?: string | null;
  qty?: number;
  unit_price_eur?: number;
  unit_commission_eur?: number;
  won_at?: string;
  note?: string | null;
}

/** add_sale_line line (per unit). */
export interface NewSaleLine {
  tier: string;
  group?: string | null;
  qty?: number;
  unit_price_eur: number;
  unit_commission_eur?: number;
  product_id?: string | null;
}

export interface DeleteSaleResult {
  removed_lines: number;
  commission_removed_eur: number;
  lead_still_won: boolean;
}

export interface DeleteOpportunityResult {
  removed: boolean;
  lead_has_sale: boolean;
}

/** Commission rule: 15 % of a year's revenue = monthly price × 12 × 0.15 (per unit). */
export function ruleCommission(unitPrice: number): number {
  return Math.round(unitPrice * 12 * 0.15 * 100) / 100;
}

// ---- Commissions (shareable report, Update 8) -------------------------------------------

export type CommissionStatus = 'confirmed' | 'in_progress' | 'pending' | 'cancelled';

export const COMMISSION_STATUSES: CommissionStatus[] = ['confirmed', 'in_progress', 'pending', 'cancelled'];

export const COMMISSION_STATUS_LABEL: Record<CommissionStatus, string> = {
  confirmed: 'Confirmed',
  in_progress: 'In progress',
  pending: 'Pending',
  cancelled: 'Cancelled',
};

export interface CommissionItem {
  /** null = date not recorded in the old sheet. */
  date: string | null;
  customer: string;
  product: string;
  qty: number;
  commission_eur: number;
  phone: string | null;
  hubspot_record_id: string | null;
  status: CommissionStatus;
  sale_id: string;
}

export interface CommissionMonth {
  /** First day of the month, "2026-11-01". */
  month: string;
  total_eur: number;
  confirmed_eur: number;
  open_eur: number;
  cancelled_eur: number;
  sales: number;
  items: CommissionItem[];
}

export interface CommissionReport {
  title: string;
  generated_at: string;
  /** Newest first. */
  months: CommissionMonth[];
}

export type CommissionReportError = 'wrong_password' | 'locked' | 'password_required';

export interface CommissionShareState {
  title: string;
  enabled: boolean;
  updated_at: string;
}

// ---- Calendar (Update 10) -----------------------------------------------------------------

/** 'reminder' items are added in the dashboard from the ⚑ Needs attention reminders. */
export type CalendarKind = 'callback' | 'next_step' | 'close' | 'sale' | 'reminder';

export const CALENDAR_KINDS: CalendarKind[] = ['callback', 'next_step', 'close', 'sale', 'reminder'];

export const CALENDAR_KIND_LABEL: Record<CalendarKind, string> = {
  callback: 'Callback',
  next_step: 'Deal next step',
  close: 'Expected close',
  sale: 'Sale',
  reminder: 'Herinnering',
};

export type CalendarStatus = 'planned' | 'overdue' | 'done' | 'confirmed' | 'in_progress' | 'pending' | 'cancelled';

export interface CalendarItem {
  kind: CalendarKind;
  /** Timestamp. */
  at: string;
  /** Its day in Europe/Amsterdam, "2026-12-14". */
  day: string;
  /** True for 'close' (expected closing day). */
  all_day: boolean;
  lead_name: string;
  lead_key: string;
  /** Callback note, next step, or products of the deal or sale. */
  title: string;
  status: CalendarStatus;
  commission_eur: number | null;
  weighted_eur: number | null;
  stage: string | null;
  probability: number | null;
  phone: string | null;
  hubspot_record_id: string | null;
  brand: string | null;
  sale_id: string | null;
}

// ---- Important notes (Update 11) ----------------------------------------------------

/** v_important_notes: one row per lead with an open important note. */
export interface ImportantNote {
  lead_key: string;
  lead_name: string;
  hubspot_record_id: string | null;
  /** The logged event that carries the note. */
  client_id: string;
  note: string;
  /** When it was logged. */
  noted_at: string;
}

// ---- Needs attention (Update 12) --------------------------------------------------------

/**
 * get_attention(): flagged leads (⚑), soonest reminder first (none last), then priority.
 * (Called NeedsAttentionItem here: AttentionItem is the briefing's attention list.)
 */
export interface NeedsAttentionItem {
  lead_name: string;
  lead_key: string;
  hubspot_record_id: string | null;
  reason: string | null;
  /** The user's own reminder. */
  remind_at: string | null;
  added_at: string;
  priority: Priority | null;
  priority_reason: string | null;
  score10: number | null;
  phone: string | null;
  brand: string | null;
  attempts: number | null;
  logs: number | null;
  last_activity_at: string | null;
  last_outcome_text: string | null;
  last_reason_text: string | null;
  last_note: string | null;
  next_follow_up_at: string | null;
  stage: string | null;
  opportunity_stage: string | null;
  opportunity_next_step: string | null;
  opportunity_next_step_at: string | null;
  important_note: string | null;
  important_at: string | null;
}

/** set_attention(...) arguments. */
export interface SetAttentionArgs {
  p_lead_name: string;
  /** false = take it off the list. */
  p_on?: boolean;
  p_hubspot_record_id?: string | null;
  /** ISO timestamp, or null to clear (with p_set_remind). */
  p_remind_at?: string | null;
  /** true = set / move / clear the reminder. */
  p_set_remind?: boolean;
  p_reason?: string | null;
}

// ---- Daily performance (Update 14) -------------------------------------------------------

export type WorkCategory = 'calls' | 'sales' | 'admin' | 'tooling' | 'training' | 'meeting' | 'other';

export const WORK_CATEGORIES: { key: WorkCategory; label: string }[] = [
  { key: 'calls', label: 'Calls' },
  { key: 'sales', label: 'Sales' },
  { key: 'admin', label: 'Admin' },
  { key: 'tooling', label: 'Tooling' },
  { key: 'training', label: 'Training' },
  { key: 'meeting', label: 'Meeting' },
  { key: 'other', label: 'Other' },
];

/** A work_log row as get_daily_performance returns it. */
export interface WorkItem {
  id: string;
  title: string;
  details: string | null;
  category: WorkCategory;
  minutes: number | null;
  link: string | null;
  sort: number;
  created_at: string;
}

/** Fields of work_log written by the dashboard (owner and day are not part of an edit). */
export interface WorkItemInput {
  title: string;
  details: string | null;
  category: WorkCategory;
  minutes: number | null;
  link: string | null;
}

/** get_daily_performance(p_day). */
export interface DailyPerformance {
  day: string;
  briefing: Briefing;
  goals: DailyGoals | null;
  first_call_at: string | null;
  last_call_at: string | null;
  hours: { hour: number; calls: number }[];
  outcomes: { outcome: string; label: string; count: number }[];
  summary: string | null;
  work: WorkItem[];
  work_minutes: number;
}

/** get_work_days(p_from, p_to): one row per day with activity, newest first. */
export interface WorkDay {
  day: string;
  calls: number;
  sales: number;
  commission_eur: number;
  work_items: number;
  work_minutes: number;
  has_summary: boolean;
}

// ---- Needs follow-up (Update 15) -------------------------------------------------------

/** get_follow_up_gaps() / v_follow_up_gaps: spoken-to leads with no visible follow-up. */
export interface FollowUpGap {
  lead_key: string;
  name: string;
  hubspot_record_id: string | null;
  phone: string | null;
  brand: string | null;
  stage: string | null;
  priority: Priority | null;
  priority_rank: number | null;
  score10: number | null;
  deal_open: boolean;
  opportunity_stage: string | null;
  opportunity_commission_eur: number | null;
  /** When you last actually spoke (callback booked / deal). */
  last_conversation_at: string;
  /** null = a deal event. */
  last_conversation_outcome: 'generic_callback' | 'personal_callback' | null;
  /** Last voicemail / no answer / busy. */
  last_missed_at: string | null;
  last_activity_at: string | null;
  last_outcome: string | null;
  last_outcome_text: string | null;
  last_note: string | null;
  next_follow_up_at: string | null;
  opportunity_next_step_at: string | null;
  /** Calls since that conversation. */
  tries_since: number;
  days_since_conversation: number;
  /** e.g. "Not reached since your callback · 2 attempts". */
  gap_reason: string;
}

// ---- Shared performance report (Update 16) ----------------------------------------------

export interface PerfDay {
  day: string;
  numbers: {
    calls: number; talk_seconds: number; conversations: number; follow_ups: number; no_contact: number;
    not_interested: number; leads_touched: number; first_call_at: string | null; last_activity_at: string | null;
  };
  hours: { hour: number; calls: number }[];
  outcomes: { label: string; count: number }[];
  opportunities: { customer: string; stage: string; probability: number | null; products: string | null; potential_commission_eur: number | null }[];
  sales: { customer: string; product: string; qty: number; commission_eur: number }[];
  goals: { calls: number | null; follow_ups: number | null; opportunities: number | null; sales: number | null; commission_eur: number | null; focus: string | null } | null;
  work: { title: string; details: string | null; category: WorkCategory; minutes: number | null; link: string | null }[];
  summary: string | null;
}

export interface PerfMonthDay {
  day: string; calls: number; talk_seconds: number; conversations: number; follow_ups: number; opportunities: number;
  sales: number; commission_eur: number; work_items: number; work_minutes: number; has_summary: boolean;
}

export interface PerfMonth {
  month: string;
  days: PerfMonthDay[];
  totals: { working_days: number; calls: number; talk_seconds: number; conversations: number; follow_ups: number; opportunities: number; sales: number; commission_eur: number; work_items: number; work_minutes: number };
  averages: { calls_per_day: number | null; talk_minutes_per_day: number | null; conversations_per_day: number | null; follow_ups_per_day: number | null; conversation_rate_pct: number | null; sales_per_week: number | null };
  best_day: { day: string; calls: number } | null;
}

/** get_performance_report(p_password, p_day, p_month). */
export interface PerformanceReport {
  title: string;
  generated_at: string;
  /** 'YYYY-MM-01', newest first. */
  months: string[];
  day: PerfDay | null;
  month: PerfMonth | null;
}

// ---- Mails to send (Update 17) -----------------------------------------------------------

export interface MailItem {
  id: string;
  lead_name: string;
  lead_key: string;
  hubspot_record_id: string | null;
  email: string | null;
  phone: string | null;
  brand: string | null;
  /** "Generic callback", "Personal callback", "Successful sale", "Added by hand". */
  context: string | null;
  /** The note typed with that callback / sale. */
  note: string | null;
  queued_at: string;
  days_waiting: number;
  next_follow_up_at: string | null;
  last_outcome_text: string | null;
  /** Up to 3 recent call notes. */
  recent_notes: { at: string; outcome: string | null; note: string }[];
  /** Update 23: names for the Athena / Claude prompts (may be empty). */
  first_name?: string | null;
  business_name?: string | null;
  website?: string | null;
  locality?: string | null;
}

export interface MailQueue {
  /** Oldest first. */
  open: MailItem[];
  sent_today: number;
}

export type MailKind = 'callback' | 'sale' | 'other';

// ---- Schedule a callback (Update 18) ----------------------------------------------------

export type FollowUpType = 'generic_callback' | 'personal_callback';

/** get_upcoming(p_days): one item per lead, the earliest due callback or deal next step. */
export interface UpcomingItem {
  key: string;
  lead_name: string;
  lead_key: string;
  kind: 'callback' | 'next_step';
  due_at: string;
  overdue: boolean;
  note: string | null;
  phone: string | null;
  brand: string | null;
  hubspot_record_id: string | null;
  potential_eur: number | null;
  outcome: string | null;
  important_note: string | null;
  important_at: string | null;
}

/** Lead search result for planning from the calendar. */
export interface LeadPick {
  name: string;
  lead_key: string;
  hubspot_record_id: string | null;
  last_note: string | null;
  last_outcome_text: string | null;
  brand: string | null;
}

// ---- Colleagues (Update 19) ---------------------------------------------------------------

export interface MyProfile {
  display_name: string | null;
  must_change_password: boolean;
  email: string | null;
}

// ---- Emails sent per lead (Update 20) ------------------------------------------------------

/** v_lead_mails: one row per lead that got at least one email. Leads without a row have 0. */
export interface LeadMails {
  lead_key: string;
  mails_sent: number;
  last_mail_at: string | null;
  from_call_notes: number;
  from_mail_list: number;
  from_mailbox: number;
}

// ---- Total extra work and To-dos (Update 21) -------------------------------------------------

export type ProjectInitiative = 'assigned' | 'own';
export type ProjectStatus = 'done' | 'live' | 'in_progress';
export const HOURS_BASES = ['AI estimate', 'Tracked', 'Own estimate'] as const;
export interface ProjectHighlight { value: string; label: string }
export interface ProjectBreakdown { label: string; hours: number }

/** One project as get_extra_work returns it. */
export interface WorkProjectView {
  id: string;
  title: string;
  subtitle: string | null;
  category: string;
  initiative: ProjectInitiative;
  period_start: string | null;
  period_end: string | null;
  hours: number | null;
  hours_low: number | null;
  hours_high: number | null;
  hours_basis: string;
  hours_note: string | null;
  summary: string | null;
  highlights: ProjectHighlight[];
  breakdown: ProjectBreakdown[];
  status: ProjectStatus;
  has_report: boolean;
  cover_path: string | null;
}

/** get_extra_work(p_password). */
export interface ExtraWork {
  title: string;
  generated_at: string;
  totals: { project_hours: number; log_hours: number; projects: number };
  daily_log: { month: string; category: string; items: number; minutes: number }[];
  projects: WorkProjectView[];
}

/** A row of work_projects as the owner edits it. */
export interface WorkProjectRow extends Omit<WorkProjectView, 'has_report'> {
  report_prefix: string | null;
  report_entry: string | null;
  visible_to_manager: boolean;
  sort: number;
}

export type ShareError = 'wrong_password' | 'locked' | 'password_required';

export interface TodoItem {
  text: string;
  tag: string | null;
  category: string | null;
  lead: string | null;
  added: string;
  done?: string;
}
export interface TodoList {
  key: string;
  name: string;
  visible_to_manager: boolean;
  open: TodoItem[];
  finished: TodoItem[];
}
/** get_shared_todos(p_password). */
export interface SharedTodos {
  title: string;
  generated_at: string;
  lists: TodoList[];
  categories: { month: string; category: string; finished: number }[];
  mails_sent: { month: string; mails: number }[];
}

/** To-do categories, each with its own colour (light and dark friendly mid tones). */
export const TODO_CATEGORIES: { name: string; color: string }[] = [
  { name: 'Leads & follow-ups', color: '#2f80c2' },
  { name: 'Meetings', color: '#8a5cd1' },
  { name: 'Emails', color: '#1f9d8b' },
  { name: 'Writing & documents', color: '#c27a1f' },
  { name: 'Tooling & automation', color: '#d0507a' },
  { name: 'Planning, admin & learning', color: '#5b8c2a' },
  { name: 'Other', color: '#7d8590' },
];
export const todoColor = (c: string | null | undefined) =>
  TODO_CATEGORIES.find((x) => x.name.toLowerCase() === (c ?? '').toLowerCase())?.color ?? '#7d8590';

// ---- Close the day, hours worked (Update 23) ----------------------------------------------

/** A work_log row with its review fields, as the Close-the-day card reads it. */
export interface WorkLine {
  id: string;
  day: string;
  title: string;
  details: string | null;
  category: WorkCategory;
  minutes: number | null;
  sort: number;
  created_at: string;
  status: 'draft' | 'approved';
  source: 'manual' | 'ai';
  /** 'AI estimate', or null when the minutes are Nathan's own number. */
  minutes_basis: string | null;
}

/** The work_days fields the Close-the-day card edits. */
export interface WorkDayDraft {
  summary: string | null;
  summary_draft: string | null;
  draft_at: string | null;
  notes: string | null;
}

export type WorkHoursBasis = 'standard day (8 h)' | 'first to last activity, minus 30 min break' | 'weekend: first to last activity';

export interface WorkHoursDay {
  day: string;
  first_at: string;
  last_at: string;
  span_h: number;
  hours: number;
  extra_h: number;
  basis: WorkHoursBasis | string;
  weekend: boolean;
}

export interface WorkHours {
  days: WorkHoursDay[];
  total_hours: number;
  extra_hours: number;
  days_worked: number;
}
