export type TaskStatus = 'pending' | 'in_progress' | 'completed';
export type TaskPriority = 'high' | 'medium' | 'low';
export type TaskCategory = 'analysis' | 'execution' | 'research' | 'risk' | 'general';

export type LinkedModuleKey =
  | 'market'
  | 'backtester'
  | 'sentinels'
  | 'bot_lab'
  | 'training_studio'
  | 'portfolio'
  | 'on_chain'
  | 'sentiment'
  | 'wallhunter';

export type LiveJobSource = 'ml_training' | 'backtest' | 'trade_monitor' | 'trading_bot';
export type LiveJobStatus = 'running' | 'pending' | 'paused' | 'completed' | 'failed' | 'active';

export interface TraderTask {
  id: number;
  title: string;
  notes: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  category: TaskCategory;
  linked_symbol: string | null;
  linked_view: LinkedModuleKey | null;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface TraderTaskCreatePayload {
  title: string;
  notes?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  category?: TaskCategory;
  linked_symbol?: string | null;
  linked_view?: LinkedModuleKey | null;
  due_at?: string | null;
}

export interface TraderTaskUpdatePayload {
  title?: string;
  notes?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  category?: TaskCategory;
  linked_symbol?: string | null;
  linked_view?: LinkedModuleKey | null;
  due_at?: string | null;
}

export interface LiveSystemJob {
  job_key: string;
  source: LiveJobSource;
  ref_id: string;
  title: string;
  subtitle: string;
  symbol: string | null;
  market_type: string | null;
  status: LiveJobStatus;
  progress: number | null;
  metrics: Record<string, any>;
  can_pause: boolean;
  can_resume: boolean;
  can_cancel: boolean;
  target_path: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface TaskCommandSummary {
  total_missions: number;
  pending_missions: number;
  in_progress_missions: number;
  completed_missions: number;
  overdue_missions: number;
  completion_rate: number;
  running_jobs_count: number;
  active_bots_count: number;
  active_monitors_count: number;
}

export interface TaskCommandQuota {
  plan_tier: string;
  display_name: string;
  active_missions: number;
  max_active_missions: number | null;
}

export interface TaskCommandOverview {
  missions: TraderTask[];
  live_jobs: LiveSystemJob[];
  summary: TaskCommandSummary;
  quota: TaskCommandQuota;
}
