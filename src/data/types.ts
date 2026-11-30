/** Types mirroring the Supabase schema. The schema is owned elsewhere: do not change it here. */

export type EventKind = 'call_start' | 'call_end' | 'outcome';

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

export type Stage = 'new' | 'attempted' | 'follow_up' | 'lost' | 'won' | 'discarded';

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
  commission_eur: number;
  active: boolean;
  owner: string;
}

export interface DealRow {
  id: string;
  lead_name: string | null;
  lead_key: string | null;
  hubspot_record_id: string | null;
  brand: string | null;
  product_id: string | null;
  commission_eur: number;
  won_at: string;
  note: string | null;
  owner: string;
}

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
}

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
  deals: number;
  commission_eur: number;
}

// ---- Labels ----------------------------------------------------------------

export const STAGES: Stage[] = ['new', 'attempted', 'follow_up', 'won', 'lost', 'discarded'];

export const STAGE_LABEL: Record<Stage, string> = {
  new: 'New',
  attempted: 'Attempted',
  follow_up: 'Follow-up',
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
  { key: 'deals', label: 'Deals' },
  { key: 'commission_eur', label: 'Commission (€)', money: true },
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
