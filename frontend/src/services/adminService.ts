import apiClient from './client';

export interface AdminOverviewData {
  users: {
    total: number;
    active: number;
    suspended: number;
    pro: number;
    free: number;
    online?: number;
  };
  bots: {
    total_active: number;
    standard: number;
    grid: number;
    lead_lag: number;
    arbitrage: number;
    forex: number;
  };
  infrastructure: {
    connected_exchanges: number;
    global_kill_switch: boolean;
    maintenance_mode: boolean;
    auto_archiver: boolean;
  };
  revenue: {
    total_collected_usd: number;
    estimated_mrr_usd: number;
    pending_payments?: number;
  };
}

export interface AdminUserItem {
  id: number;
  email: string;
  full_name: string | null;
  is_active: boolean;
  is_pro: boolean;
  is_superuser: boolean;
  is_email_verified: boolean;
  is_2fa_enabled: boolean;
  is_online?: boolean;
  last_seen_at?: string | null;
  plan_tier: string;
  subscription_status: string;
  subscription_provider: string;
  subscription_expires_at?: string | null;
  bot_count: number;
  active_bot_count: number;
  api_key_count: number;
  created_at: string | null;
}

export interface AdminBotItem {
  id: number;
  name: string;
  owner_id: number;
  owner_email: string;
  exchange: string;
  market: string;
  strategy: string;
  status: string;
  is_paper_trading: boolean;
  pnl: number;
}

export interface AdminAuditLogItem {
  id: number;
  admin_id: number | null;
  action: string;
  target_type: string;
  target_id: string | null;
  ip_address: string | null;
  details: Record<string, any>;
  created_at: string | null;
}

export interface AdminPaymentItem {
  id: number;
  user_id: number;
  user_email: string;
  user_name: string;
  provider: string;
  amount_usd: number;
  amount_bdt?: number | null;
  currency: string;
  plan_tier: string;
  billing_cycle: string;
  status: string;
  trx_id: string;
  sender_account: string;
  note: string;
  created_at: string | null;
}

export interface PlatformNoCodeConfig {
  bkash_number: string;
  nagad_number: string;
  rocket_number: string;
  binance_pay_id: string;
  pro_monthly_usd: number;
  pro_monthly_bdt: number;
  pro_yearly_usd: number;
  pro_yearly_bdt: number;
  usd_to_bdt_rate: number;
  support_url: string;
  announcement_active: boolean;
  announcement_message: string;
  announcement_type: 'info' | 'warning' | 'success';
}

export interface BackupCounts {
  users: number;
  api_keys: number;
  subscriptions: number;
  payments: number;
  bots: number;
  upload_files: number;
}

export interface BackupInspectionResult {
  valid: boolean;
  format: 'full_zip' | 'sql_gz' | 'sql';
  filename: string;
  file_size_bytes: number;
  created_at: string | null;
  alembic_revision: string | null;
  counts: BackupCounts;
  includes_uploads: boolean;
  includes_platform_config: boolean;
  encryption_key_status: 'matched' | 'mismatch' | 'unknown';
  warnings: string[];
}

export interface BackupRestoreResult {
  status: string;
  format: string;
  filename: string;
  restored_at: string;
  alembic_revision: string | null;
  counts: BackupCounts;
  platform_config_restored: boolean;
  encryption_key_status: 'matched' | 'mismatch' | 'unknown';
  safety_snapshot_created: boolean;
  warnings: string[];
}

export interface AdminPresenceSummary {
  online: number;
  offline: number;
  total: number;
  ttl_seconds: number;
}

