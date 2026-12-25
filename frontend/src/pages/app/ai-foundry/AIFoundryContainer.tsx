import React, { useCallback, useEffect, useRef, useState } from 'react';
import CodeEditor from '@/components/common/CodeEditor';
import { AIFoundryIcon } from '@/constants';
import { useToast } from '@/context/ToastContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useAIFoundry } from './hooks/useAIFoundry';
import { StrategyComposerPanel } from './components/StrategyComposerPanel';
import { ForgeHeader } from './components/ForgeHeader';
import { BacktestResultsView } from './components/BacktestResultsView';
import { ParameterLabView } from './components/ParameterLabView';
import { MobileAIFoundryShell } from './components/MobileAIFoundryShell';

export const AIFoundryContainer: React.FC = () => {
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const foundry = useAIFoundry();

    const [leftPanelWidth, setLeftPanelWidth] = useState(34);
    const [isResizingH, setIsResizingH] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    const stopResizing = useCallback(() => {
        setIsResizingH(false);
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
    }, []);

    const handleResize = useCallback(
        (e: MouseEvent) => {
            if (!isResizingH || !containerRef.current) return;
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
            const rect = containerRef.current.getBoundingClientRect();
            const nextWidth = ((e.clientX - rect.left) / rect.width) * 100;
            if (nextWidth > 22 && nextWidth < 60) {
                setLeftPanelWidth(nextWidth);
            }
        },
        [isResizingH],
    );

    useEffect(() => {
        if (!isResizingH) return;
        window.addEventListener('mousemove', handleResize);
        window.addEventListener('mouseup', stopResizing);
        return () => {
            window.removeEventListener('mousemove', handleResize);
            window.removeEventListener('mouseup', stopResizing);
        };
    }, [isResizingH, handleResize, stopResizing]);

    const handleToggleKnowledgeFile = (filename: string) => {
        foundry.setSelectedKnowledgeFiles((prev) =>
            prev.includes(filename) ? prev.filter((f) => f !== filename) : [...prev, filename],
        );
    };

    const handleCopyCode = async () => {
        if (!foundry.generatedCode) return;
        try {
            await navigator.clipboard.writeText(foundry.generatedCode);
            showToast('Strategy Python code copied to clipboard.', 'success');
        } catch {
            showToast('Unable to copy to clipboard.', 'error');
        }
    };

    const handleDownloadCode = () => {
        if (!foundry.generatedCode) return;
        const blob = new Blob([foundry.generatedCode], { type: 'text/x-python' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${foundry.strategyName || 'strategy'}.py`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const hasOptimizableParams = Object.values(foundry.optimizableParams).some(
        (p) => p.type === 'number',
    );

    if (isPhoneMobileUI) {
        return (
            <MobileAIFoundryShell
                prompt={foundry.prompt}
                setPrompt={foundry.setPrompt}
                strategyName={foundry.strategyName}
                setStrategyName={foundry.setStrategyName}
                generatedCode={foundry.generatedCode}
                setGeneratedCode={foundry.setGeneratedCode}
                isGenerating={foundry.isGenerating}
                providers={foundry.providers}
                selectedProvider={foundry.selectedProvider}
                setSelectedProvider={foundry.setSelectedProvider}
                quota={foundry.quota}
                validation={foundry.validation}
                isValidating={foundry.isValidating}
                optimizableParams={foundry.optimizableParams}
                optimizationRanges={foundry.optimizationRanges}
                setOptimizationRanges={foundry.setOptimizationRanges}
                savedStrategies={foundry.savedStrategies}
                isSaving={foundry.isSaving}
                knowledgeFiles={foundry.knowledgeFiles}
                selectedKnowledgeFiles={foundry.selectedKnowledgeFiles}
                onToggleKnowledgeFile={handleToggleKnowledgeFile}
                onUploadKnowledgeFile={foundry.handleUploadKnowledge}
                onDeleteKnowledgeFile={foundry.handleDeleteKnowledge}
                isUploadingKnowledge={foundry.isUploadingKnowledge}
                exchanges={foundry.exchanges}
                markets={foundry.markets}
                config={foundry.config}
                setConfig={foundry.setConfig}
                optMethod={foundry.optMethod}
                setOptMethod={foundry.setOptMethod}
                optTarget={foundry.optTarget}
                setOptTarget={foundry.setOptTarget}
                minTrades={foundry.minTrades}
                setMinTrades={foundry.setMinTrades}
                populationSize={foundry.populationSize}
                setPopulationSize={foundry.setPopulationSize}
                generations={foundry.generations}
                setGenerations={foundry.setGenerations}
                activeTab={foundry.activeTab}
                setActiveTab={foundry.setActiveTab}
                isRunningTask={foundry.isRunningTask}
                activeTaskMode={foundry.activeTaskMode}
                taskProgress={foundry.taskProgress}
                taskStatusText={foundry.taskStatusText}
                backtestResults={foundry.backtestResults}
                optimizationResults={foundry.optimizationResults}
                appliedOptParams={foundry.appliedOptParams}
                onGenerate={foundry.handleGenerateStrategy}
                onLoadStrategy={foundry.handleLoadStrategy}
                onDeleteStrategy={foundry.handleDeleteStrategy}
                onSave={foundry.handleSaveStrategy}
                onClear={foundry.handleClearEditor}
                onCopyCode={handleCopyCode}
                onDownloadCode={handleDownloadCode}
                onRunBacktest={() => foundry.handleRunBacktest()}
                onRunOptimization={foundry.handleRunOptimization}
                onStopTask={foundry.handleStopTask}
                onApplyParams={foundry.handleApplyOptimizedParams}
            />
        );
    }

    return (
        <div
            ref={containerRef}
            data-viewport-lock="true"
            className="h-full flex flex-col lg:flex-row gap-4 lg:gap-0 animate-fade-in-slide-up overflow-hidden relative"
        >
            {/* LEFT PANEL: COMPOSER, PROVIDERS, SAVED STRATEGIES & KNOWLEDGE */}
            <div className="w-full lg:h-full overflow-hidden flex-shrink-0">
                <div className="h-full w-full">
                    <StrategyComposerPanel
                        prompt={foundry.prompt}
                        setPrompt={foundry.setPrompt}
                        isGenerating={foundry.isGenerating}
                        hasCode={Boolean(foundry.generatedCode)}
                        providers={foundry.providers}
                        selectedProvider={foundry.selectedProvider}
                        setSelectedProvider={foundry.setSelectedProvider}
                        quota={foundry.quota}
                        savedStrategies={foundry.savedStrategies}
                        currentStrategyName={foundry.strategyName}
                        onLoadStrategy={foundry.handleLoadStrategy}
                        onDeleteStrategy={foundry.handleDeleteStrategy}
                        knowledgeFiles={foundry.knowledgeFiles}
                        selectedKnowledgeFiles={foundry.selectedKnowledgeFiles}
                        onToggleKnowledgeFile={handleToggleKnowledgeFile}
                        onUploadKnowledgeFile={foundry.handleUploadKnowledge}
                        onDeleteKnowledgeFile={foundry.handleDeleteKnowledge}
                        isUploadingKnowledge={foundry.isUploadingKnowledge}
                        onGenerate={foundry.handleGenerateStrategy}
                    />
                </div>
            </div>

            {/* Responsive width style helper for lg breakpoint */}
            <style>{`
                @media (min-width: 1024px) {
                    [data-viewport-lock="true"] > div:first-child {
                        width: ${leftPanelWidth}% !important;
                    }
                }
            `}</style>

            {/* HORIZONTAL RESIZER */}
            <div
                className="w-3 cursor-col-resize items-center justify-center hover:bg-brand-primary/10 transition-colors z-20 select-none hidden lg:flex"
                onMouseDown={() => setIsResizingH(true)}
            >
                <div className="h-12 w-1 bg-gray-300 dark:bg-gray-600 rounded-full" />
            </div>

            {/* RIGHT PANEL: CODE EDITOR, REAL BACKTEST RESULTS & PARAMETER LAB */}
            <div className="flex-1 flex flex-col bg-white dark:bg-[#0A0A0A] border border-brand-border-light dark:border-[#1A1A1A] rounded-2xl shadow-xl overflow-hidden h-full min-h-[420px]">
                <ForgeHeader
                    activeTab={foundry.activeTab}
                    setActiveTab={foundry.setActiveTab}
                    strategyName={foundry.strategyName}
                    setStrategyName={foundry.setStrategyName}
                    hasCode={Boolean(foundry.generatedCode)}
                    hasResults={Boolean(foundry.backtestResults)}
                    hasOptimizableParams={hasOptimizableParams}
                    validation={foundry.validation}
                    isValidating={foundry.isValidating}
                    isSaving={foundry.isSaving}
                    isRunningTask={foundry.isRunningTask}
                    taskProgress={foundry.taskProgress}
                    taskStatusText={foundry.taskStatusText}
                    config={foundry.config}
                    setConfig={foundry.setConfig}
                    exchanges={foundry.exchanges}
                    markets={foundry.markets}
                    onSave={foundry.handleSaveStrategy}
                    onClear={foundry.handleClearEditor}
                    onCopyCode={handleCopyCode}
                    onDownloadCode={handleDownloadCode}
                    onRunBacktest={() => foundry.handleRunBacktest()}
                    onStopTask={foundry.handleStopTask}
                />

                <div className="flex-1 relative overflow-hidden">
                    {!foundry.generatedCode && !foundry.isGenerating && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400 opacity-50 pointer-events-none select-none p-8 text-center">
                            <AIFoundryIcon className="w-20 h-20 mb-5 text-brand-primary/25" />
                            <p className="text-lg font-bold text-slate-900 dark:text-white mb-1.5">
                                Live AI Strategy Forge
                            </p>
                            <p className="text-xs max-w-sm leading-relaxed">
                                Describe your strategy in the left panel or load a saved strategy. Every generation is AST-validated and executed on your live Celery backtest engine.
                            </p>
                        </div>
                    )}

                    <div
                        className={`h-full w-full overflow-auto p-1 ${
                            foundry.activeTab === 'code' ? 'block' : 'hidden'
                        }`}
                    >
                        {foundry.generatedCode ? (
                            <CodeEditor
                                value={foundry.generatedCode}
                                onChange={foundry.setGeneratedCode}
                            />
                        ) : (
                            <div className="h-full w-full" />
                        )}
                    </div>

                    {foundry.activeTab === 'results' && foundry.backtestResults && (
                        <BacktestResultsView
                            results={foundry.backtestResults}
                            appliedOptParams={foundry.appliedOptParams}
                        />
                    )}

                    {foundry.activeTab === 'optimize' && (
                        <ParameterLabView
                            optimizableParams={foundry.optimizableParams}
                            optimizationRanges={foundry.optimizationRanges}
                            setOptimizationRanges={foundry.setOptimizationRanges}
                            optMethod={foundry.optMethod}
                            setOptMethod={foundry.setOptMethod}
                            optTarget={foundry.optTarget}
                            setOptTarget={foundry.setOptTarget}
                            minTrades={foundry.minTrades}
                            setMinTrades={foundry.setMinTrades}
                            populationSize={foundry.populationSize}
                            setPopulationSize={foundry.setPopulationSize}
                            generations={foundry.generations}
                            setGenerations={foundry.setGenerations}
                            isRunning={foundry.isRunningTask && foundry.activeTaskMode === 'optimize'}
                            taskProgress={foundry.taskProgress}
                            taskStatusText={foundry.taskStatusText}
                            optimizationResults={foundry.optimizationResults}
                            onRunOptimization={foundry.handleRunOptimization}
                            onStopTask={foundry.handleStopTask}
                            onApplyParams={foundry.handleApplyOptimizedParams}
                        />
                    )}
                </div>
            </div>
        </div>
    );
};
