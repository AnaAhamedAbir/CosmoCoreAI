import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Calendar, Link2, Loader2, X } from 'lucide-react';
import Button from '@/components/common/Button';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { extractTaskApiError } from '@/services/taskCommandService';
import type {
  LinkedModuleKey,
  TaskCategory,
  TaskPriority,
  TaskStatus,
  TraderTask,
  TraderTaskCreatePayload,
  TraderTaskUpdatePayload,
} from '@/types/taskCommand';

export const MODULE_OPTIONS: Array<{ value: LinkedModuleKey; label: string }> = [
  { value: 'market', label: 'Live Market' },
  { value: 'backtester', label: 'Backtester' },
  { value: 'sentinels', label: 'Sentinels' },
  { value: 'bot_lab', label: 'Bot Laboratory' },
  { value: 'training_studio', label: 'Training Studio' },
  { value: 'wallhunter', label: 'Wallhunter Bot' },
  { value: 'portfolio', label: 'Portfolio' },
  { value: 'on_chain', label: 'On-Chain Data' },
  { value: 'sentiment', label: 'Sentiment AI' },
];

const CATEGORIES: Array<{ value: TaskCategory; label: string }> = [
  { value: 'analysis', label: 'Analysis' },
  { value: 'execution', label: 'Execution' },
  { value: 'research', label: 'Research' },
  { value: 'risk', label: 'Risk' },
  { value: 'general', label: 'General' },
];

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface MissionModalProps {
  mode: 'create' | 'edit';
  editingTask?: TraderTask | null;
  onCreate: (payload: TraderTaskCreatePayload) => Promise<void>;
  onUpdate: (taskId: number, payload: TraderTaskUpdatePayload) => Promise<void>;
  onClose: () => void;
}

const MissionModal: React.FC<MissionModalProps> = ({
  mode,
  editingTask,
  onCreate,
  onUpdate,
  onClose,
}) => {
  const { isPhoneMobileUI } = useDeviceProfile();
  const isEdit = mode === 'edit' && Boolean(editingTask);

  const [title, setTitle] = useState(editingTask?.title || '');
  const [notes, setNotes] = useState(editingTask?.notes || '');
  const [priority, setPriority] = useState<TaskPriority>(editingTask?.priority || 'medium');
  const [category, setCategory] = useState<TaskCategory>(editingTask?.category || 'analysis');
  const [status, setStatus] = useState<TaskStatus>(editingTask?.status || 'pending');
  const [linkedSymbol, setLinkedSymbol] = useState(editingTask?.linked_symbol || '');
  const [linkedView, setLinkedView] = useState<LinkedModuleKey | ''>(
    editingTask?.linked_view || ''
  );
  const [dueLocal, setDueLocal] = useState(() => toDatetimeLocalValue(editingTask?.due_at));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setError('Enter a mission title.');
      return;
    }

    let dueIso: string | null = null;
    if (dueLocal) {
      const parsed = new Date(dueLocal);
      if (Number.isNaN(parsed.getTime())) {
        setError('Invalid due date/time.');
        return;
      }
      dueIso = parsed.toISOString();
    }

    const common = {
      title: cleanedTitle,
      notes: notes.trim() || null,
      priority,
      category,
      status,
      linked_symbol: linkedSymbol.trim().toUpperCase() || null,
      linked_view: linkedView || null,
      due_at: dueIso,
    };

    setSubmitting(true);
    try {
      if (isEdit && editingTask) {
        await onUpdate(editingTask.id, common);
      } else {
        await onCreate(common);
      }
      onClose();
    } catch (err) {
      setError(extractTaskApiError(err, 'Unable to save mission.'));
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full bg-gray-50 dark:bg-[#111111] border border-gray-200 dark:border-[#242424] rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-primary outline-none transition-all';

  const modalNode = (
    <div
      className={
        isPhoneMobileUI
          ? 'fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65'
          : 'fixed inset-0 bg-[#050505]/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-modal-fade-in'
      }
      onClick={onClose}
    >
      <div
        className={
          isPhoneMobileUI
            ? 'w-full max-w-md bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet rounded-t-3xl shadow-2xl border-t border-x border-slate-200/80 dark:border-white/15 overflow-hidden max-h-[88dvh] flex flex-col pb-[env(safe-area-inset-bottom)]'
            : 'w-full max-w-xl bg-white dark:bg-[#0A0A0A] rounded-2xl shadow-2xl border border-gray-200 dark:border-[#1E1E1E] overflow-hidden max-h-[90vh] flex flex-col'
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`${isPhoneMobileUI ? 'px-4 py-3.5' : 'px-6 py-4'} border-b border-gray-100 dark:border-[#1A1A1A] flex items-center justify-between shrink-0`}>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {isEdit ? 'Edit Mission' : 'New Trader Mission'}
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Saved permanently to your account and synced across sessions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-slate-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className={`${isPhoneMobileUI ? 'p-4 space-y-3.5' : 'p-6 space-y-4'} overflow-y-auto touch-pan-y`}>
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              Mission Objective
            </label>
            <input
              type="text"
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Audit BTC/USDT 4h absorption & update stop"
              autoFocus={!isPhoneMobileUI}
              required
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              Execution Notes (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Checklist details, invalidation level, or strategy thesis..."
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                Priority
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['high', 'medium', 'low'] as TaskPriority[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={`py-2 text-xs font-bold uppercase rounded-xl border transition-all ${
                      priority === p
                        ? p === 'high'
                          ? 'bg-rose-500 text-white border-rose-500'
                          : p === 'medium'
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-emerald-500 text-white border-emerald-500'
                        : 'border-gray-200 dark:border-[#242424] text-gray-500 hover:bg-gray-50 dark:hover:bg-white/5'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TaskCategory)}
                className={inputCls}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className={inputCls}
              >
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-gray-50 dark:bg-[#111111] border border-gray-200 dark:border-[#202020] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500 uppercase mb-1.5">
                  <Link2 className="w-3.5 h-3.5" /> Linked Symbol (Optional)
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={linkedSymbol}
                  onChange={(e) => setLinkedSymbol(e.target.value.toUpperCase())}
                  placeholder="e.g., BTC/USDT or SOL/USDT"
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500 uppercase mb-1.5">
                  Workspace Shortcut
                </label>
                <select
                  value={linkedView}
                  onChange={(e) => setLinkedView(e.target.value as LinkedModuleKey | '')}
                  className={inputCls}
                >
                  <option value="">None</option>
                  {MODULE_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500 uppercase mb-1.5">
                <Calendar className="w-3.5 h-3.5" /> Due Date &amp; Time (Optional)
              </label>
              <input
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={onClose} className="rounded-xl">
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="rounded-xl shadow-lg shadow-brand-primary/20 flex items-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEdit ? 'Save Mission' : 'Create Mission'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );

  if (isPhoneMobileUI && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

export default MissionModal;
