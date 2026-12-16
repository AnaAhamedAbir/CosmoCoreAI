import React, { useRef, useState } from 'react';
import Button from '@/components/common/Button';
import {
  adminService,
  type BackupInspectionResult,
  type BackupRestoreResult,
} from '@/services/adminService';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  HardDriveUpload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';

interface BackupRestoreModalProps {
  open: boolean;
  onClose: () => void;
  onRestored: () => Promise<void> | void;
  showToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return 'Not recorded (Raw SQL)';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  open,
  onClose,
  onRestored,
  showToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [downloadingFull, setDownloadingFull] = useState(false);
  const [downloadingJson, setDownloadingJson] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [inspection, setInspection] = useState<BackupInspectionResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  if (!open) return null;

  const resetSelection = () => {
    setSelectedFile(null);
    setInspection(null);
    setInspectError(null);
    setConfirmPhrase('');
    setRestoreResult(null);
    setRestoreError(null);
    setUploadPct(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (restoring || downloadingFull) return;
    resetSelection();
    onClose();
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadFullBackup = async () => {
    setDownloadingFull(true);
    try {
      const { blob, filename } = await adminService.downloadFullBackupBundle();
      triggerBlobDownload(blob, filename);
      showToast(`Full Backup (${filename}) downloaded! Keep it safe for VPS reinstalls.`, 'success');
    } catch (err: any) {
      showToast(
        err?.message || err?.response?.data?.detail || 'Failed to generate full backup bundle',
        'error'
      );
    } finally {
      setDownloadingFull(false);
    }
  };

  const handleDownloadJsonSummary = async () => {
    setDownloadingJson(true);
    try {
      const snapshot = await adminService.exportBackupSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `cosmoquant_summary_${dateStr}.json`);
      showToast('JSON summary snapshot downloaded.', 'info');
    } catch (err: any) {
      showToast(err?.response?.data?.detail || 'Failed to export JSON snapshot', 'error');
    } finally {
      setDownloadingJson(false);
    }
  };

  const handleFileChosen = async (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setInspection(null);
    setInspectError(null);
    setRestoreResult(null);
    setRestoreError(null);
    setConfirmPhrase('');
    setUploadPct(0);
    setInspecting(true);

    try {
      const preview = await adminService.inspectBackupFile(file, (pct) => setUploadPct(pct));
      setInspection(preview);
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail ||
        err?.message ||
        'Could not inspect this backup file. Make sure it is a valid .zip, .sql.gz, or .sql backup.';
      setInspectError(msg);
    } finally {
      setInspecting(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!selectedFile || !inspection) return;
    if (confirmPhrase.trim().toUpperCase() !== 'RESTORE') {
      showToast('Please type RESTORE to confirm.', 'warning');
      return;
    }

    setRestoring(true);
    setRestoreError(null);
    setUploadPct(0);
    try {
      const res = await adminService.restoreFullBackup(
        selectedFile,
        confirmPhrase.trim().toUpperCase(),
        (pct) => setUploadPct(pct)
      );
      setRestoreResult(res);
      showToast(
        `Restore complete! ${res.counts.users} users and full database restored successfully.`,
        'success'
      );
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail ||
        err?.message ||
        'Restore failed. An automatic safety rollback was attempted.';
      setRestoreError(msg);
      showToast(msg, 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleFinishAndReload = async () => {
    resetSelection();
    onClose();
    await onRestored();
  };

  const formatLabel =
    inspection?.format === 'full_zip'
      ? 'Full Backup Bundle (.zip)'
      : inspection?.format === 'sql_gz'
      ? 'Compressed PostgreSQL Dump (.sql.gz)'
      : 'Plain PostgreSQL Dump (.sql)';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Full Platform Backup and Restore"
    >
      <div className="relative w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-white/10 shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Database className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                1-Click Full Backup &amp; Restore
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Zero-code VPS migration: Download everything in 1 .zip file and restore anytime.
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={restoring || downloadingFull}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40"
            aria-label="Close backup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {/* Section 1: Download Full Backup */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <FileArchive className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Step 1: Download Full Backup (.zip)
                  </h3>
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                  Includes 100% of PostgreSQL (all users, passwords, encrypted API keys, bots, trades,
                  payments, subscriptions), uploaded files, and No-Code settings.
                </p>
              </div>
              <Button
                variant="primary"
                onClick={handleDownloadFullBackup}
                disabled={downloadingFull || restoring}
                className="shrink-0"
              >
                <span className="flex items-center gap-2 text-xs font-bold">
                  {downloadingFull ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {downloadingFull ? 'Creating Full Backup...' : 'Download Full Backup (.zip)'}
                </span>
              </Button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-emerald-500/15 text-[11px] text-gray-500 dark:text-gray-400">
              <span>Safe to store offline before any VPS reinstall.</span>
              <button
                type="button"
                onClick={handleDownloadJsonSummary}
                disabled={downloadingJson || restoring}
                className="underline hover:text-emerald-400 disabled:opacity-50"
              >
                {downloadingJson ? 'Exporting JSON...' : 'Export lightweight JSON report'}
              </button>
            </div>
          </div>

          {/* Section 2: Upload & Restore */}
          <div className="rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50/70 dark:bg-white/[0.02] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDriveUpload className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Step 2: Upload &amp; Restore Backup
                </h3>
              </div>
              {selectedFile && !restoring && !restoreResult && (
                <button
                  type="button"
                  onClick={resetSelection}
                  className="text-xs text-gray-400 hover:text-rose-400 underline"
                >
                  Choose another file
                </button>
              )}
            </div>

            {/* Restore Completed View */}
            {restoreResult ? (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-extrabold text-emerald-300">
                      Full Platform Restore Completed!
                    </h4>
                    <p className="text-xs text-gray-300 mt-0.5">
                      Restored from <span className="font-mono">{restoreResult.filename}</span> at{' '}
                      {formatDate(restoreResult.restored_at)}.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                  {[
                    { label: 'Users', value: restoreResult.counts.users },
                    { label: 'API Keys', value: restoreResult.counts.api_keys },
                    { label: 'Plans', value: restoreResult.counts.subscriptions },
                    { label: 'Payments', value: restoreResult.counts.payments },
                    { label: 'Bots', value: restoreResult.counts.bots },
                    { label: 'Uploads', value: restoreResult.counts.upload_files },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg bg-slate-900/60 border border-white/10 p-2"
                    >
                      <div className="text-base font-extrabold text-white">{item.value}</div>
                      <div className="text-[10px] uppercase tracking-wider text-gray-400">
                        {item.label}
                      </div>
                    </div>
                  ))}
                </div>

                {restoreResult.warnings.length > 0 && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 space-y-1">
                    {restoreResult.warnings.map((w, idx) => (
                      <p key={idx} className="text-xs text-amber-200">
                        • {w}
                      </p>
                    ))}
                  </div>
                )}

                <div className="flex justify-end">
                  <Button variant="primary" onClick={handleFinishAndReload}>
                    <span className="flex items-center gap-2 text-xs font-bold">
                      <RefreshCw className="w-4 h-4" />
                      Reload Admin Console
                    </span>
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {/* Dropzone */}
                {!selectedFile && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files?.[0] || null;
                      handleFileChosen(file);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-all ${
                      isDragging
                        ? 'border-brand-primary bg-brand-primary/10'
                        : 'border-gray-300 dark:border-white/15 hover:border-brand-primary/60 hover:bg-white/5'
                    }`}
                  >
                    <Upload className="w-8 h-8 mx-auto text-gray-400 mb-2" />
                    <p className="text-sm font-semibold text-slate-800 dark:text-white">
                      Click to choose backup file or drag &amp; drop here
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Supports CosmoQuant Full Backup (<code>.zip</code>) or PostgreSQL Dump (
                      <code>.sql</code> / <code>.sql.gz</code>) up to 200 MB
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".zip,.sql,.gz"
                      className="hidden"
                      onChange={(e) => handleFileChosen(e.target.files?.[0] || null)}
                    />
                  </div>
                )}

                {/* Inspecting Progress */}
                {inspecting && selectedFile && (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Inspecting {selectedFile.name} ({formatBytes(selectedFile.size)})...{' '}
                      {uploadPct > 0 && uploadPct < 100 ? `${uploadPct}% uploaded` : 'verifying dump'}
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-cyan-400 transition-all duration-200"
                        style={{ width: `${Math.max(15, uploadPct)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Inspection Error */}
                {inspectError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-rose-200 space-y-1">
                      <div className="font-bold">Backup File Rejected</div>
                      <p>{inspectError}</p>
                    </div>
                  </div>
                )}

                {/* Inspection Preview + Confirm Restore */}
                {inspection && !inspecting && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-white/10 bg-slate-900/50 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white font-mono">
                            {inspection.filename}
                          </div>
                          <div className="text-[11px] text-gray-400">
                            {formatLabel} • {formatBytes(inspection.file_size_bytes)} •{' '}
                            {formatDate(inspection.created_at)}
                          </div>
                        </div>

                        {inspection.encryption_key_status === 'matched' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Encryption Key Matched
                          </span>
                        )}
                        {inspection.encryption_key_status === 'mismatch' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Encryption Key Mismatch
                          </span>
                        )}
                        {inspection.encryption_key_status === 'unknown' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Verify ENCRYPTION_KEY
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                        {[
                          { label: 'Users', value: inspection.counts.users },
                          { label: 'API Keys', value: inspection.counts.api_keys },
                          { label: 'Plans', value: inspection.counts.subscriptions },
                          { label: 'Payments', value: inspection.counts.payments },
                          { label: 'Bots', value: inspection.counts.bots },
                          { label: 'Uploads', value: inspection.counts.upload_files },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="rounded-lg bg-white/5 border border-white/10 p-2"
                          >
                            <div className="text-base font-extrabold text-white">{item.value}</div>
                            <div className="text-[10px] uppercase tracking-wider text-gray-400">
                              {item.label}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-3 text-[11px] text-gray-300">
                        <span>
                          Uploads Included:{' '}
                          <strong className={inspection.includes_uploads ? 'text-emerald-400' : 'text-gray-400'}>
                            {inspection.includes_uploads ? 'Yes' : 'No'}
                          </strong>
                        </span>
                        <span>
                          No-Code Settings:{' '}
                          <strong
                            className={
                              inspection.includes_platform_config ? 'text-emerald-400' : 'text-gray-400'
                            }
                          >
                            {inspection.includes_platform_config ? 'Yes' : 'No'}
                          </strong>
                        </span>
                        {inspection.alembic_revision && (
                          <span>
                            DB Schema: <code className="text-cyan-300">{inspection.alembic_revision}</code>
                          </span>
                        )}
                      </div>

                      {inspection.warnings.length > 0 && (
                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 space-y-1">
                          {inspection.warnings.map((w, idx) => (
                            <p key={idx} className="text-xs text-amber-200">
                              • {w}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Confirmation Guard */}
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-3">
                      <div className="flex items-start gap-2.5 text-xs text-rose-200">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        <p>
                          Restoring will <strong>replace the current live database</strong> with this
                          backup. An automatic safety snapshot of the current database is taken first so
                          failed restores roll back automatically.
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={confirmPhrase}
                          onChange={(e) => setConfirmPhrase(e.target.value)}
                          disabled={restoring}
                          placeholder="Type RESTORE to confirm"
                          className="flex-1 px-3 py-2 rounded-lg text-sm bg-white dark:bg-slate-950 border border-gray-300 dark:border-white/15 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                        <Button
                          variant="primary"
                          onClick={handleExecuteRestore}
                          disabled={restoring || confirmPhrase.trim().toUpperCase() !== 'RESTORE'}
                          className="!bg-rose-600 hover:!bg-rose-500 disabled:opacity-40"
                        >
                          <span className="flex items-center gap-2 text-xs font-bold">
                            {restoring ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <HardDriveUpload className="w-4 h-4" />
                            )}
                            {restoring ? 'Restoring Database...' : 'Confirm & Restore Now'}
                          </span>
                        </Button>
                      </div>

                      {restoring && (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-xs text-amber-300 flex items-center gap-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            {uploadPct < 100
                              ? `Uploading backup (${uploadPct}%)...`
                              : 'Taking safety snapshot, restoring PostgreSQL & running migrations — please do not close this tab...'}
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-amber-400 transition-all duration-300"
                              style={{ width: `${Math.max(20, uploadPct)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {restoreError && (
                        <p className="text-xs text-rose-300 font-medium pt-1">{restoreError}</p>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BackupRestoreModal;
