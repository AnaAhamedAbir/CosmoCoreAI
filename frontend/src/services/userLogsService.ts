import apiClient from './client';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

export interface UserLogEntry {
  ts: string;
  user_id: number;
  service: string;
  level: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL' | string;
  source: 'api' | 'ws' | 'bot' | 'celery' | 'backend' | string;
  message: string;
}

export interface UserLogHistoryResponse {
  user_id: number;
  email: string;
  full_name: string | null;
  is_online: boolean;
  last_seen_at: string | null;
  bot_count: number;
  services: string[];
  logs: UserLogEntry[];
}

export type UserLogStreamState = 'connecting' | 'live' | 'reconnecting' | 'closed';

export const userLogsService = {
  getHistory: async (userId: number, limit = 80): Promise<UserLogHistoryResponse> => {
    const res = await apiClient.get(`/admin/users/${userId}/logs`, { params: { limit } });
    return res.data;
  },

  buildStreamUrl: async (userId: number): Promise<string | null> => {
    return buildAuthenticatedWsUrl(`/ws/admin/user-logs/${userId}`);
  },
};
