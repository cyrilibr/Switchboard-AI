export type TaskId = 'writing' | 'learning' | 'math' | 'coding' | 'research' | 'data' | 'documents' | 'slides' | 'vision' | 'summarize' | 'translate'
export type Priority = 'quality' | 'balanced' | 'economy'
export type Input = 'image' | 'pdf' | 'audio' | 'video'
export type Role = 'best' | 'balanced' | 'economy' | 'low' | 'middle' | 'high'

export interface Needs { inputs: Input[]; tools: boolean; open_weights: boolean; context: number; only_mine: boolean; app?: boolean }
export interface Stack { apps: string[]; models: string[] }
export interface Question { tasks: string[]; priority: Priority; needs: Needs; stack: Stack; give_up: number | null; tokens_in: number; tokens_out: number; benchmarks: Record<string, string> }

export interface Price { in: number | null; out: number | null; check: string; as_of: string; low?: number[]; tiers?: { over: number; in: number; out: number }[]; note?: string }
export interface Model {
  id: string; name: string; vendor: string; api_id: string; released: string; status: string; inputs: string[]; context: number | null; max_output: number | null
  tools: boolean; open_weights: boolean; knowledge: string | null; price: Price; evidence_note?: string; host_note?: string
}
/** `share`: scores from 0 to 1. `rating`: made from votes, only distances mean something. `cost`: what one unit of work cost in the same runs. */
export interface Benchmark { id: string; source: string; unit: 'share' | 'rating'; name: string; short: string; version: string; items: string; n?: number; cost?: string; give_up?: number; url: string; measures: string; limits: string; measured: number }
export interface Task { id: string; label: string; lead: string | null; support: string[]; strength: string; why: string }
export interface Score { model: string; benchmark: string; setting: string; score: number; se: number; run: string; source_name: string; headline: boolean; cost?: number; tokens?: number; votes?: number }
export interface Vendor { name: string; app: string; app_url: string; docs: string; prices: string }
export interface Source { id: string; name: string; url: string; licence: string; retrieved: string; used: string }
export interface Snapshot { schema: number; built: string; sources: Source[]; vendors: Record<string, Vendor>; models: Model[]; benchmarks: Benchmark[]; tasks: Task[]; scores: Score[] }

export interface Row { model: string; score: number; gap: number; close: boolean; cost: number | null }
export interface Pick { model: string; roles: Role[]; score: number | null; gap: number | null; close: boolean; cost: number | null }
export interface Step { model: string; give_up: number; cost: number }
export interface Stage {
  task: string; benchmark: string | null; excluded: Record<string, number>; eligible: number; unknown_price: number; give_up: number | null; measured: number; not_measured: string[]
  ranked: Row[]; steps: Step[]; picks: Pick[]; beyond_stack: boolean
}
export interface Advice { built: string; stages: Stage[]; one_model: string | null }
