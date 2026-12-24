/** Shapes returned by the API. `null` always means unknown, never zero. */
export type VerdictName = 'switch' | 'keep' | 'insufficient'
export type Rule = 'plain' | 'pooled'
export interface Estimate { method: Rule; mean: number; sd: number; low: number; high: number; verdict: VerdictName }
export interface Note { code: string; title: string; text: string }
export interface Settings {
  evidence_id: number; incumbent_run: string; challenger_run: string; incumbent_by_task: Record<string, string>
  task_floor: number; overall_floor: number; monthly_requests: number; shares: Record<string, number> | null
  prices: Record<string, { input_per_million: number | null; output_per_million: number | null } | null> // by run
  cost_basis: Record<string, 'logged' | 'price'> // by run
  challenger_price_multiple: number; label_price: number | null; error_cost: number; incumbent_graded: boolean; planned_labels: number | null
  months: number; challenger_outage: number; challenger_retry_rate: number; use_history: boolean; history_id: number | null
}
export interface TaskResult {
  task: string; verdict: VerdictName; reason: string; reason_title: string; why: string; change: string; notes: Note[]; share: number; incumbent: string
  counts: { n: number; attempted: number; better: number; worse: number; incumbent_failed: number; challenger_failed: number; missing: number; unparsed_incumbent: number; unparsed_challenger: number; incumbent_calls: number; challenger_calls: number; sum_diff: number; sum_abs: number }
  used: Estimate | null; plain: Estimate | null; pooled: Estimate | null; prior: { mean: number; sd: number } | null
  cost: { incumbent: number | null; challenger: number | null; saving: number | null; basis: { incumbent: string; challenger: string } }; recurring: number | null; monthly: number | null
}
export interface Economics {
  monthly_cost_now: number | null; monthly_net: number | null; monthly_net_low: number | null; monthly_net_high: number | null; upfront: number | null; labels: number; unshared_calls: number; months: number
  net_over_period: number | null; break_even_requests: number | null; never_pays_back: boolean; extra_errors_per_month: number; extra_errors_per_month_cautious: number; missed_undecided: number | null; missed_rejected: number | null
}
export interface SensitivityEnd { label: string; net: number | null; monthly_net: number | null; switched: number }
export interface PriceInfo { model: string; logged: boolean; choice: 'logged' | 'price' | null; input: number | null; output: number | null; basis: string; as_of: string | null; source: string | null; stale: boolean }
export interface Result {
  engine_version: string; input_sha256?: string; mix: Record<string, number>; headline: string; verdict: VerdictName; challenger: { name: string; provider: string | null; checkpoint: string | null; run_date: string | null }; incumbents: string[]
  evidence: { id: number; filename: string; sha256: string; synthetic: boolean; source: string | null }; prior: { id: number | null; sha256: string | null; message: string }
  policy: { task_floor: number; overall_floor: number }; tasks: TaskResult[]; notes: Note[]
  overall: { quality_change: number; quality_change_low: number; limit: number; over_limit: boolean; switched_share: number }
  economics: Economics; sensitivity: { input: string; low: SensitivityEnd; high: SensitivityEnd }[]; prices: Record<string, PriceInfo>; settings: Settings
}
export interface RunInfo { run: string; model: string; lineage: string | null; provider: string | null; checkpoint: string | null; run_date: string | null; rows: number; with_tokens: number; with_cost: number }
export interface EvidenceSummary { id: number; created: string; filename: string; rows: number; synthetic: boolean; source: string | null; licence: string | null; tasks: string[]; runs: RunInfo[]; warnings: number }
export interface EvidenceFull { id: number; filename: string; rows: number; sha256: string; report: { tasks: string[]; task_versions?: Record<string, string>; runs: RunInfo[]; items: number; warnings: { code: string; message: string; run?: string; task?: string }[]; cells: { run: string; task: string; rows: number; failed: number; unparsed: number; missing: number }[] } }
export interface PriorInfo { id: number; evidence_id: number; usable: boolean; body: { tasks: string[]; task_versions?: (string | null)[]; known_models: number; source: string }; validation: { checked: boolean; reason?: string; pooled_loss?: number; plain_loss?: number; families_held_out?: string[]; families_unknown?: string[]; tasks_left_out?: string[]; tasks_unidentified?: string[]; labels_per_task?: number[]; support?: Record<string, { fit: number; probe: number; judge: number }> } }
export interface PlanStep { extra_labels: number; chance_quality: number; chance_switch: number; chance_keep: number; chance_unsettled: number; spend: number | null; break_even_requests: number | null; never_pays_back: boolean; gain_per_request: number | null; expected_net: number | null }
export interface PlanTask { task: string; verdict: VerdictName; reason: string; reason_title: string; now: number; share: number; steps: PlanStep[] | null; message: string | null }
export interface Plan { tasks: PlanTask[]; label_price: number | null; months: number }
export interface DecisionSummary { id: number; created: string; headline: string; filename: string; synthetic: boolean; verdicts: VerdictName[] }
export interface CaseInfo { id: string; task: string; about: string; cost_now: number; cost_new: number; label_price: number }
export interface RoundSettings { tolerance: number; monthly_requests: number; budget: 64 | 128 | 256 | 512 }
export interface Look { n: number; mean: number; low: number; high: number }
export interface Round {
  id: string; committed: boolean; case: CaseInfo; settings: RoundSettings; spent: number; remaining: number; better: number; worse: number; same: number; answers: string; trail: Look[]
  // present only after committing
  choice?: VerdictName; true_gap?: number; safe?: boolean; calls?: Record<'you' | Rule, VerdictName>; outcomes?: Record<'you' | Rule, Outcome>
  rule_trail?: { n: number; plain: Estimate; pooled: Estimate }[]; monthly_saving?: number; testing_cost?: number; extra_errors_per_month?: number
}
export type Outcome = 'good_switch' | 'harmful_switch' | 'good_keep' | 'missed_saving' | 'avoided_harm' | 'held_back'
export type Row = Record<string, string | number | null>
export interface Research {
  tables: Record<string, { file: string; sha256: string; status: string; rows: Row[] }>; models: { name: string; lineage: string; role: string }[]
  phase1b: Record<string, number | string | boolean>; protocol_sha256: string; caution: Record<string, number>; attribution: string
}
export interface Problem { code: string; message: string; row: number | null }
export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly problems: Problem[] = [], readonly total = 0) { super(message) }
}
export interface Client {
  demo: boolean
  evidence(): Promise<EvidenceSummary[]>
  evidenceOne(id: number): Promise<EvidenceFull>
  loadExample(): Promise<{ evidence_id: number }>
  importFile(file: File, source: string, licence: string): Promise<EvidenceFull>
  priors(): Promise<PriorInfo[]>
  registerPrior(id: number): Promise<PriorInfo>
  evaluate(s: Settings, signal?: AbortSignal): Promise<Result>
  plan(s: Settings, signal?: AbortSignal): Promise<Plan>
  /** `sha` is the fingerprint of the answer on screen. The server refuses to save a different one. */
  save(s: Settings, sha: string): Promise<{ id: number }>
  decisions(): Promise<DecisionSummary[]>
  recordUrl(id: number, format: 'md' | 'csv' | 'json'): string
  exampleUrl: string
  research(): Promise<Research>
  cases(): Promise<CaseInfo[]>
  start(id: string, s: RoundSettings): Promise<Round>
  probe(id: string, labels: number): Promise<Round>
  commit(id: string, choice: VerdictName): Promise<Round>
}
