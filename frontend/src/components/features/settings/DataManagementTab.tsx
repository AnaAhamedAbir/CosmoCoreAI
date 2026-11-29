import React, { useEffect, useState } from 'react';
import { Archive, Database } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { systemService } from '@/services/systemService';
import { SettingsSectionCard, SettingsToggle } from './SettingsPrimitives';

const DataManagementTab: React.FC = () => {
    const { showToast } = useToast();
    const { userProfile } = useSettings();

    const [isAutoArchiverEnabled, setIsAutoArchiverEnabled] = useState(false);
    const [isSavingAutoArchiver, setIsSavingAutoArchiver] = useState(false);

    useEffect(() => {
        if (!userProfile.is_superuser) return;
        systemService
            .getAutoArchiverStatus()
            .then((data) => setIsAutoArchiverEnabled(data.active))
            .catch(console.error);
    }, [userProfile.is_superuser]);

    const handleToggleAutoArchiver = async (newValue: boolean) => {
        setIsAutoArchiverEnabled(newValue);
        setIsSavingAutoArchiver(true);
        try {
            await systemService.toggleAutoArchiver(newValue);
            showToast('Auto-Archiver setting updated', 'success');
        } catch (error) {
            console.error(error);
            showToast('Failed to update Auto-Archiver setting', 'error');
            setIsAutoArchiverEnabled(!newValue);
        } finally {
            setIsSavingAutoArchiver(false);
        }
    };

    return (
        <SettingsSectionCard
            title="System Data Retention & Archival"
            subtitle="Owner-level telemetry storage policies and Parquet snapshot compression."
            icon={<Database className="w-5 h-5" />}
            badge={
                <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30">
                    Superuser
                </span>
            }
        >
            <div className="p-5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-violet-500/15 border border-violet-500/25 text-violet-500 shrink-0">
                        <Archive className="w-5 h-5" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            L2 Data Auto-Archiver (Parquet Compression)
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
                            Automatically compress and archive historical L2 order-book snapshots into Parquet files to preserve backtest data while keeping the primary database lean. If disabled, snapshots older than 24 hours are purged.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                    {isSavingAutoArchiver && (
                        <span className="text-xs font-mono text-cyan-500">Saving...</span>
                    )}
                    <SettingsToggle
                        checked={isAutoArchiverEnabled}
                        onChange={(checked) => void handleToggleAutoArchiver(checked)}
                        disabled={isSavingAutoArchiver}
                        ariaLabel="Toggle L2 Data Auto-Archiver"
                        accent="indigo"
                    />
                </div>
            </div>
        </SettingsSectionCard>
    );
};

export default DataManagementTab;