export const adminService = {
  getOverview: async (): Promise<AdminOverviewData> => {
    const res = await apiClient.get('/admin/overview');
    return res.data;
  },
  getPresenceSummary: async (): Promise<AdminPresenceSummary> => {
    const res = await apiClient.get('/admin/users/presence-summary');
    return res.data;
  },
  listUsers: async (search?: string, presence?: 'all' | 'online' | 'offline'): Promise<AdminUserItem[]> => {
    const params: Record<string, string> = {};
    if (search) params.search = search;
    if (presence && presence !== 'all') params.presence = presence;
    const res = await apiClient.get('/admin/users', { params });
    return res.data;
  },
  updateUserStatus: async (userId: number, is_active: boolean, reason?: string) => {
    const res = await apiClient.patch(`/admin/users/${userId}/status`, { is_active, reason });
    return res.data;
  },
  updateUserPlan: async (userId: number, plan_tier: string, billing_cycle = 'monthly', reason?: string) => {
    const res = await apiClient.patch(`/admin/users/${userId}/plan`, { plan_tier, billing_cycle, reason });
    return res.data;
  },
  resetUser2fa: async (userId: number) => {
    const res = await apiClient.post(`/admin/users/${userId}/reset-2fa`);
    return res.data;
  },
  resetUserPassword: async (userId: number, new_password?: string): Promise<{ email: string; temporary_password: string }> => {
    const res = await apiClient.post(`/admin/users/${userId}/reset-password`, { new_password });
    return res.data;
  },
  extendUserSubscription: async (userId: number, days = 30, plan_tier = 'pro') => {
    const res = await apiClient.post(`/admin/users/${userId}/extend-subscription`, { days, plan_tier });
    return res.data;
  },
  listBots: async (activeOnly = false): Promise<AdminBotItem[]> => {
    const res = await apiClient.get('/admin/bots', { params: { active_only: activeOnly } });
    return res.data;
  },
  forceStopBot: async (botId: number) => {
    const res = await apiClient.post(`/admin/bots/${botId}/force-stop`);
    return res.data;
  },
  toggleMaintenance: async (active: boolean, message?: string) => {
    const res = await apiClient.post('/admin/maintenance', { active, message });
    return res.data;
  },
  toggleGlobalKillSwitch: async (active: boolean) => {
    const res = await apiClient.post('/system/kill-switch', { active });
    return res.data;
  },
  getAuditLogs: async (): Promise<AdminAuditLogItem[]> => {
    const res = await apiClient.get('/admin/audit-logs');
    return res.data;
  },
  listPayments: async (statusFilter?: string): Promise<AdminPaymentItem[]> => {
    const res = await apiClient.get('/admin/payments', {
      params: statusFilter ? { status_filter: statusFilter } : {},
    });
    return res.data;
  },
  approvePayment: async (txId: number, note?: string) => {
    const res = await apiClient.post(`/admin/payments/${txId}/approve`, { note });
    return res.data;
  },
  rejectPayment: async (txId: number, note?: string) => {
    const res = await apiClient.post(`/admin/payments/${txId}/reject`, { note });
    return res.data;
  },
  getPlatformConfig: async (): Promise<PlatformNoCodeConfig> => {
    const res = await apiClient.get('/admin/platform-config');
    return res.data;
  },
  savePlatformConfig: async (config: Partial<PlatformNoCodeConfig>): Promise<PlatformNoCodeConfig> => {
    const res = await apiClient.put('/admin/platform-config', config);
    return res.data;
  },
  runAutopilotSweep: async (): Promise<{ expired_subscriptions_downgraded: number; excess_bots_stopped: number }> => {
    const res = await apiClient.post('/admin/autopilot/run-sweep');
    return res.data;
  },
  exportBackupSnapshot: async (): Promise<Record<string, any>> => {
    const res = await apiClient.get('/admin/backup/export');
    return res.data;
  },
  downloadFullBackupBundle: async (): Promise<{ blob: Blob; filename: string }> => {
    try {
      const res = await apiClient.get('/admin/backup/full-export', {
        responseType: 'blob',
        timeout: 300000,
      });
      const disposition = String(res.headers?.['content-disposition'] || '');
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = match?.[1] || `cosmoquant_full_backup_${dateStr}.zip`;
      return { blob: res.data as Blob, filename };
    } catch (err: any) {
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.detail) {
            throw new Error(parsed.detail);
          }
        } catch (parseErr: any) {
          if (parseErr instanceof Error && parseErr.message && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
      throw err;
    }
  },
  inspectBackupFile: async (
    file: File,
    onUploadProgress?: (pct: number) => void
  ): Promise<BackupInspectionResult> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post('/admin/backup/inspect', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180000,
      onUploadProgress: (evt) => {
        if (onUploadProgress && evt.total) {
          onUploadProgress(Math.min(100, Math.round((evt.loaded * 100) / evt.total)));
        }
      },
    });
    return res.data;
  },
  restoreFullBackup: async (
    file: File,
    confirmPhrase: string,
    onUploadProgress?: (pct: number) => void
  ): Promise<BackupRestoreResult> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('confirm_phrase', confirmPhrase);
    const res = await apiClient.post('/admin/backup/full-restore', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 600000,
      onUploadProgress: (evt) => {
        if (onUploadProgress && evt.total) {
          onUploadProgress(Math.min(100, Math.round((evt.loaded * 100) / evt.total)));
        }
      },
    });
    return res.data;
  },
};

export const billingService = {
  getSubscription: async () => {
    const res = await apiClient.get('/billing/subscription');
    return res.data;
  },
  getPublicConfig: async (): Promise<PlatformNoCodeConfig> => {
    const res = await apiClient.get('/billing/public-config');
    return res.data;
  },
  createCheckout: async (provider: 'stripe' | 'nowpayments', plan_tier = 'pro', billing_cycle: 'monthly' | 'yearly' = 'monthly') => {
    const res = await apiClient.post('/billing/checkout', { provider, plan_tier, billing_cycle });
    return res.data;
  },
  submitManualPayment: async (payload: {
    provider: 'bkash' | 'nagad' | 'rocket' | 'binance_pay';
    trx_id: string;
    sender_account: string;
    plan_tier?: string;
    billing_cycle?: 'monthly' | 'yearly';
    note?: string;
  }) => {
    const res = await apiClient.post('/billing/manual-submit', payload);
    return res.data;
  },
};
