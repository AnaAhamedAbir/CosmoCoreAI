import apiClient from '@/services/client';
import type {
  LiveSystemJob,
  TaskCommandOverview,
  TraderTask,
  TraderTaskCreatePayload,
  TraderTaskUpdatePayload,
} from '@/types/taskCommand';

export const taskCommandService = {
  async getOverview(): Promise<TaskCommandOverview> {
    const { data } = await apiClient.get<TaskCommandOverview>('/task-command/overview');
    return data;
  },

  async getLiveJobs(): Promise<LiveSystemJob[]> {
    const { data } = await apiClient.get<LiveSystemJob[]>('/task-command/live-jobs');
    return data;
  },

  async createMission(payload: TraderTaskCreatePayload): Promise<TraderTask> {
    const { data } = await apiClient.post<TraderTask>('/task-command/missions', payload);
    return data;
  },

  async updateMission(taskId: number, payload: TraderTaskUpdatePayload): Promise<TraderTask> {
    const { data } = await apiClient.patch<TraderTask>(`/task-command/missions/${taskId}`, payload);
    return data;
  },

  async deleteMission(taskId: number): Promise<void> {
    await apiClient.delete(`/task-command/missions/${taskId}`);
  },

  async clearCompletedMissions(): Promise<{ deleted: number }> {
    const { data } = await apiClient.delete<{ deleted: number }>('/task-command/missions', {
      params: { completed_only: true },
    });
    return data;
  },

  // ── Live Operation Controls (delegates to real backend job endpoints) ───────

  async pauseMlJob(jobId: string): Promise<void> {
    await apiClient.post(`/model-training/jobs/${encodeURIComponent(jobId)}/pause`);
  },

  async resumeMlJob(jobId: string): Promise<void> {
    await apiClient.post(`/model-training/jobs/${encodeURIComponent(jobId)}/resume`);
  },

  async cancelMlJob(jobId: string, marketType?: string | null): Promise<void> {
    const base =
      marketType === 'forex' ? '/forex-model-training/jobs' : '/model-training/jobs';
    await apiClient.post(`${base}/${encodeURIComponent(jobId)}/cancel`);
  },

  async revokeBacktestTask(taskId: string): Promise<void> {
    await apiClient.post(`/backtest/revoke/${encodeURIComponent(taskId)}`);
  },
};

export function extractTaskApiError(err: any, fallback: string): string {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  if (typeof err?.message === 'string' && err.message.trim()) return err.message;
  return fallback;
}
