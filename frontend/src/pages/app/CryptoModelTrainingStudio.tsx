import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrainCircuit, Play, Square, Settings, Database, Activity, Terminal, CheckCircle2, XCircle, Loader2, Trash2, Zap, Layers, Check, Target, Cpu, GitCompare, Bookmark, Rocket } from 'lucide-react';
import { mlTrainingService, TrainingJob } from '@/services/mlTrainingService';
import apiClient from '@/services/client';
import TargetSelection from '@/components/ml/TargetSelection';
import DatasetSplitConfig from '@/components/ml/DatasetSplitConfig';
import ForecastConfigurator from '@/components/ml/ForecastConfigurator';
import EvaluationMetricSelector from '@/components/ml/EvaluationMetricSelector';
import AdvancedHyperparameters from '@/components/ml/AdvancedHyperparameters';
import FractionalDiffConfig from '@/components/ml/FractionalDiffConfig';
import DataAugmentationConfig from '@/components/ml/DataAugmentationConfig';
import ContinualLearningConfig from '@/components/ml/ContinualLearningConfig';
import ClusterImportanceToggle from '@/components/ml/ClusterImportanceToggle';
import AdversarialTrainingConfig from '@/components/ml/AdversarialTrainingConfig';
import FeatureImportanceChart from '@/components/ml/FeatureImportanceChart';
import { HeatmapSymbolSelector } from '../../components/features/market/HeatmapSymbolSelector';
import LiveMarketPulse from '@/components/ml/LiveMarketPulse';
import { FloatingTVChartButton } from '@/components/features/market/FloatingTVChartButton';
import EquityCurveChart from '@/components/ml/EquityCurveChart'; // ✅ New
import { DatasetVisualizerModal } from '@/components/DatasetVisualizerModal';
import PredatoryLiquidityPipeline, { GET_DEFAULT_MANDATORY_PLP_FEATURES } from '@/components/ml/PredatoryLiquidityPipeline';
import { AdvancedExecutionSettings } from '@/components/app/AdvancedExecutionSettings'; // ✅ New
import { AlternativeDataSettings } from '@/components/app/AlternativeDataSettings'; // ✅ New
import { GodModeFeaturesSettings, GOD_MODE_FEATURES } from '@/components/ml/GodModeFeaturesSettings'; // ✅ God Mode
import { CustomIndicatorBuilder, CustomIndicator } from '@/components/features/market/CustomIndicatorBuilder';
import EnsembleBuilder from '@/components/ml/EnsembleBuilder';
import RLTrainingVisualizer from '@/components/ml/RLTrainingVisualizer';

import { AdvancedAIToolsPanel } from '@/components/ml/AdvancedAIToolsPanel';
import { AdvancedHybridCollectorPanel } from '@/components/ml/AdvancedHybridCollectorPanel';
import { FeatureCorrelationModal } from '@/components/ml/FeatureCorrelationModal';
import { CustomFeatureBuilder } from '@/components/ml/CustomFeatureBuilder';
import { ShapValueModal } from '@/components/ml/ShapValueModal';
import { WorkerQueueEtaBanner } from '@/components/ml/WorkerQueueEtaBanner';
import { PreFlightHealthCard } from '@/components/ml/PreFlightHealthCard';
import { ModelComparisonModal } from '@/components/ml/ModelComparisonModal';
import { TrainingPresetsModal } from '@/components/ml/TrainingPresetsModal';
import { OneClickDeployModal } from '@/components/ml/OneClickDeployModal';

import { mlModelsService } from '@/services/mlModelsService';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

import { ALL_L2_FEATURES, BASIC_L2_INTERNAL_NAMES, BASIC_L2_FEATURES, ADV_L2_FEATURES, ALL_TRADE_FEATURES, ALL_HYBRID_DEEP_TRADE_FEATURES } from '@/constants/mlFeatures';
const CryptoModelTrainingStudio: React.FC<{ retrainModelId?: string | null }> = ({ retrainModelId }) => {
    const [symbol, setSymbol] = useState('BTC/USDT');
    const [exchange, setExchange] = useState('binance');
    const [timeframe, setTimeframe] = useState('1d');
    const [algorithm, setAlgorithm] = useState('Random Forest');
    const [epochs, setEpochs] = useState(10);
    const [selectedIndicators, setSelectedIndicators] = useState<string[]>(['RSI', 'MACD']);
    const [dataSource, setDataSource] = useState('ohlcv');
    const [isAutoRetrain, setIsAutoRetrain] = useState(false);
    const [retrainInterval, setRetrainInterval] = useState(6);
    const [enableEwc, setEnableEwc] = useState(false);
    const [ewcLambda, setEwcLambda] = useState(1.0);
    const [dataLookback, setDataLookback] = useState(6);
    const [ohlcvStartDate, setOhlcvStartDate] = useState(() => {
        const d = new Date();
        d.setFullYear(d.getFullYear() - 1);
        return d.toISOString().split('T')[0];
    });
    const [ohlcvEndDate, setOhlcvEndDate] = useState(() => new Date().toISOString().split('T')[0]);
    const [isResampleL2, setIsResampleL2] = useState(true);
    
    // Deep Training States
    const targetRowOptions = [1000, 10000, 50000, 100000, 500000, 1000000, 5000000, 10000000, 50000000, 100000000];
    const [targetRowsIndex, setTargetRowsIndex] = useState(3); // Default 100k
    const [manualTargetRows, setManualTargetRows] = useState<string>('100000'); // Manual input mirror
    const [isManualInputMode, setIsManualInputMode] = useState(false);
    const [isDeepTraining, setIsDeepTraining] = useState(false);
    const [isL2Scraping, setIsL2Scraping] = useState(false);
    const [selectedGodModeFeatures, setSelectedGodModeFeatures] = useState<string[]>([]);
    
    // New Feature States
    const [predictionTarget, setPredictionTarget] = useState('classification');
    const [evalMetric, setEvalMetric] = useState('f1_macro'); // ✅ New Evaluation Metric
    
    // Split States
    const [splitMethod, setSplitMethod] = useState('chronological');
    const [trainRatio, setTrainRatio] = useState(70);
    const [valRatio, setValRatio] = useState(15);
    const [testRatio, setTestRatio] = useState(15);
    const [imbalanceStrategy, setImbalanceStrategy] = useState('none');
    const [purgeLength, setPurgeLength] = useState(5);
    
    // Forecast Config
    const [forecastHorizon, setForecastHorizon] = useState(1); // Look-ahead
    const [lookbackWindow, setLookbackWindow] = useState(30); // Memory sequence

    const [learningRate, setLearningRate] = useState(0.1);
    const [maxDepth, setMaxDepth] = useState(6);
    const [modelName, setModelName] = useState('');
    const [initialBalance, setInitialBalance] = useState(10000); // ✅ New
    const [tradingFees, setTradingFees] = useState(0.02); // ✅ New
    const [feeThreshold, setFeeThreshold] = useState(0.001); // 0.1% Threshold for Profit Barrier
    const [slippage, setSlippage] = useState(0.01); // ✅ New
    const [sequenceLength, setSequenceLength] = useState(30); // ✅ New
    const [maxAllowedDrawdown, setMaxAllowedDrawdown] = useState(0); // ✅ Risk Layer
    
    // Execution Strategy States
    const [executionStrategy, setExecutionStrategy] = useState('standard');
    const [icebergSlices, setIcebergSlices] = useState(10);
    const [twapDuration, setTwapDuration] = useState(30);
    
    // Preprocessing States
    const [missingDataStrategy, setMissingDataStrategy] = useState('drop');
    const [outlierRemoval, setOutlierRemoval] = useState('none');
    const [scalingMethod, setScalingMethod] = useState('none');
    
    // New Advanced Preprocessing States
    const [fractionalDiff, setFractionalDiff] = useState(false);
    const [fractionalDValue, setFractionalDValue] = useState(0.5);
    const [augmentationStrategy, setAugmentationStrategy] = useState('none');
    const [augmentationFactor, setAugmentationFactor] = useState(2);
    const [augmentationSamples, setAugmentationSamples] = useState(100000);
    const [useClusteredImportance, setUseClusteredImportance] = useState(false);
    const [enableAdversarial, setEnableAdversarial] = useState(false);
    const [adversarialEpsilon, setAdversarialEpsilon] = useState(0.01);
    const [applyPcaCollinearity, setApplyPcaCollinearity] = useState(true);
    const [applyShapSelection, setApplyShapSelection] = useState(true);
    const [shapVarianceThreshold, setShapVarianceThreshold] = useState(0.95);
    const [missingDataThreshold, setMissingDataThreshold] = useState(0.20);
    const [autoFeatureSelection, setAutoFeatureSelection] = useState(true);
    const [autoFeatureCount, setAutoFeatureCount] = useState(50);
    
    // AutoML States
    const [useAutoML, setUseAutoML] = useState(false);
    const [automlTrials, setAutomlTrials] = useState(20);

    // Ensemble States
    const [isEnsemble, setIsEnsemble] = useState(false);
    const [ensembleMethod, setEnsembleMethod] = useState<'voting' | 'stacking' | 'rl_moe'>('voting');
    const [baseModels, setBaseModels] = useState<string[]>(['Random Forest', 'XGBoost']);
    const [metaModel, setMetaModel] = useState<string>('Logistic Regression');
    const [votingStrategy, setVotingStrategy] = useState<'hard' | 'soft'>('soft');
    const [autoOptimizeWeights, setAutoOptimizeWeights] = useState(false);
    const [featureSubspacing, setFeatureSubspacing] = useState(false);
    const [rlAlgorithm, setRlAlgorithm] = useState<'PPO' | 'SAC' | 'A2C' | 'DDPG' | 'TD3'>('PPO');
    const [moeRewardTarget, setMoeRewardTarget] = useState<'PnL' | 'Sharpe' | 'Sortino'>('Sharpe');
    const [moeMode, setMoeMode] = useState<'preset' | 'custom'>('preset');
    
    const [isTraining, setIsTraining] = useState(false);
    const [isClearing, setIsClearing] = useState(false);
    
    // Auto-Suggest States
    const [isSuggesting, setIsSuggesting] = useState(false);
    const [suggestedFeatures, setSuggestedFeatures] = useState<any[]>([]);
    const [selectedL2Features, setSelectedL2Features] = useState<string[]>(['obi', 'spread', 'microprice']);
    const [selectedAltFeatures, setSelectedAltFeatures] = useState<string[]>(['fng_value']); // ✅ New
    const [analysisStats, setAnalysisStats] = useState<{rows: number, features: number} | null>(null);
    const [showManualFeatures, setShowManualFeatures] = useState(false);
    
    // Advanced AI Tool States
    const [showCorrelationModal, setShowCorrelationModal] = useState(false);
    const [showFeatureBuilder, setShowFeatureBuilder] = useState(false);
    const [customFeatures, setCustomFeatures] = useState<{name: string, formula: string}[]>([]);
    
    // Custom Indicators State
    const [customIndicators, setCustomIndicators] = useState<CustomIndicator[]>([
        {
            id: 'smc_feature_engine',
            name: 'SMC Feature Engine',
            description: 'Advanced institutional order flow and market structure features extracted via Aether Analyzer.',
            code: 'from app.services.aether_ml_features import add_aether_smc_features\nadd_aether_smc_features(df)',
            dataSource: 'ohlcv',
            isActive: true,
            isPreset: true
        },
        {
            id: 'smc_feature_engine_hybrid',
            name: 'SMC Feature Engine',
            description: 'Advanced institutional order flow and market structure features extracted via Aether Analyzer.',
            code: 'from app.services.aether_ml_features import add_aether_smc_features\nadd_aether_smc_features(df)',
            dataSource: 'hybrid_deep',
            isActive: true,
            isPreset: true
        },
        {
            id: 'smc_dynamic_mtf',
            name: 'SMC Dynamic MTF',
            description: 'Algorithmic Smart Money Convergence logic mapping HTF Liquidity Sweeps to LTF execution.',
            code: "from app.services.asmc_strategy.asmc_main import apply_asmc_mtf_logic\ndf = apply_asmc_mtf_logic(df, config.get('asmc_htf', '4h'), config.get('asmc_ltf', '15m'))",
            dataSource: 'hybrid_deep',
            isActive: false,
            isPreset: true
        }
    ]);

    // ASMC Settings State
    const [asmcHtf, setAsmcHtf] = useState('4h');
    const [asmcLtf, setAsmcLtf] = useState('15m');

    const handleAddCustomFeature = (name: string, formula: string) => {
        setCustomFeatures(prev => [...prev, { name, formula }]);
        // Automatically select the newly built feature (simulate addition to active dataset)
        setSelectedL2Features(prev => [...prev, name]);
    };

    const handleAutoMLSelect = async () => {
        try {
            const res = await apiClient.post('/model-training/automl-feature-selection', {
                symbol,
                timeframe,
                dataset_type: dataSource
            });
            if (res.data && res.data.top_features) {
                const features: string[] = res.data.top_features;
                
                if (res.data.top_features_with_scores) {
                    setShapData(res.data.top_features_with_scores);
                    setShapMethod(res.data.method || "XGBoost + SHAP");
                    setShowShapModal(true);
                }
                
                // Known indicators and trade features mapping
                const knownIndicators = ['RSI', 'MACD', 'Stoch', 'ROC', 'CCI', 'WillR', 'MFI', 'VWAP_SD', 'SMA', 'EMA', 'BB', 'ATR', 'OBV'];
                const knownTradeFeatures = ['buy_volume', 'sell_volume', 'trade_count', 'liquidation_volume', 'avg_trade_size', 'volume'];
                
                const selectedInds: string[] = [];
                const selectedTrades: string[] = [];
                const selectedL2 = new Set<string>();
                
                features.forEach(f => {
                    if (knownIndicators.includes(f)) {
                        selectedInds.push(f);
                    } else if (knownTradeFeatures.includes(f)) {
                        selectedTrades.push(f);
                    } else {
                        // Map raw L2 columns to derived features
                        if (f.includes('price_1') || f.includes('volume_1')) {
                            selectedL2.add('Level_1_Imbalance');
                            selectedL2.add('spread');
                            selectedL2.add('microprice');
                            selectedL2.add('obi');
                        }
                        if (f.match(/_(2|3|4|5)$/)) {
                            selectedL2.add('Multi_Level_Imbalance_Top5');
                            selectedL2.add('Depth_Ratio');
                        }
                        if (f.match(/_(6|7|8|9|10)$/)) {
                            selectedL2.add('Multi_Level_Imbalance_Top10');
                            selectedL2.add('Ask_Wall_Distance');
                            selectedL2.add('Bid_Wall_Distance');
                        }
                        if (f.match(/_(11|12|13|14|15|16|17|18|19|20)$/)) {
                            selectedL2.add('Order_Book_Skewness');
                            selectedL2.add('Imbalance_Momentum');
                        }
                        selectedL2.add(f);
                    }
                });
                
                if (selectedInds.length > 0) setSelectedIndicators(selectedInds);
                if (selectedTrades.length > 0) setSelectedTradeFeatures(selectedTrades);
                if (selectedL2.size > 0) setSelectedL2Features(Array.from(selectedL2));
                
                if (!res.data.top_features_with_scores) {
                    alert(`✅ AutoML Analysis Complete! Top features distributed smartly across engines. Method: ${res.data.method}`);
                }
            }
        } catch (error) {
            console.error("AutoML selection failed", error);
            alert("Failed to run AutoML feature selection.");
        }
    };
    const [shapData, setShapData] = useState<any[]>([]);
    const [showShapModal, setShowShapModal] = useState(false);
    const [shapMethod, setShapMethod] = useState("");
    
    const [currentJob, setCurrentJob] = useState<TrainingJob | null>(null);
    const [l2ScrapeJob, setL2ScrapeJob] = useState<TrainingJob | null>(null);
    const logsEndRef = useRef<HTMLDivElement>(null);
    const [showVisualizer, setShowVisualizer] = useState(false);
    const [isRetrainMode, setIsRetrainMode] = useState(false);
    const [showTerminal, setShowTerminal] = useState(false);
    
    // Check if selected algorithm is God-Tier
    const isGodTier = ["Mamba SSM", "KAN Network", "JEPA World Model", "Time-LLM", "TTFT", "GNN-RL", "SNN Liquid", "Sparse MoE Router"].includes(algorithm);
    
    // Historical Trades CSV States
    const [tradeFiles, setTradeFiles] = useState<string[]>([]);
    const [selectedTradeFile, setSelectedTradeFile] = useState('');
    const [tradeBarType, setTradeBarType] = useState('time');
    const [tradeBarSize, setTradeBarSize] = useState('1m');
    const [tradeVolumeThreshold, setTradeVolumeThreshold] = useState('10.0');
    const [isCalculatingThreshold, setIsCalculatingThreshold] = useState(false);

    const handleAutoCalculateThreshold = async () => {
        setIsCalculatingThreshold(true);
        try {
            const response = await apiClient.get(`/model-training/optimal-volume-threshold?symbol=${encodeURIComponent(symbol)}`);
            if (response.data && response.data.optimal_threshold) {
                setTradeVolumeThreshold(String(response.data.optimal_threshold));
            }
        } catch (error) {
            console.error("Failed to auto-calculate threshold", error);
        } finally {
            setIsCalculatingThreshold(false);
        }
    };
    const [selectedTradeFeatures, setSelectedTradeFeatures] = useState<string[]>(['cvd', 'buy_volume', 'sell_volume', 'trade_count']);
    const [initialLoadedTradeFeatures, setInitialLoadedTradeFeatures] = useState<string[]>([]);

    // L2 Snapshots States
    const [l2SnapshotFiles, setL2SnapshotFiles] = useState<string[]>([]);
    const [selectedL2File, setSelectedL2File] = useState('');
    const [l2ProcessingMode, setL2ProcessingMode] = useState<'raw' | 'bars'>('raw');

    // Hybrid Deep (L2 + Live Trade) States
    const [isHybridScraping, setIsHybridScraping] = useState(false);
    const [hybridSnapshotFiles, setHybridSnapshotFiles] = useState<string[]>([]);
    const [selectedHybridFile, setSelectedHybridFile] = useState('');
    const [hybridScrapeJob, setHybridScrapeJob] = useState<TrainingJob | null>(null);

    const [selectedHybridDeepTradeFeatures, setSelectedHybridDeepTradeFeatures] = useState<string[]>([
        'cvd', 'buy_volume', 'sell_volume', 'trade_count',
        'aggressor_ratio', 'large_trade_flag', 'vwap_deviation',
    ]);
    const [selectedPlpFeatures, setSelectedPlpFeatures] = useState<string[]>(GET_DEFAULT_MANDATORY_PLP_FEATURES());

    // UI states for Retrain Mode highlighting
    const [retrainModelName, setRetrainModelName] = useState<string>('');
    const [initialLoadedIndicators, setInitialLoadedIndicators] = useState<string[]>([]);
    const [initialLoadedL2Features, setInitialLoadedL2Features] = useState<string[]>([]);
    const [initialLoadedPlpFeatures, setInitialLoadedPlpFeatures] = useState<string[]>([]);
    const [initialAlgorithm, setInitialAlgorithm] = useState<string>('');
    const [isCrossAlgorithmTransfer, setIsCrossAlgorithmTransfer] = useState(false);

    // Merged Dataset States
    const [isIncludeArchived, setIsIncludeArchived] = useState(false);
    const [mergedFile, setMergedFile] = useState<File | null>(null);
    const [isMerging, setIsMerging] = useState(false);
    const [mergedResult, setMergedResult] = useState<any>(null);

    // Phase 3 Studio Pro Tools Modals
    const [showCompareModal, setShowCompareModal] = useState(false);
    const [showPresetsModal, setShowPresetsModal] = useState(false);
    const [showDeployModal, setShowDeployModal] = useState(false);
    const [deployModelId, setDeployModelId] = useState<string | null>(null);
    const { isPhoneMobileUI } = useDeviceProfile();
    const [mobileColumnTab, setMobileColumnTab] = useState<'all' | 'core' | 'neural' | 'data'>(() =>
        typeof document !== 'undefined' && document.documentElement.classList.contains('mobile-phone-ui')
            ? 'core'
            : 'all'
    );
    useEffect(() => {
        if (isPhoneMobileUI && mobileColumnTab === 'all') {
            setMobileColumnTab('core');
        }
    }, [isPhoneMobileUI, mobileColumnTab]);
    const [algoSearchQuery, setAlgoSearchQuery] = useState('');

    const activeDatasetFile =
        dataSource === 'l2_orderbook'
            ? selectedL2File
            : dataSource === 'hybrid_deep'
              ? selectedHybridFile
              : dataSource === 'historical_trades'
                ? selectedTradeFile
                : null;

    const allStudioFeatures = [
        ...selectedIndicators,
        ...selectedL2Features,
        ...selectedTradeFeatures,
        ...selectedPlpFeatures,
        ...selectedAltFeatures,
        ...selectedGodModeFeatures,
    ];

    const handleApplyPresetOrCloneConfig = (snapshot: {
        symbol: string;
        timeframe: string;
        algorithm: string;
        config: Record<string, any>;
    }) => {
        if (snapshot.symbol) setSymbol(snapshot.symbol);
        if (snapshot.timeframe) setTimeframe(snapshot.timeframe);
        if (snapshot.algorithm) setAlgorithm(snapshot.algorithm);
        const cfg = snapshot.config || {};
        if (cfg.dataset_type) setDataSource(cfg.dataset_type);
        if (cfg.exchange) setExchange(cfg.exchange);
        if (typeof cfg.epochs === 'number') setEpochs(cfg.epochs);
        if (typeof cfg.learning_rate === 'number') setLearningRate(cfg.learning_rate);
        if (typeof cfg.max_depth === 'number') setMaxDepth(cfg.max_depth);
        if (cfg.prediction_target) setPredictionTarget(cfg.prediction_target);
        if (cfg.eval_metric) setEvalMetric(cfg.eval_metric);
        if (cfg.split_method) setSplitMethod(cfg.split_method);
        if (typeof cfg.is_auto_retrain === 'boolean') setIsAutoRetrain(cfg.is_auto_retrain);
        if (typeof cfg.retrain_interval_hours === 'number') setRetrainInterval(cfg.retrain_interval_hours);
        if (Array.isArray(cfg.indicators)) setSelectedIndicators(cfg.indicators);
        if (Array.isArray(cfg.l2_features)) setSelectedL2Features(cfg.l2_features);
        if (Array.isArray(cfg.trade_features)) {
            setSelectedTradeFeatures(cfg.trade_features);
            setSelectedHybridDeepTradeFeatures(cfg.trade_features);
        }
        if (Array.isArray(cfg.hybrid_deep_trade_features)) {
            setSelectedHybridDeepTradeFeatures(cfg.hybrid_deep_trade_features);
        }
        if (Array.isArray(cfg.plp_features)) setSelectedPlpFeatures(cfg.plp_features);
        if (Array.isArray(cfg.alt_features)) setSelectedAltFeatures(cfg.alt_features);
    };

    React.useEffect(() => {
        const isRlAlgo = ['MuZero', 'Meta-RL', 'HRL', 'MAPPO'].includes(algorithm);
        if (isRlAlgo && (predictionTarget === 'classification' || predictionTarget === 'regression' || predictionTarget === 'multi_task')) {
            setPredictionTarget('advanced_setup');
        }
    }, [algorithm, predictionTarget]);

    useEffect(() => {
        if (retrainModelId) {
            setIsRetrainMode(true);
            mlModelsService.getModelConfig(retrainModelId).then((config: any) => {
                if (config.model_name) setRetrainModelName(config.model_name);
                if (config.symbol) setSymbol(config.symbol);
                if (config.timeframe) setTimeframe(config.timeframe);
                if (config.algorithm) {
                    setAlgorithm(config.algorithm);
                    setInitialAlgorithm(config.algorithm);
                }
                if (config.config?.indicators) {
                    setSelectedIndicators(config.config.indicators);
                    setInitialLoadedIndicators(config.config.indicators);
                }
                if (config.config?.l2_features) {
                    setSelectedL2Features(config.config.l2_features);
                    setInitialLoadedL2Features(config.config.l2_features);
                }
                if (config.config?.trade_features) {
                    setSelectedTradeFeatures(config.config.trade_features);
                    setSelectedHybridDeepTradeFeatures(config.config.trade_features);
                    setInitialLoadedTradeFeatures(config.config.trade_features);
                }
                if (config.config?.plp_features) {
                    setSelectedPlpFeatures(config.config.plp_features);
                    setInitialLoadedPlpFeatures(config.config.plp_features);
                }
                if (config.config?.alt_features) {
                    setSelectedAltFeatures(config.config.alt_features);
                }
                if (config.config?.dataset_type) setDataSource(config.config.dataset_type);
                if (config.config?.exchange) setExchange(config.config.exchange);
                if (config.config?.epochs) setEpochs(config.config.epochs);
            }).catch(err => {
                console.error("Failed to load retrain config", err);
            });
        }
    }, [retrainModelId]);

    useEffect(() => {
        const ADVANCED_SETUP_SUPPORTED_ALGOS = [
            'LSTM', 'GRU', 'TCN', '1D-CNN', 'DeepLOB', 'Transformer', 
            'PPO-RL', 'SAC-RL', 'DDPG-RL', 'TD3-RL', 'Ensemble Model',
            'MuZero', 'Meta-RL', 'HRL', 'MAPPO',
            'Mamba SSM', 'KAN Network', 'JEPA World Model', 'Time-LLM', 'TTFT', 'GNN-RL', 'SNN Liquid', 'Sparse MoE Router'
        ];
        
        if (predictionTarget === 'advanced_setup' && !ADVANCED_SETUP_SUPPORTED_ALGOS.includes(algorithm)) {
            setPredictionTarget('classification');
        }
    }, [algorithm, predictionTarget]);


    useEffect(() => {
        if (dataSource === 'historical_trades') {
            apiClient.get('/backtest/trade-files').then((res) => {
                setTradeFiles(res.data);
                if (res.data.length > 0 && !selectedTradeFile) {
                    setSelectedTradeFile(res.data[0]);
                }
            }).catch(e => console.error("Failed to load trade files", e));
        }
    }, [dataSource, selectedTradeFile]);

    useEffect(() => {
        if (dataSource === 'l2_orderbook') {
            apiClient.get('/model-training/l2-snapshots').then((res) => {
                setL2SnapshotFiles(res.data);
                if (!selectedL2File) {
                    setSelectedL2File('');
                }
            }).catch(e => console.error("Failed to load L2 snapshots", e));
        }
    }, [dataSource, selectedL2File]);

    useEffect(() => {
        if (dataSource === 'hybrid_deep') {
            apiClient.get('/model-training/hybrid-snapshots').then((res) => {
                setHybridSnapshotFiles(res.data);
            }).catch(e => console.error("Failed to load hybrid snapshots", e));
        }
    }, [dataSource]);

    const handleDeleteL2SnapshotFile = async (e: React.MouseEvent) => {
        e.preventDefault();
        if (!selectedL2File) return;
        if (!confirm(`Are you sure you want to delete ${selectedL2File}?`)) return;
        
        try {
            await apiClient.delete(`/model-training/l2-snapshots/${selectedL2File}`);
            setL2SnapshotFiles(prev => prev.filter(f => f !== selectedL2File));
            setSelectedL2File('');
            alert(`✅ Deleted L2 snapshot: ${selectedL2File}`);
        } catch (error: any) {
            alert(`❌ Failed to delete L2 snapshot: ${error?.response?.data?.detail || error.message}`);
        }
    };

    const MULTI_PARAM_MAP: Record<string, string> = {
        'RSI Multi': '[7, 14, 21]',
        'Stoch Multi': 'k:[9, 14, 21]',
        'ROC Multi': '[10, 20, 50]',
        'CCI Multi': '[14, 20, 40]',
        'WillR Multi': '[14, 28, 50]',
        'MFI Multi': '[14, 21, 50]',
        'MACD Multi': '[12-26, 8-21, 5-13]',
        'EMA Multi': '[9, 21, 50, 200]',
        'SMA Multi': '[10, 20, 50, 200]',
        'ADX Multi': '[14, 28]',
        'Supertrend Multi': '[(7,3), (10,3), (14,2)]',
        'Parabolic SAR Multi': '[0.02, 0.04]',
        'BBANDS Multi': '[20, 50]',
        'ATR Multi': '[7, 14, 21]',
        'Keltner Channel Multi': '[20, 50]',
        'Donchian Channel Multi': '[20, 50]',
        'CMF Multi': '[20, 50]'
    };

    const INDICATOR_CATEGORIES = [
        { name: 'Volume & Order Flow', indicators: ['OBV', 'VWAP', 'CMF', 'ADOSC'] },
        { name: 'Institutional & Price Action', indicators: ['SMC FVG', 'ICT Killzones', 'Order Blocks', 'Market Structure', 'Wick Rejection', 'VWAP_SD'] },
        { name: 'Momentum', indicators: ['RSI', 'Stoch', 'ROC', 'CCI', 'WillR', 'MFI'] },
        { name: 'Trend', indicators: ['MACD', 'EMA', 'SMA', 'ADX', 'Supertrend', 'Parabolic SAR'] },
        { name: 'Volatility', indicators: ['BBANDS', 'ATR', 'Keltner Channel', 'Donchian Channel'] },
        { name: 'Advanced Hedge Fund Modules', indicators: ['Advanced Trend & Momentum', 'Advanced Volume & Flow', 'Advanced Volatility & Risk', 'Advanced Geometric Cycles', 'Advanced Hedge Fund Confluence'] },
        { name: 'Multi-Parameter (Dynamic)', indicators: ['RSI Multi', 'MACD Multi', 'EMA Multi', 'SMA Multi', 'Stoch Multi', 'ROC Multi', 'CCI Multi', 'WillR Multi', 'MFI Multi', 'ADX Multi', 'Supertrend Multi', 'Parabolic SAR Multi', 'BBANDS Multi', 'ATR Multi', 'Keltner Channel Multi', 'Donchian Channel Multi', 'CMF Multi'] }
    ];

    const PRESET_PACKS = [
        { name: 'Institutional', icon: '🏦', list: ['SMC FVG', 'ICT Killzones', 'Order Blocks', 'Market Structure', 'Wick Rejection', 'VWAP_SD'] },
        { name: 'Momentum', icon: '🚀', list: ['RSI', 'ROC', 'Stoch', 'MFI', 'WillR'] },
        { name: 'Trend Focused', icon: '📈', list: ['MACD', 'EMA', 'SMA', 'ADX', 'Supertrend', 'Parabolic SAR'] },
        { name: 'Dynamic (Multi)', icon: '🧠', list: ['RSI Multi', 'MACD Multi', 'EMA Multi', 'ATR Multi'] },
        { name: 'Kitchen Sink', icon: '🏆', list: ['SMC FVG', 'ICT Killzones', 'Order Blocks', 'Market Structure', 'Wick Rejection', 'VWAP_SD', 'RSI', 'Stoch', 'ROC', 'CCI', 'WillR', 'MFI', 'MACD', 'EMA', 'SMA', 'ADX', 'Supertrend', 'Parabolic SAR', 'BBANDS', 'ATR', 'Keltner Channel', 'Donchian Channel', 'OBV', 'VWAP', 'CMF', 'ADOSC', 'Advanced Trend & Momentum', 'Advanced Volume & Flow', 'Advanced Volatility & Risk', 'Advanced Geometric Cycles', 'Advanced Hedge Fund Confluence'] }
    ];
    const ALGORITHM_CATEGORIES = [
        { 
            name: "Econometric & Macro Engines", 
            desc: "Volatility, Regime Shifts & Probabilistic (Forex Core)", 
            algos: [
                { id: 'ARIMA', type: 'Statistical', desc: 'AutoRegressive Integrated Moving Average' },
                { id: 'VAR', type: 'Statistical', desc: 'Vector AutoRegression for multi-variables' },
                { id: 'GARCH', type: 'Volatility', desc: 'Predicts market volatility clustering' },
                { id: 'EGARCH', type: 'Volatility', desc: 'Exponential GARCH for asymmetric shocks' },
                { id: 'NeuralProphet', type: 'Statistical', desc: 'Facebook Prophet with Neural Networks' },
                { id: 'HMM', type: 'Regime', desc: 'Hidden Markov Model for market regimes' },
                { id: 'Markov-Switching', type: 'Regime', desc: 'Detects structural breaks in market' },
                { id: 'Bayesian NN', type: 'Probabilistic', desc: 'Neural Network with uncertainty estimates' }
            ] 
        },
        { 
            name: "Indicator & Tabular Engines", 
            desc: "Fastest. Best for Technical Indicators & L2 Snapshots", 
            algos: [
                { id: 'Random Forest', type: 'Supervised', desc: 'Ensemble of decision trees' },
                { id: 'XGBoost', type: 'Supervised', desc: 'Optimized gradient boosting' },
                { id: 'LightGBM', type: 'Supervised', desc: 'Fast, distributed gradient boosting' },
                { id: 'CatBoost', type: 'Supervised', desc: 'Great for categorical and tabular data' },
                { id: 'TabNet', type: 'Supervised', desc: 'Deep learning for tabular data with attention' }
            ] 
        },
        { 
            name: "Trend & Sequence Memory", 
            desc: "Best for tracking long-term trends & historical patterns", 
            algos: [
                { id: 'LSTM', type: 'Supervised', desc: 'Long Short-Term Memory networks' },
                { id: 'GRU', type: 'Supervised', desc: 'Gated Recurrent Units, faster than LSTM' },
                { id: 'TCN', type: 'Supervised', desc: 'Temporal Convolutional Network' }
            ] 
        },
        { 
            name: "Micro-Pattern & Scalping", 
            desc: "Best for raw Orderbook flow & spatial feature extraction", 
            algos: [
                { id: '1D-CNN', type: 'Supervised', desc: '1D Convolutional Neural Network' },
                { id: 'DeepLOB', type: 'Supervised', desc: 'Deep learning model for Limit Order Books' },
                { id: 'Transformer', type: 'Supervised', desc: 'Attention-based sequence modeling' }
            ] 
        },
        { 
            name: "RL: Active Trading Agents", 
            desc: "Standard self-learning environments (Live/Simulated Trading)", 
            algos: [
                { id: 'PPO-RL', type: 'Reinforcement Learning', desc: 'Proximal Policy Optimization' },
                { id: 'SAC-RL', type: 'Reinforcement Learning', desc: 'Soft Actor-Critic for continuous action' },
                { id: 'A2C-RL', type: 'Reinforcement Learning', desc: 'Advantage Actor-Critic (Fast Baseline)' },
                { id: 'DDPG-RL', type: 'Reinforcement Learning', desc: 'Deep Deterministic Policy Gradient' },
                { id: 'TD3-RL', type: 'Reinforcement Learning', desc: 'Twin Delayed DDPG (Stable Continuous)' },
                { id: 'DQN-RL', type: 'Reinforcement Learning', desc: 'Dueling Double DQN (Discrete actions)' }
            ] 
        },
        { 
            name: "RL: Risk-Aware (Distributional)", 
            desc: "Models that learn the distribution of returns to minimize risk", 
            algos: [
                { id: 'QR-DQN', type: 'Distributional RL', desc: 'Quantile Regression DQN (Risk-Aware)' }
            ] 
        },
        { 
            name: "RL: Offline & Imitation", 
            desc: "Learn from historical or expert trader demonstrations", 
            algos: [
                { id: 'CQL', type: 'Offline RL', desc: 'Conservative Q-Learning (Learn from history)' },
                { id: 'GAIL', type: 'Imitation Learning', desc: 'Generative Adversarial Imitation Learning' }
            ] 
        },
        { 
            name: "RL: Advanced & Model-Based", 
            desc: "Learns internal environment dynamics and meta-strategies", 
            algos: [
                { id: 'MuZero', type: 'Model-Based RL', desc: 'Predicts future market states internally' },
                { id: 'Meta-RL', type: 'Meta-Learning', desc: 'Rapidly adapts to new market regimes' }
            ] 
        },
        { 
            name: "RL: Multi-Agent & Hierarchical", 
            desc: "Complex agent interactions and task delegation", 
            algos: [
                { id: 'HRL', type: 'Hierarchical RL', desc: 'Manager-Worker architecture for risk & execution' },
                { id: 'MAPPO', type: 'Multi-Agent RL', desc: 'Cooperative multi-agent portfolio management' }
            ] 
        },
        { 
            name: "Next-Gen Architectures", 
            desc: "Cutting-edge dynamic neural models", 
            algos: [
                { id: 'Decision-Transformer', type: 'Offline RL', desc: 'Action generation based on target ROI' },
                { id: 'Liquid-NN', type: 'Continuous RNN', desc: 'Dynamically adapts weights during live trading' }
            ] 
        },
        { 
            name: "GOD-TIER AI (Next-Gen)", 
            desc: "Experimental ultra-high-performance architectures", 
            algos: [
                { id: 'Sparse MoE Router', type: 'God-Brain Orchestrator', desc: 'Dynamically routes ticks to the best expert' },
                { id: 'Mamba SSM', type: 'Sequence Model', desc: 'Infinite context window for tick-level data', disabled: true, disabledReason: 'CUDA (NVIDIA GPU) Required' },
                { id: 'KAN Network', type: 'Fractal Math', desc: 'Kolmogorov-Arnold Network for exact math patterns' },
                { id: 'JEPA World Model', type: 'Predictive Latent', desc: 'Joint Embedding Predictive Architecture' },
                { id: 'Time-LLM', type: 'LLM Time-Series', desc: 'Reprogrammed LLM for forecasting' },
                { id: 'TTFT', type: 'Tabular Foundation', desc: 'Temporal Tabular Foundation Models' },
                { id: 'GNN-RL', type: 'Graph RL', desc: 'Graph Neural Networks with Reinforcement Learning' },
                { id: 'SNN Liquid', type: 'Spiking Neural Net', desc: 'Biologically inspired asynchronous event handler' }
            ] 
        },
        { 
            name: "Anomaly Detection", 
            desc: "Unsupervised learning for crash/pump detection", 
            algos: [
                { id: 'Auto-Encoder', type: 'Unsupervised', desc: 'Finds anomalies via reconstruction loss' }
            ] 
        }
    ];
    const TIMEFRAMES = ['1s', '5s', '1m', '5m', '15m', '1h', '4h', '1d'];

    // Auto-scroll logs
    useEffect(() => {
        if (showTerminal && logsEndRef.current) {
            logsEndRef.current.scrollIntoView({ behavior: isThermalGuardActive() ? 'auto' : 'smooth' });
        }
    }, [currentJob?.logs, showTerminal]);

    // Polling logic
    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (isTraining && currentJob && ['PENDING', 'RUNNING'].includes(currentJob.status)) {
            const pollMs = isThermalGuardActive() ? 2000 : 1000;
            interval = setInterval(async () => {
                try {
                    const latestJob = await mlTrainingService.getJobStatus(currentJob.id);
                    setCurrentJob(latestJob);
                    if (['COMPLETED', 'FAILED'].includes(latestJob.status)) {
                        setIsTraining(false);
                        clearInterval(interval);
                    }
                } catch (error) {
                    console.error("Error fetching job status:", error);
                }
            }, pollMs);
        }
        return () => clearInterval(interval);
    }, [isTraining, currentJob?.id, currentJob?.status]);

    // L2 Scraper Polling logic
    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (l2ScrapeJob && ['PENDING', 'RUNNING'].includes(l2ScrapeJob.status)) {
            const pollMs = isThermalGuardActive() ? 2000 : 1000;
            interval = setInterval(async () => {
                try {
                    const latestJob = await mlTrainingService.getJobStatus(l2ScrapeJob.id);
                    setL2ScrapeJob(latestJob);
                    if (['COMPLETED', 'FAILED'].includes(latestJob.status)) {
                        clearInterval(interval);
                        if (latestJob.status === 'COMPLETED' && dataSource === 'l2_orderbook') {
                            apiClient.get('/model-training/l2-snapshots').then((res) => {
                                setL2SnapshotFiles(res.data);
                            }).catch(e => console.error("Failed to load L2 snapshots", e));
                        }
                    }
                } catch (error) {
                    console.error("Error fetching L2 job status:", error);
                }
            }, pollMs);
        }
        return () => clearInterval(interval);
    }, [l2ScrapeJob?.id, l2ScrapeJob?.status, dataSource]);

    // Hybrid Scraper Polling logic
    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (hybridScrapeJob && ['PENDING', 'RUNNING'].includes(hybridScrapeJob.status)) {
            const pollMs = isThermalGuardActive() ? 2000 : 1000;
            interval = setInterval(async () => {
                try {
                    const latestJob = await mlTrainingService.getJobStatus(hybridScrapeJob.id);
                    setHybridScrapeJob(latestJob);
                    if (['COMPLETED', 'FAILED'].includes(latestJob.status)) {
                        clearInterval(interval);
                        if (latestJob.status === 'COMPLETED' && dataSource === 'hybrid_deep') {
                            apiClient.get('/model-training/hybrid-snapshots').then((res) => {
                                setHybridSnapshotFiles(res.data);
                            }).catch(e => console.error("Failed to load hybrid snapshots", e));
                        }
                    }
                } catch (error) {
                    console.error("Error fetching Hybrid job status:", error);
                }
            }, pollMs);
        }
        return () => clearInterval(interval);
    }, [hybridScrapeJob?.id, hybridScrapeJob?.status, dataSource]);

    const handleStartHybridCollector = async (config: any) => {
        try {
            const response = await apiClient.post('/model-training/start-hybrid-collector', {
                symbol: symbol,
                ...config
            });
            setHybridScrapeJob(response.data);
        } catch (error: any) {
            alert(`❌ Failed to start Hybrid Collector: ${error.response?.data?.detail || error.message}`);
        }
    };

    const handleCancelHybridScrape = async () => {
        if (!hybridScrapeJob) return;
        if (!confirm('Are you sure you want to stop the Hybrid Data Collector?')) return;
        try {
            await apiClient.post(`/model-training/jobs/${hybridScrapeJob.id}/cancel`);
            setHybridScrapeJob(prev => prev ? { ...prev, status: 'FAILED', error_message: 'Cancelled by user' } : null);
        } catch (error: any) {
            alert(`Failed to cancel: ${error.message}`);
        }
    };

    const handleDeleteHybridSnapshotFile = async (e: React.MouseEvent) => {
        e.preventDefault();
        if (!selectedHybridFile) return;
        if (!confirm(`Are you sure you want to delete ${selectedHybridFile}?`)) return;
        try {
            await apiClient.delete(`/model-training/hybrid-snapshots/${selectedHybridFile}`);
            setHybridSnapshotFiles(prev => prev.filter(f => f !== selectedHybridFile));
            setSelectedHybridFile('');
            alert(`✅ Deleted Hybrid snapshot: ${selectedHybridFile}`);
        } catch (error: any) {
            alert(`❌ Failed to delete Hybrid snapshot: ${error?.response?.data?.detail || error.message}`);
        }
    };

    const handleToggleIndicator = (ind: string) => {
        setSelectedIndicators(prev => 
            prev.includes(ind) ? prev.filter(i => i !== ind) : [...prev, ind]
        );
    };

    const applyPresetPack = (packList: string[]) => {
        setSelectedIndicators(packList);
    };

    const handleStartL2Collector = async () => {
        try {
            const targetRows = parseInt(manualTargetRows, 10) || targetRowOptions[targetRowsIndex];
            const response = await apiClient.post('/model-training/start-l2-collector', {
                symbol: symbol,
                target_rows: targetRows
            });
            setL2ScrapeJob(response.data);
        } catch (error: any) {
            alert(`❌ Failed to start L2 Collector: ${error.response?.data?.detail || error.message}`);
        }
    };

    const handleCancelL2Scrape = async () => {
        if (!l2ScrapeJob) return;
        if (!confirm('Are you sure you want to stop the L2 data collector?')) return;
        try {
            await apiClient.post(`/model-training/jobs/${l2ScrapeJob.id}/cancel`);
            setL2ScrapeJob(prev => prev ? { ...prev, status: 'FAILED', error_message: 'Cancelled by user' } : null);
        } catch (error: any) {
            alert(`Failed to cancel: ${error.message}`);
        }
    };

    const handleMergeDataset = async () => {
        setIsMerging(true);
        try {
            const res = await mlTrainingService.mergeDataset(symbol, mergedFile);
            setMergedResult(res);
        } catch (error: any) {
            const errorDetail = error?.response?.data?.detail || error.message;
            if (errorDetail.includes("No data sources found")) {
                alert(`⚠️ No historical data available to merge right now. You can skip this step and directly click "Start Training" to use live data!`);
            } else {
                alert(`❌ Merge failed: ${errorDetail}`);
            }
        } finally {
            setIsMerging(false);
        }
    };

    const handleStartTraining = async () => {
        let finalMergedResult = mergedResult;

        if (['l2_orderbook', 'hybrid_deep'].includes(dataSource) && isIncludeArchived && !mergedResult) {
            setIsMerging(true);
            try {
                finalMergedResult = await mlTrainingService.mergeDataset(symbol, mergedFile);
                setMergedResult(finalMergedResult);
            } catch (error: any) {
                const errorDetail = error?.response?.data?.detail || error.message;
                if (errorDetail.includes("No data sources found")) {
                    alert(`⚠️ No archived data found for ${symbol} yet. Starting training with live data only!`);
                    // We can proceed with training without the merged file
                    finalMergedResult = null;
                } else {
                    alert(`❌ Merge failed: ${errorDetail}`);
                    setIsMerging(false);
                    return;
                }
            }
            setIsMerging(false);
        }

        try {
            setIsTraining(true);
            setShowTerminal(true);
            setCurrentJob(null);
            
            // Fix: Send "Tick" instead of the default timeframe if we are using raw unresampled L2 data
            const actualTimeframe = (dataSource === 'l2_orderbook' && l2ProcessingMode === 'raw') ? 'Tick' : timeframe;

            // Hybrid Deep always collects at tick level — no resampling needed
            const hybridDeepTargetRows = parseInt(manualTargetRows, 10) || targetRowOptions[targetRowsIndex];

            const job = await mlTrainingService.startTraining({
                symbol,
                timeframe: (dataSource === 'hybrid_deep' && !isResampleL2) ? 'Tick' : actualTimeframe,
                algorithm,
                config: {
                    indicators: (dataSource === 'ohlcv' || dataSource === 'hybrid' || dataSource === 'historical_trades') ? selectedIndicators : [],
                    epochs,
                    dataset_type: dataSource,
                    use_merged_file: (['l2_orderbook', 'hybrid_deep'].includes(dataSource) && isIncludeArchived && !!finalMergedResult),
                    is_auto_retrain: isAutoRetrain,
                    retrain_interval_hours: isAutoRetrain ? retrainInterval : undefined,
                    enable_ewc: enableEwc,
                    ewc_lambda: ewcLambda,
                    data_lookback_hours: dataLookback,
                    ohlcv_start_date: (dataSource === 'ohlcv' || dataSource === 'hybrid') ? ohlcvStartDate : undefined,
                    ohlcv_end_date: (dataSource === 'ohlcv' || dataSource === 'hybrid') ? ohlcvEndDate : undefined,
                    resample_l2: dataSource === 'hybrid_deep' ? isResampleL2 : (dataSource === 'l2_orderbook' ? (l2ProcessingMode === 'bars') : (dataSource === 'hybrid' ? true : undefined)),
                    prediction_target: predictionTarget,
                    missing_data_strategy: missingDataStrategy,
                    missing_data_threshold: missingDataThreshold,
                    auto_feature_selection: autoFeatureSelection,
                    auto_feature_count: autoFeatureCount,
                    outlier_removal: outlierRemoval,
                    scaling_method: scalingMethod,
                    apply_pca_collinearity: applyPcaCollinearity,
                    apply_shap_selection: applyShapSelection,
                    shap_variance_threshold: shapVarianceThreshold,
                    fractional_diff: fractionalDiff,
                    fractional_d_value: fractionalDValue,
                    fee_threshold: feeThreshold,
                    augmentation_strategy: augmentationStrategy,
                    augmentation_factor: augmentationFactor,
                    augmentation_samples: augmentationSamples,
                    use_clustered_importance: useClusteredImportance,
                    enable_adversarial: enableAdversarial,
                    adversarial_epsilon: adversarialEpsilon,
                    eval_metric: evalMetric,
                    split_method: splitMethod,
                    purge_length: purgeLength,
                    train_ratio: trainRatio,
                    val_ratio: valRatio,
                    test_ratio: testRatio,
                    imbalance_strategy: imbalanceStrategy,
                    forecast_horizon: forecastHorizon,
                    lookback_window: lookbackWindow,
                    learning_rate: learningRate,
                    max_depth: maxDepth,
                    model_name: modelName,
                    initial_balance: initialBalance,
                    commission: tradingFees,
                    slippage: slippage,
                    max_allowed_drawdown: maxAllowedDrawdown,
                    sequence_length: sequenceLength,
                    exchange: exchange,
                    is_deep_training: (dataSource === 'l2_orderbook' || dataSource === 'hybrid' || dataSource === 'historical_trades') ? isDeepTraining : false,
                    target_rows: ((dataSource === 'l2_orderbook' || dataSource === 'hybrid' || dataSource === 'historical_trades') && isDeepTraining)
                        ? (parseInt(manualTargetRows, 10) || targetRowOptions[targetRowsIndex])
                        : (dataSource === 'hybrid_deep' ? hybridDeepTargetRows : 0),
                    l2_features: (dataSource === 'l2_orderbook' || dataSource === 'hybrid' || dataSource === 'hybrid_deep') ? selectedL2Features : [],
                    target_model_id: isRetrainMode ? (retrainModelId || undefined) : undefined,
                    fine_tune: isRetrainMode,
                    is_cross_algorithm_transfer: isCrossAlgorithmTransfer,
                    // Trade CSV params
                    trade_file: dataSource === 'historical_trades' ? selectedTradeFile : undefined,
                    bar_type: dataSource === 'historical_trades' ? tradeBarType : undefined,
                    bar_size: dataSource === 'historical_trades' ? tradeBarSize : undefined,
                    volume_threshold: dataSource === 'historical_trades' ? tradeVolumeThreshold : undefined,
                    trade_features: dataSource === 'historical_trades' ? selectedTradeFeatures : undefined,
                    // L2 Snapshot params (new)
                    l2_snapshot_file: dataSource === 'l2_orderbook' && !isL2Scraping && !isIncludeArchived ? selectedL2File : undefined,
                    l2_processing_mode: dataSource === 'l2_orderbook' && !isL2Scraping ? l2ProcessingMode : undefined,
                    // Hybrid Deep params (new)
                    hybrid_snapshot_file: dataSource === 'hybrid_deep' && !isHybridScraping ? selectedHybridFile : undefined,
                    hybrid_deep_trade_features: dataSource === 'hybrid_deep' ? selectedHybridDeepTradeFeatures : undefined,
                    plp_features: (dataSource === 'hybrid_deep' || dataSource === 'l2_orderbook' || dataSource === 'hybrid') ? selectedPlpFeatures : undefined,
                    // Merged Dataset params (new)
                    merged_file: (['l2_orderbook', 'hybrid_deep'].includes(dataSource) && isIncludeArchived) ? finalMergedResult?.merged_filename : undefined,
                    // Execution strategy params
                    execution_strategy: executionStrategy,
                    iceberg_slices: executionStrategy === 'iceberg' ? icebergSlices : undefined,
                    twap_duration_minutes: executionStrategy === 'twap' ? twapDuration : undefined,
                    // Alternative Data params
                    alt_features: selectedAltFeatures,
                    custom_indicators: customIndicators.filter(ind => ind.isActive),
                    custom_features: customFeatures,
                    asmc_htf: asmcHtf,
                    asmc_ltf: asmcLtf,
                    use_automl: useAutoML,
                    automl_trials: automlTrials,
                    is_ensemble: isEnsemble,
                    ensemble_method: isEnsemble ? ensembleMethod : undefined,
                    base_models: isEnsemble ? baseModels : undefined,
                    meta_model: isEnsemble && ensembleMethod === 'stacking' ? metaModel : undefined,
                    voting_strategy: isEnsemble && ensembleMethod === 'voting' ? votingStrategy : undefined,
                    auto_optimize_weights: isEnsemble && ensembleMethod === 'voting' && votingStrategy === 'soft' ? autoOptimizeWeights : undefined,
                    feature_subspacing: isEnsemble ? featureSubspacing : undefined,
                    rlAlgorithm: isEnsemble && ensembleMethod === 'rl_moe' ? rlAlgorithm : undefined,
                    moeRewardTarget: isEnsemble && ensembleMethod === 'rl_moe' ? moeRewardTarget : undefined,
                    moeMode: isEnsemble && ensembleMethod === 'rl_moe' ? moeMode : undefined,
                    god_mode_features: selectedGodModeFeatures,
                }
            });
            setCurrentJob(job);

            // Auto-open visualizer for live scraping, hybrid, hybrid_deep, but not for RL training
            if (!algorithm.includes('-RL') && (isDeepTraining || dataSource === 'hybrid' || dataSource === 'l2_orderbook' || dataSource === 'hybrid_deep')) {
                setShowVisualizer(true);
            }
        } catch (error) {
            console.error("Failed to start training", error);
            setIsTraining(false);
        }
    };

    const handleCancelTraining = async () => {
        if (!currentJob) return;
        if (!window.confirm("Are you sure you want to stop this training job?")) return;
        
        try {
            await mlTrainingService.cancelTraining(currentJob.id);
            setIsTraining(false);
            setCurrentJob(prev => prev ? { ...prev, status: 'FAILED', error_message: 'Training cancelled by user.' } : null);
        } catch (error) {
            console.error("Failed to cancel training", error);
            alert("Failed to cancel training job.");
        }
    };

    const handleClearL2Cache = async () => {
        if (!window.confirm("Are you sure you want to delete all cached L2 orderbook data? This cannot be undone.")) return;
        try {
            setIsClearing(true);
            const res = await apiClient.delete('/system/prune-l2-data');
            alert(res.data.message || "Cache cleared successfully.");
        } catch (error: any) {
            console.error("Failed to clear L2 cache", error);
            alert("Failed to clear cache: " + (error.response?.data?.detail || error.message));
        } finally {
            setIsClearing(false);
        }
    };

    const handleDeleteTradeFile = async () => {
        if (!selectedTradeFile) return;
        if (!window.confirm(`Are you sure you want to delete ${selectedTradeFile}? This cannot be undone.`)) return;
        
        try {
            const res = await apiClient.delete(`/backtest/trade-files/${selectedTradeFile}`);
            if (res.data.success) {
                const updatedFiles = tradeFiles.filter(f => f !== selectedTradeFile);
                setTradeFiles(updatedFiles);
                if (updatedFiles.length > 0) {
                    setSelectedTradeFile(updatedFiles[0]);
                } else {
                    setSelectedTradeFile('');
                }
                alert(res.data.message || "File deleted successfully");
            }
        } catch (error: any) {
            console.error("Failed to delete trade file", error);
            alert("Failed to delete file: " + (error.response?.data?.detail || error.message));
        }
    };

    const handleSuggestFeatures = async () => {
        try {
            setIsSuggesting(true);
            setSuggestedFeatures([]);
            const res = await apiClient.post('/model-training/suggest-features', { symbol });
            if (res.data.success) {
                setSuggestedFeatures(res.data.suggestions);
                setAnalysisStats({
                    rows: res.data.rows_scanned,
                    features: res.data.analyzed_count
                });
            }
        } catch (error: any) {
            console.error("Failed to suggest features", error);
            alert("Failed to analyze features: " + (error.response?.data?.detail || error.message));
        } finally {
            setIsSuggesting(false);
        }
    };

    const handleToggleL2Feature = (featureInternal: string) => {
        setSelectedL2Features(prev => 
            prev.includes(featureInternal) ? prev.filter(f => f !== featureInternal) : [...prev, featureInternal]
        );
    };

    const handleToggleTradeFeature = (featureInternal: string) => {
        setSelectedTradeFeatures(prev =>
            prev.includes(featureInternal) ? prev.filter(f => f !== featureInternal) : [...prev, featureInternal]
        );
    };

    const handleToggleHybridDeepTradeFeature = (featureInternal: string) => {
        setSelectedHybridDeepTradeFeatures(prev =>
            prev.includes(featureInternal) ? prev.filter(f => f !== featureInternal) : [...prev, featureInternal]
        );
    };

    // Snap a raw number to the nearest preset index
    const snapToNearestPreset = (value: number): number => {
        let closestIdx = 0;
        let closestDiff = Math.abs(targetRowOptions[0] - value);
        for (let i = 1; i < targetRowOptions.length; i++) {
            const diff = Math.abs(targetRowOptions[i] - value);
            if (diff < closestDiff) { closestDiff = diff; closestIdx = i; }
        }
        return closestIdx;
    };

    // Handle the manual number input
    const handleManualRowInput = (raw: string) => {
        setManualTargetRows(raw);
        const num = parseInt(raw.replace(/,/g, ''), 10);
        if (!isNaN(num) && num > 0) {
            const clamped = Math.max(1, Math.min(100_000_000, num));
            setTargetRowsIndex(snapToNearestPreset(clamped));
        }
    };

    // When slider moves, keep the manual input in sync
    const handleSliderChange = (idx: number) => {
        setTargetRowsIndex(idx);
        setManualTargetRows(String(targetRowOptions[idx]));
    };

    return (
        <div data-viewport-lock={!isPhoneMobileUI ? 'true' : undefined} className={`cosmo-studio-root h-full flex flex-col ${isPhoneMobileUI ? 'space-y-1.5' : 'space-y-2.5'} relative overflow-hidden`}>
            {isPhoneMobileUI ? (
                /* ── Dedicated 9:16 Portrait Phone Header + Swipeable Telemetry Strip (Zero effect on PC/Tablet) ── */
                <div className="cosmo-studio-mobile-top flex flex-col gap-1.5 flex-shrink-0 z-20">
                    {/* Strip 1: Compact Title + Status + Quick Action Pills */}
                    <div className="px-2 py-1.5 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 shadow-sm space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-500/35 flex items-center justify-center flex-shrink-0">
                                    <BrainCircuit className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400" />
                                </div>
                                <h2 className="text-[11px] font-bold text-slate-900 dark:text-white tracking-tight truncate">
                                    {isRetrainMode ? 'Fine-Tune Studio' : 'Crypto ML Studio'}
                                </h2>
                            </div>
                            <span className={`shrink-0 px-1.5 py-[2px] rounded text-[8.5px] font-mono font-bold uppercase tracking-wider border leading-none ${
                                isTraining
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                                    : isRetrainMode
                                        ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                            }`}>
                                {isTraining ? 'TRAINING' : isRetrainMode ? 'FINE-TUNE' : 'READY'}
                            </span>
                        </div>

                        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                            {currentJob && (
                                <button
                                    type="button"
                                    onClick={() => setShowTerminal(true)}
                                    className="shrink-0 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase flex items-center gap-1 bg-slate-100 dark:bg-[#0B1120] text-cyan-600 dark:text-cyan-300 border border-slate-200 dark:border-slate-800 cursor-pointer whitespace-nowrap"
                                >
                                    <Terminal className="w-3 h-3 shrink-0" /> {currentJob.progress.toFixed(0)}%
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowCompareModal(true)}
                                className="flex-1 shrink-0 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase flex items-center justify-center gap-1 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 cursor-pointer whitespace-nowrap"
                            >
                                <GitCompare className="w-3 h-3 shrink-0" /> Compare
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowPresetsModal(true)}
                                className="flex-1 shrink-0 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase flex items-center justify-center gap-1 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 cursor-pointer whitespace-nowrap"
                            >
                                <Bookmark className="w-3 h-3 shrink-0" /> Presets
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setDeployModelId(currentJob?.output_model_id || null);
                                    setShowDeployModal(true);
                                }}
                                className="flex-1 shrink-0 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase flex items-center justify-center gap-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 cursor-pointer whitespace-nowrap"
                            >
                                <Rocket className="w-3 h-3 shrink-0" /> Deploy
                            </button>
                        </div>
                    </div>

                    {/* Strip 2: Single-Line Horizontal Swipeable Telemetry Chips + Worker Queue ETA */}
                    <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar px-0.5">
                        <div className="shrink-0">
                            <WorkerQueueEtaBanner isTraining={isTraining} />
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-[3px] rounded-lg bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 text-[9.5px] font-mono font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            <span className="text-cyan-500">{symbol.replace(/:.*/, '')}</span>
                            <span className="text-slate-400">·</span>
                            <span>{timeframe}</span>
                        </span>
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-[3px] rounded-lg bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 text-[9.5px] font-mono font-semibold text-indigo-600 dark:text-indigo-300 whitespace-nowrap">
                            <span>{isEnsemble ? `Ens (${ensembleMethod.toUpperCase()})` : algorithm}</span>
                            <span className="text-slate-400">·</span>
                            <span>{useAutoML ? `Optuna ${automlTrials}` : `${epochs}ep`}</span>
                        </span>
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-[3px] rounded-lg bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 text-[9.5px] font-mono font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            <span>{allStudioFeatures.length} Signals</span>
                            {applyShapSelection && <span>· SHAP</span>}
                        </span>
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-[3px] rounded-lg bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 text-[9.5px] font-mono font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            <span>{trainRatio}/{valRatio}/{testRatio}</span>
                            <span className="text-slate-400">·</span>
                            <span>L{lookbackWindow}→H+{forecastHorizon}</span>
                        </span>
                    </div>

                    {/* Strip 3: Native 3-Step Segmented Stage Tabs */}
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80">
                        {[
                            { id: 'core', label: '01 Core' },
                            { id: 'neural', label: '02 Neural' },
                            { id: 'data', label: `03 Data (${allStudioFeatures.length})` },
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setMobileColumnTab(t.id as any)}
                                className={`py-1.5 px-1 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wide whitespace-nowrap truncate transition-colors cursor-pointer ${
                                    mobileColumnTab === t.id
                                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40 shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400 border border-transparent'
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                </div>
            ) : (
            <>
            {/* Pro SaaS Command Header */}
            <header className="cosmo-studio-header flex flex-wrap items-center justify-between gap-2.5 z-20 px-3 py-2.5 rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 shadow-sm flex-shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-500/35 flex items-center justify-center flex-shrink-0">
                        <BrainCircuit className="w-4 h-4 text-cyan-500 dark:text-cyan-400" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">
                                {isRetrainMode ? 'Incremental Model Retraining Studio' : 'Crypto ML Training & Feature Engineering Desk'}
                            </h2>
                            <span className={`px-2 py-0.5 rounded-md text-[9px] font-mono font-bold uppercase tracking-wider border ${
                                isTraining
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                                    : isRetrainMode
                                        ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                            }`}>
                                {isTraining ? 'TRAINING ACTIVE' : isRetrainMode ? 'FINE-TUNE MODE' : 'PIPELINE READY'}
                            </span>
                        </div>
                        <div className="cosmo-studio-header-sub text-slate-500 dark:text-slate-400 text-[11px] truncate mt-0.5">
                            {isRetrainMode ? (
                                <>
                                    Target Checkpoint: <span className="text-purple-600 dark:text-purple-300 font-mono font-bold">{retrainModelName || retrainModelId}</span> · Append features or transfer weights
                                </>
                            ) : (
                                'Synchronized L2 Orderbook, AggTrade Tick & Multi-Timeframe OHLCV Neural Pipeline'
                            )}
                        </div>
                    </div>
                </div>

                {/* Phase 3 Studio Pro Action Bar */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <WorkerQueueEtaBanner isTraining={isTraining} />
                    {currentJob && (
                        <button
                            type="button"
                            onClick={() => setShowTerminal(true)}
                            className="px-3 h-8 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 bg-slate-100 dark:bg-[#0B1120] hover:border-cyan-500/45 text-cyan-600 dark:text-cyan-300 border border-slate-200 dark:border-slate-800 transition-colors cursor-pointer"
                        >
                            <Terminal className="w-3.5 h-3.5" /> Console ({currentJob.progress.toFixed(0)}%)
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setShowCompareModal(true)}
                        className="px-3 h-8 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 transition-colors cursor-pointer"
                    >
                        <GitCompare className="w-3.5 h-3.5" /> Compare &amp; Replay
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowPresetsModal(true)}
                        className="px-3 h-8 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 transition-colors cursor-pointer"
                    >
                        <Bookmark className="w-3.5 h-3.5" /> Presets / Clone
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setDeployModelId(currentJob?.output_model_id || null);
                            setShowDeployModal(true);
                        }}
                        className="px-3 h-8 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 transition-colors cursor-pointer"
                    >
                        <Rocket className="w-3.5 h-3.5" /> 1-Click Deploy
                    </button>
                </div>
            </header>

            {/* Institutional Pipeline Telemetry KPI Ribbon */}
            <div className="cosmo-studio-kpi-ribbon grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 flex-shrink-0">
                <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
                    <div className="min-w-0">
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">01 · Target Asset</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white font-mono truncate block">{symbol} · {timeframe}</span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/25">
                        {exchange}
                    </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
                    <div className="min-w-0">
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">02 · Neural Engine</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate block">
                            {isEnsemble ? `Ensemble (${ensembleMethod.toUpperCase()})` : algorithm}
                        </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
                        {useAutoML ? `Optuna ${automlTrials}` : `${epochs} ep`}
                    </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
                    <div className="min-w-0">
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">03 · Data &amp; Split</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white font-mono truncate block">
                            {dataSource.replace('_', ' ').toUpperCase()}
                        </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                        {trainRatio}/{valRatio}/{testRatio}
                    </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
                    <div className="min-w-0">
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">04 · Feature Matrix</span>
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 font-mono truncate block">
                            {allStudioFeatures.length} Active Signals
                        </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/25">
                        {applyShapSelection ? `SHAP ${(shapVarianceThreshold * 100).toFixed(0)}%` : 'RAW'}
                    </span>
                </div>
                <div className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
                    <div className="min-w-0">
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">05 · Horizon &amp; Guard</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white font-mono truncate block">
                            L:{lookbackWindow} → H:+{forecastHorizon}
                        </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-500/10 text-amber-600 dark:text-amber-300 border border-amber-500/25 uppercase">
                        {evalMetric}
                    </span>
                </div>
            </div>

            {/* Mobile / Tablet Column Focus Switcher (< lg) */}
            <div className="flex lg:hidden items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 flex-shrink-0 overflow-x-auto hide-scrollbar">
                {[
                    { id: 'all', label: 'All Stages' },
                    { id: 'core', label: '01 · Core & Split' },
                    { id: 'neural', label: '02 · Neural Engine' },
                    { id: 'data', label: '03 · Data & Features' },
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setMobileColumnTab(t.id as any)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                            mobileColumnTab === t.id
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>
            </>
            )}

            <div className="flex-1 flex flex-col min-h-0 relative z-10">
                {/* Configuration Workbench */}
                <div className={`cosmo-studio-workbench w-full flex flex-col bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/80 ${isPhoneMobileUI ? 'rounded-xl p-1.5' : 'rounded-2xl p-3.5 laptop:p-3'} shadow-sm relative overflow-hidden h-full`}>
                    <div className={isPhoneMobileUI ? 'flex flex-col flex-1 min-h-0 overflow-hidden' : 'grid grid-cols-1 lg:grid-cols-3 gap-4 laptop:gap-3.5 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden'}>
                        {/* COLUMN 1: Core Parameters */}
                        <div className={`${mobileColumnTab !== 'all' && mobileColumnTab !== 'core' ? 'hidden lg:flex' : 'flex'} flex-col ${isPhoneMobileUI ? 'h-full min-h-0 rounded-xl' : 'lg:h-full rounded-2xl'} bg-slate-50/60 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800/90 border-t-2 border-t-cyan-500 overflow-hidden`}>
                            <div className="cosmo-studio-col-header px-4 py-3 bg-slate-100/80 dark:bg-[#070B14] border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between flex-shrink-0 relative z-20">
                                <h3 className="text-xs font-bold text-cyan-600 dark:text-cyan-400 flex items-center gap-2 uppercase tracking-wider">
                                    <Settings className="w-4 h-4" /> 01 · Core Parameters &amp; Split
                                </h3>
                                <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                                    {predictionTarget.toUpperCase()}
                                </span>
                            </div>
                            <div className={`cosmo-studio-col-body ${isPhoneMobileUI ? 'p-2.5 space-y-3.5 touch-pan-y' : 'p-4 space-y-5'} flex-1 min-h-0 overflow-y-auto custom-scrollbar h-full`}>
                                <div className={`grid ${isPhoneMobileUI ? 'grid-cols-1 gap-2.5' : 'grid-cols-2 gap-4 items-end'}`}>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Asset & Exchange</label>
                                <div className={isTraining ? 'opacity-50 pointer-events-none' : ''}>
                                    <HeatmapSymbolSelector 
                                        compact={isPhoneMobileUI}
                                        fullWidth={isPhoneMobileUI}
                                        symbol={symbol} 
                                        exchange={exchange} 
                                        onSymbolChange={setSymbol} 
                                        onExchangeChange={setExchange} 
                                    />
                                </div>
                            </div>
                            <LiveMarketPulse symbol={symbol} exchange={exchange} />
                        </div>
                        
                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Custom Model Name (Optional)</label>
                            <input 
                                type="text" 
                                value={modelName} 
                                onChange={e => setModelName(e.target.value)}
                                disabled={isTraining}
                                className="w-full bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/50 outline-none transition-colors disabled:opacity-50 placeholder-slate-400 dark:placeholder-slate-500"
                                placeholder="e.g., BTC_Scalper_V1"
                            />
                        </div>

                        <TargetSelection 
                            predictionTarget={predictionTarget}
                            setPredictionTarget={setPredictionTarget}
                            isTraining={isTraining}
                            selectedAlgorithm={algorithm}
                        />

                        <ForecastConfigurator
                            forecastHorizon={forecastHorizon}
                            setForecastHorizon={setForecastHorizon}
                            lookbackWindow={lookbackWindow}
                            setLookbackWindow={setLookbackWindow}
                        />

                        <EvaluationMetricSelector
                            predictionTarget={predictionTarget}
                            evalMetric={evalMetric}
                            setEvalMetric={setEvalMetric}
                        />

                        {(dataSource === 'ohlcv' || dataSource === 'hybrid' || ((dataSource === 'l2_orderbook' || dataSource === 'hybrid_deep') && isResampleL2)) && (
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Candle Interval</label>
                                <div className="grid grid-cols-5 gap-2">
                                {TIMEFRAMES.map(tf => (
                                    <button
                                        key={tf}
                                        disabled={isTraining}
                                        onClick={() => setTimeframe(tf)}
                                        className={`py-2 rounded-xl text-sm font-bold transition-all duration-300 ${timeframe === tf ? 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-400 border border-cyan-500/50 dark:border-cyan-400/50 shadow-[0_0_15px_rgba(34,211,238,0.2)] dark:shadow-[0_0_15px_rgba(34,211,238,0.3)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20'}`}
                                    >
                                        {tf}
                                    </button>
                                ))}
                            </div>
                        </div>
                        )}

                        {(dataSource === 'l2_orderbook' && !isResampleL2) && (
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Snapshot Interval (Sampling Rate)</label>
                                <div className="grid grid-cols-5 gap-2">
                                {['100ms', '500ms', '1s', '5s', 'Tick'].map(tf => (
                                    <button
                                        key={tf}
                                        disabled={isTraining}
                                        onClick={() => {
                                            setTimeframe(tf);
                                            setIsResampleL2(tf !== 'Tick');
                                        }}
                                        className={`py-2 rounded-xl text-sm font-bold transition-all duration-300 ${timeframe === tf ? 'bg-purple-500/15 dark:bg-purple-500/20 text-purple-700 dark:text-purple-400 border border-purple-500/50 dark:border-purple-400/50 shadow-[0_0_15px_rgba(168,85,247,0.2)] dark:shadow-[0_0_15px_rgba(168,85,247,0.3)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20'}`}
                                    >
                                        {tf}
                                    </button>
                                ))}
                            </div>
                        </div>
                        )}
                        
                        {/* Data Preprocessing & Cleaning */}
                        <div className="mt-6 pt-6 border-t border-slate-200 dark:border-white/10">
                            <h4 className="text-xs font-bold text-teal-600 dark:text-teal-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                <Activity className="w-4 h-4" /> Data Preprocessing
                            </h4>
                            
                            <div className="space-y-4">
                                {/* Missing Data Strategy */}
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1.5 uppercase">Missing Data Handling</label>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[
                                            { id: 'drop', label: 'Drop Rows' },
                                            { id: 'ffill', label: 'Forward Fill' },
                                            { id: 'mean', label: 'Fill Mean' }
                                        ].map(opt => (
                                            <button
                                                key={opt.id}
                                                disabled={isTraining}
                                                onClick={() => setMissingDataStrategy(opt.id)}
                                                className={`py-1.5 rounded-lg text-xs font-bold transition-all ${missingDataStrategy === opt.id ? 'bg-teal-500/15 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/50 shadow-[0_0_10px_rgba(20,184,166,0.15)] dark:shadow-[0_0_10px_rgba(20,184,166,0.2)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-white/5 hover:bg-slate-100 dark:hover:bg-white/10'}`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Outlier Removal */}
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1.5 uppercase">Outlier Filtering</label>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[
                                            { id: 'none', label: 'None' },
                                            { id: 'zscore', label: 'Z-Score (>3σ)' },
                                            { id: 'iqr', label: 'IQR Clipping' }
                                        ].map(opt => (
                                            <button
                                                key={opt.id}
                                                disabled={isTraining}
                                                onClick={() => setOutlierRemoval(opt.id)}
                                                className={`py-1.5 rounded-lg text-xs font-bold transition-all ${outlierRemoval === opt.id ? 'bg-teal-500/15 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/50 shadow-[0_0_10px_rgba(20,184,166,0.15)] dark:shadow-[0_0_10px_rgba(20,184,166,0.2)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-white/5 hover:bg-slate-100 dark:hover:bg-white/10'}`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Scaling Method */}
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1.5 uppercase">Feature Scaling</label>
                                    <div className="grid grid-cols-4 gap-2">
                                        {[
                                            { id: 'none', label: 'None' },
                                            { id: 'standard', label: 'Standard' },
                                            { id: 'minmax', label: 'MinMax' },
                                            { id: 'robust', label: 'Robust' }
                                        ].map(opt => (
                                            <button
                                                key={opt.id}
                                                disabled={isTraining}
                                                onClick={() => setScalingMethod(opt.id)}
                                                className={`py-1.5 rounded-lg text-xs font-bold transition-all ${scalingMethod === opt.id ? 'bg-teal-500/15 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/50 shadow-[0_0_10px_rgba(20,184,166,0.15)] dark:shadow-[0_0_10px_rgba(20,184,166,0.2)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-white/5 hover:bg-slate-100 dark:hover:bg-white/10'}`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                    <p className="text-[10px] text-slate-500 mt-1.5 font-medium leading-tight">
                                        💡 Note: Deep Learning models use MinMax automatically if none is selected.
                                    </p>
                                </div>
                                
                                {/* 🚀 Smart Feature Selection (Phase 3) */}
                                <div className="p-3 bg-purple-50 dark:bg-purple-500/5 border border-purple-200 dark:border-purple-500/20 rounded-xl space-y-3">
                                    <h4 className="text-xs font-bold text-purple-700 dark:text-purple-400 flex items-center justify-between">
                                        <span className="flex items-center gap-2"><Target className="w-4 h-4" /> Smart Feature Selection</span>
                                        <button
                                            onClick={(e) => {
                                                e.preventDefault();
                                                setApplyPcaCollinearity(true);
                                                setApplyShapSelection(true);
                                                setShapVarianceThreshold(0.95);
                                            }}
                                            className="text-[10px] px-2 py-1 bg-purple-500 hover:bg-purple-400 text-white rounded font-bold shadow-lg shadow-purple-500/30 transition-all"
                                        >
                                            Auto-Optimize
                                        </button>
                                    </h4>
                                    
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">Collinearity Filter (PCA)</span>
                                            <span className="text-[9px] text-slate-500">Drops features with &gt;95% correlation to reduce noise.</span>
                                        </div>
                                        <button
                                            onClick={(e) => { e.preventDefault(); setApplyPcaCollinearity(!applyPcaCollinearity); }}
                                            className={`w-10 h-5 rounded-full transition-colors relative ${applyPcaCollinearity ? 'bg-purple-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                                        >
                                            <div className={`w-3.5 h-3.5 bg-white rounded-full absolute top-0.5 transition-transform ${applyPcaCollinearity ? 'translate-x-5.5 left-0.5' : 'translate-x-0.5'}`} style={{ transform: applyPcaCollinearity ? 'translateX(22px)' : 'translateX(2px)' }} />
                                        </button>
                                    </div>
                                    
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">SHAP Value Extraction</span>
                                            <span className="text-[9px] text-slate-500">Trains lightweight XGBoost to pick features with predictive power.</span>
                                        </div>
                                        <button
                                            onClick={(e) => { e.preventDefault(); setApplyShapSelection(!applyShapSelection); }}
                                            className={`w-10 h-5 rounded-full transition-colors relative ${applyShapSelection ? 'bg-purple-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                                        >
                                            <div className={`w-3.5 h-3.5 bg-white rounded-full absolute top-0.5 transition-transform ${applyShapSelection ? 'translate-x-5.5 left-0.5' : 'translate-x-0.5'}`} style={{ transform: applyShapSelection ? 'translateX(22px)' : 'translateX(2px)' }} />
                                        </button>
                                    </div>

                                    {applyShapSelection && (
                                        <div className="pt-2 border-t border-purple-200 dark:border-purple-500/10">
                                            <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                                                <span>Variance Explained Threshold</span>
                                                <span className="text-purple-600 dark:text-purple-400 font-bold">{(shapVarianceThreshold * 100).toFixed(0)}%</span>
                                            </div>
                                            <input 
                                                type="range" min="0.50" max="0.99" step="0.01"
                                                value={shapVarianceThreshold} 
                                                onChange={(e) => setShapVarianceThreshold(parseFloat(e.target.value))}
                                                className="w-full accent-purple-500 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer"
                                            />
                                        </div>
                                    )}

                                    <div className="pt-2 border-t border-purple-200 dark:border-purple-500/10">
                                        <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                                            <span>Missing Data Dropout Threshold</span>
                                            <span className="text-purple-600 dark:text-purple-400 font-bold">{(missingDataThreshold * 100).toFixed(0)}%</span>
                                        </div>
                                        <input 
                                            type="range" min="0.05" max="0.50" step="0.01"
                                            value={missingDataThreshold} 
                                            onChange={(e) => setMissingDataThreshold(parseFloat(e.target.value))}
                                            className="w-full accent-purple-500 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer"
                                        />
                                        <p className="text-[9px] text-slate-500 mt-1">Drops features with &gt;{(missingDataThreshold * 100).toFixed(0)}% missing data (protects sparse features like volume).</p>
                                    </div>
                                    <div className="pt-2 border-t border-purple-200 dark:border-purple-500/10 flex items-center justify-between">
                                        <div>
                                            <span className="text-[10px] text-slate-600 dark:text-slate-400 block mb-0.5">Auto Feature Selection</span>
                                            <span className="text-[9px] text-slate-500 block">RF+MI Hybrid Rank (Prevents Overfitting)</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setAutoFeatureSelection(!autoFeatureSelection)}
                                            className={`relative inline-flex h-4 w-8 items-center rounded-full transition-colors focus:outline-none ${autoFeatureSelection ? 'bg-purple-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                                        >
                                            <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${autoFeatureSelection ? 'translate-x-4' : 'translate-x-1'}`} />
                                        </button>
                                    </div>
                                    {autoFeatureSelection && (
                                        <div className="pt-1">
                                            <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                                                <span>Target Feature Count</span>
                                                <span className="text-purple-600 dark:text-purple-400 font-bold">{autoFeatureCount}</span>
                                            </div>
                                            <input 
                                                type="range" min="10" max="150" step="10"
                                                value={autoFeatureCount} 
                                                onChange={(e) => setAutoFeatureCount(parseInt(e.target.value))}
                                                className="w-full accent-purple-500 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer"
                                            />
                                        </div>
                                    )}
                                </div>
                                
                                <FractionalDiffConfig 
                                    fractionalDiff={fractionalDiff}
                                    setFractionalDiff={setFractionalDiff}
                                    fractionalDValue={fractionalDValue}
                                    setFractionalDValue={setFractionalDValue}
                                />
                                
                                <DataAugmentationConfig
                                    augmentationStrategy={augmentationStrategy}
                                    setAugmentationStrategy={setAugmentationStrategy}
                                    augmentationFactor={augmentationFactor}
                                    setAugmentationFactor={setAugmentationFactor}
                                    augmentationSamples={augmentationSamples}
                                    setAugmentationSamples={setAugmentationSamples}
                                />
                                
                                <ClusterImportanceToggle 
                                    useClusteredImportance={useClusteredImportance}
                                    setUseClusteredImportance={setUseClusteredImportance}
                                />
                                
                                <AdversarialTrainingConfig 
                                    enableAdversarial={enableAdversarial}
                                    setEnableAdversarial={setEnableAdversarial}
                                    adversarialEpsilon={adversarialEpsilon}
                                    setAdversarialEpsilon={setAdversarialEpsilon}
                                />
                            </div>
                        </div>

                        {/* Dataset Split Configuration */}
                        <div className="mt-6 pt-6 border-t border-white/10">
                            <DatasetSplitConfig
                                splitMethod={splitMethod}
                                setSplitMethod={setSplitMethod}
                                trainRatio={trainRatio}
                                setTrainRatio={setTrainRatio}
                                valRatio={valRatio}
                                setValRatio={setValRatio}
                                testRatio={testRatio}
                                setTestRatio={setTestRatio}
                                imbalanceStrategy={imbalanceStrategy}
                                setImbalanceStrategy={setImbalanceStrategy}
                                purgeLength={purgeLength}
                                setPurgeLength={setPurgeLength}
                            />
                        </div>
                        
                            </div>
                        </div>

                        {/* COLUMN 2: Neural Architecture */}
                        <div className={`${mobileColumnTab !== 'all' && mobileColumnTab !== 'neural' ? 'hidden lg:flex' : 'flex'} flex-col ${isPhoneMobileUI ? 'h-full min-h-0 rounded-xl' : 'lg:h-full rounded-2xl'} bg-slate-50/60 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800/90 border-t-2 border-t-indigo-500 overflow-hidden`}>
                            <div className="cosmo-studio-col-header px-4 py-3 bg-slate-100/80 dark:bg-[#070B14] border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between flex-shrink-0 relative z-20">
                                <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-2 uppercase tracking-wider">
                                    <Cpu className="w-4 h-4" /> 02 · Neural Architecture
                                </h3>
                                <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/25 truncate max-w-[140px]">
                                    {isEnsemble ? `Ensemble (${ensembleMethod})` : algorithm}
                                </span>
                            </div>
                            <div className={`cosmo-studio-col-body ${isPhoneMobileUI ? 'p-2.5 space-y-3.5 touch-pan-y' : 'p-4 space-y-5'} flex-1 min-h-0 overflow-y-auto custom-scrollbar h-full`}>

                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Algorithm Engine</label>
                                {isRetrainMode && (
                                    <div className="flex items-center gap-2 bg-purple-100 dark:bg-purple-500/10 px-2 py-1 rounded-lg border border-purple-300 dark:border-purple-500/30" title="Transfer knowledge to a different architecture">
                                        <Layers className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                                        <span className="text-[10px] font-bold text-purple-700 dark:text-purple-400 uppercase tracking-widest">Cross-Algo Transfer</span>
                                        <button
                                            onClick={() => {
                                                if (isCrossAlgorithmTransfer) {
                                                    setAlgorithm(initialAlgorithm);
                                                }
                                                setIsCrossAlgorithmTransfer(!isCrossAlgorithmTransfer);
                                            }}
                                            disabled={isTraining}
                                            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${isCrossAlgorithmTransfer ? 'bg-purple-500' : 'bg-slate-300 dark:bg-slate-600'} ${isTraining ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        >
                                            <span className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform ${isCrossAlgorithmTransfer ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
                                        </button>
                                    </div>
                                )}
                            </div>
                            
                            {isCrossAlgorithmTransfer && (
                                <motion.div 
                                    initial={{ opacity: 0, height: 0 }} 
                                    animate={{ opacity: 1, height: 'auto' }}
                                    className="mb-4 p-3 bg-purple-50 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/30 rounded-xl"
                                >
                                    <p className="text-[10px] text-purple-700 dark:text-purple-300 font-medium leading-relaxed">
                                        <span className="font-bold">Transfer Learning Hub:</span> You are transferring weights/knowledge from <strong className="text-slate-900 dark:text-white">{initialAlgorithm}</strong> to a new architecture. Select your target engine below.
                                        Supported pairs: PPO ↔ SAC, LSTM ↔ GRU, TCN ↔ 1D-CNN, XGBoost ↔ LightGBM, CQL ↔ SAC, A2C ↔ PPO, DDPG ↔ TD3.
                                    </p>
                                </motion.div>
                            )}
                            
                            <EnsembleBuilder
                                isEnsemble={isEnsemble}
                                setIsEnsemble={setIsEnsemble}
                                ensembleMethod={ensembleMethod}
                                setEnsembleMethod={setEnsembleMethod}
                                baseModels={baseModels}
                                setBaseModels={setBaseModels}
                                metaModel={metaModel}
                                setMetaModel={setMetaModel}
                                votingStrategy={votingStrategy}
                                setVotingStrategy={setVotingStrategy}
                                autoOptimizeWeights={autoOptimizeWeights}
                                setAutoOptimizeWeights={setAutoOptimizeWeights}
                                featureSubspacing={featureSubspacing}
                                setFeatureSubspacing={setFeatureSubspacing}
                                disabled={isTraining}
                                rlAlgorithm={rlAlgorithm}
                                setRlAlgorithm={setRlAlgorithm}
                                moeRewardTarget={moeRewardTarget}
                                setMoeRewardTarget={setMoeRewardTarget}
                                moeMode={moeMode}
                                setMoeMode={setMoeMode}
                            />

                            <AnimatePresence>
                                {!isEnsemble && (
                                    <motion.div 
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        className="space-y-3 mt-4"
                                    >
                                        <div className="relative">
                                            <input
                                                type="text"
                                                value={algoSearchQuery}
                                                onChange={(e) => setAlgoSearchQuery(e.target.value)}
                                                placeholder="Filter 30+ neural architectures (e.g., XGBoost, PPO, Mamba)..."
                                                className="w-full h-8 px-3 rounded-xl text-xs bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500/50"
                                            />
                                        </div>
                                        <div className="space-y-4 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                                        {ALGORITHM_CATEGORIES.map(category => {
                                            const q = algoSearchQuery.trim().toLowerCase();
                                            const visibleAlgos = q
                                                ? category.algos.filter(a => a.id.toLowerCase().includes(q) || a.type.toLowerCase().includes(q) || a.desc.toLowerCase().includes(q))
                                                : category.algos;
                                            if (visibleAlgos.length === 0) return null;
                                            return (
                                            <div key={category.name} className="space-y-2">
                                                <div>
                                                    <h4 className="text-[10px] font-black text-cyan-600 dark:text-cyan-400 uppercase tracking-widest">{category.name}</h4>
                                                    <p className="text-[10px] text-slate-500 font-medium">{category.desc}</p>
                                                </div>
                                                <div className="grid grid-cols-1 gap-2">
                                                    {visibleAlgos.map(algo => (
                                                        <div 
                                                            key={algo.id} 
                                                            onClick={() => {
                                                                if ((algo as any).disabled) {
                                                                    alert((algo as any).disabledReason || "This algorithm is currently disabled.");
                                                                    return;
                                                                }
                                                                if (!isTraining) {
                                                                    if (isRetrainMode && !isCrossAlgorithmTransfer && algo.id !== initialAlgorithm) {
                                                                        return; // Prevent changing if transfer mode is off
                                                                    }
                                                                    setAlgorithm(algo.id);
                                                                }
                                                            }}
                                                            className={`flex items-start p-3 rounded-xl border cursor-pointer transition-all duration-300 relative overflow-hidden ${algorithm === algo.id ? (isRetrainMode && initialAlgorithm === algo.id ? 'border-purple-500 dark:border-purple-400 bg-purple-500/15 dark:bg-purple-500/20 shadow-[0_0_20px_rgba(168,85,247,0.2)] dark:shadow-[0_0_20px_rgba(168,85,247,0.3)]' : 'border-purple-500 bg-purple-500/10 shadow-[0_0_15px_rgba(168,85,247,0.12)] dark:shadow-[0_0_15px_rgba(168,85,247,0.15)]') : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10'} ${isTraining || (isRetrainMode && !isCrossAlgorithmTransfer && algo.id !== initialAlgorithm) || (algo as any).disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                                                        >
                                                            <div className={`mt-1 w-3.5 h-3.5 rounded-full border flex items-center justify-center flex-shrink-0 ${algorithm === algo.id ? 'border-purple-500 dark:border-purple-400' : 'border-slate-300 dark:border-white/30'}`}>
                                                                {algorithm === algo.id && <div className="w-1.5 h-1.5 rounded-full bg-purple-500 dark:bg-purple-400 shadow-[0_0_5px_#a855f7]"></div>}
                                                            </div>
                                                            <div className="ml-3 flex-1 pr-16">
                                                                <div className="flex items-center gap-2">
                                                                    <span className={`text-sm font-semibold tracking-wide ${algorithm === algo.id && isRetrainMode && initialAlgorithm === algo.id ? 'text-purple-700 dark:text-purple-300' : 'text-slate-900 dark:text-slate-200'}`}>{algo.id}</span>
                                                                    <span className="text-[8px] font-bold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 px-1.5 py-0.5 rounded uppercase tracking-widest">{algo.type}</span>
                                                                    {(algo as any).disabled && (
                                                                        <span className="text-[8px] font-bold text-red-600 dark:text-red-400 bg-red-100 dark:bg-red-900/30 border border-red-300 dark:border-red-500/30 px-1.5 py-0.5 rounded uppercase tracking-widest">CUDA REQUIRED</span>
                                                                    )}
                                                                </div>
                                                                <p className="text-[10px] text-slate-500 mt-0.5 leading-tight">{algo.desc}</p>
                                                            </div>
                                                            {isRetrainMode && initialAlgorithm === algo.id && (
                                                                <span className="absolute top-3 right-3 text-[9px] font-black uppercase text-purple-700 dark:text-purple-400 bg-purple-100 dark:bg-purple-500/10 px-2 py-0.5 rounded border border-purple-300 dark:border-purple-500/30 flex items-center gap-1">
                                                                    <div className="w-1.5 h-1.5 bg-purple-500 dark:bg-purple-400 rounded-full animate-ping"></div> Original
                                                                </span>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                            );
                                        })}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Epochs / Trees</label>
                            <input 
                                type="number" 
                                value={epochs} 
                                onChange={e => setEpochs(parseInt(e.target.value))}
                                disabled={isTraining}
                                min={1}
                                max={500}
                                className="w-full bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500/50 outline-none transition-colors disabled:opacity-50"
                            />
                            
                            {!useAutoML && !isGodTier && (
                                <AdvancedHyperparameters 
                                    learningRate={learningRate}
                                    setLearningRate={setLearningRate}
                                    maxDepth={maxDepth}
                                    setMaxDepth={setMaxDepth}
                                    isTraining={isTraining}
                                />
                            )}
                            
                            {isGodTier && (
                                <div className="mt-4 p-4 rounded-xl border border-purple-300 dark:border-purple-500/30 bg-purple-50 dark:bg-purple-500/10 shadow-[0_0_15px_rgba(168,85,247,0.1)] dark:shadow-[0_0_15px_rgba(168,85,247,0.15)] flex items-start gap-3">
                                    <Cpu className="w-5 h-5 text-purple-600 dark:text-purple-400 flex-shrink-0 mt-0.5" />
                                    <div>
                                        <h4 className="text-sm font-bold text-purple-700 dark:text-purple-300">God-Tier Engine Active</h4>
                                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                                            This Next-Gen model handles its own architecture dynamically. Standard hyperparameters are bypassed.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* 🚀 Hedge-Fund Supervised ML Pipeline Settings */}
                            {['Random Forest', 'XGBoost', 'LightGBM', 'CatBoost'].includes(algorithm) && (
                                <motion.div 
                                    initial={{ opacity: 0, y: -10 }} 
                                    animate={{ opacity: 1, y: 0 }}
                                    className="mt-4 p-5 rounded-2xl bg-cyan-50/70 dark:bg-cyan-900/10 border border-cyan-300 dark:border-cyan-500/30 shadow-[0_0_15px_rgba(6,182,212,0.08)] dark:shadow-[0_0_15px_rgba(6,182,212,0.1)]"
                                >
                                    <div className="flex items-center gap-2 mb-4 text-cyan-700 dark:text-cyan-400">
                                        <Layers className="w-5 h-5" />
                                        <h3 className="font-bold">Supervised ML Pipeline Settings</h3>
                                    </div>
                                    <div className="space-y-4">
                                        {/* Fee Threshold */}
                                        <div>
                                            <div className="flex justify-between text-sm text-slate-600 dark:text-gray-400 mb-1">
                                                <span>Profit Barrier (Fee & Slippage Threshold %)</span>
                                                <span className="text-cyan-700 dark:text-cyan-400 font-bold">{(feeThreshold * 100).toFixed(2)}%</span>
                                            </div>
                                            <input 
                                                type="range" min="0" max="1" step="0.01"
                                                value={feeThreshold * 100} 
                                                onChange={(e) => setFeeThreshold(parseFloat(e.target.value) / 100)}
                                                className="w-full accent-cyan-500 bg-slate-200 dark:bg-gray-700 h-2 rounded-lg appearance-none cursor-pointer"
                                            />
                                            <p className="text-xs text-slate-500 dark:text-gray-500 mt-1">Targets below this return will be classified as 0 (No Trade) to avoid getting eaten by fees.</p>
                                        </div>

                                        {/* Fractional Differencing */}
                                        <div className="flex items-center justify-between p-3 bg-white dark:bg-white/5 rounded-xl border border-slate-200 dark:border-white/10 hover:border-cyan-500/50 transition-colors">
                                            <div>
                                                <h4 className="text-sm font-semibold text-slate-800 dark:text-gray-200">Apply Fractional Differencing</h4>
                                                <p className="text-xs text-slate-500 dark:text-gray-500">Makes data stationary while preserving long-term memory (Hedge-fund standard).</p>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                {fractionalDiff && (
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs text-slate-600 dark:text-gray-400">d = </span>
                                                        <input 
                                                            type="number" min="0" max="1" step="0.1" 
                                                            value={fractionalDValue}
                                                            onChange={(e) => setFractionalDValue(parseFloat(e.target.value))}
                                                            className="w-16 bg-slate-50 dark:bg-gray-900 border border-slate-300 dark:border-gray-600 rounded p-1 text-sm text-center text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
                                                        />
                                                    </div>
                                                )}
                                                <button
                                                    onClick={(e) => { e.preventDefault(); setFractionalDiff(!fractionalDiff); }}
                                                    className={`w-12 h-6 rounded-full transition-colors relative ${fractionalDiff ? 'bg-cyan-500' : 'bg-slate-300 dark:bg-gray-600'}`}
                                                >
                                                    <div className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-transform ${fractionalDiff ? 'translate-x-7' : 'translate-x-1'}`} />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Imbalance Strategy */}
                                        <div>
                                            <label className="block text-sm text-slate-700 dark:text-gray-400 mb-2">Class Imbalance Strategy</label>
                                            <select
                                                value={imbalanceStrategy}
                                                onChange={(e) => setImbalanceStrategy(e.target.value)}
                                                className="w-full bg-white dark:bg-gray-800/50 border border-slate-300 dark:border-gray-700 text-slate-900 dark:text-white text-sm rounded-xl focus:ring-cyan-500 focus:border-cyan-500 block p-2.5 transition-all outline-none"
                                            >
                                                <option value="none" className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white">None (Raw Data)</option>
                                                <option value="undersampling" className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white">Undersampling (Drop Majority Class)</option>
                                                <option value="class_weights" className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white">Class Weights (Algorithmic Penalty)</option>
                                                {/* Purposely omitted SMOTE per hedge fund standards to avoid fake candle generation */}
                                            </select>
                                            <p className="text-xs text-slate-500 dark:text-gray-500 mt-1">SMOTE is disabled by default to preserve the true integrity of financial tick distributions.</p>
                                        </div>
                                    </div>
                                </motion.div>
                            )}

                            {/* ✅ AutoML Optuna Integration */}
                            {['Random Forest', 'XGBoost', 'LightGBM', 'CatBoost'].includes(algorithm) && (
                                <motion.div 
                                    initial={{ opacity: 0, y: -10 }} 
                                    animate={{ opacity: 1, y: 0 }}
                                    className={`mt-4 p-4 rounded-2xl border transition-all duration-300 ${useAutoML ? 'bg-purple-50 dark:bg-purple-500/10 border-purple-300 dark:border-purple-500/30 shadow-[0_0_15px_rgba(168,85,247,0.12)] dark:shadow-[0_0_15px_rgba(168,85,247,0.15)]' : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10'}`}
                                >
                                    <div className="flex items-center justify-between mb-3">
                                        <h4 className="text-xs font-black text-purple-700 dark:text-purple-400 uppercase tracking-widest flex items-center gap-2">
                                            <BrainCircuit className="w-4 h-4" /> Optuna AutoML Tuning
                                        </h4>
                                        <button
                                            onClick={() => setUseAutoML(!useAutoML)}
                                            disabled={isTraining}
                                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${useAutoML ? 'bg-purple-500' : 'bg-slate-300 dark:bg-slate-600'} ${isTraining ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        >
                                            <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${useAutoML ? 'translate-x-5' : 'translate-x-1'}`} />
                                        </button>
                                    </div>
                                    
                                    {useAutoML && (
                                        <div className="mt-3 pt-3 border-t border-purple-200 dark:border-purple-500/20">
                                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1 uppercase flex items-center justify-between">
                                                <span>Search Trials</span>
                                                <span className="text-purple-700 dark:text-purple-300">{automlTrials} Trials</span>
                                            </label>
                                            <input 
                                                type="range" 
                                                min="5" 
                                                max="100" 
                                                step="5"
                                                value={automlTrials}
                                                onChange={(e) => setAutomlTrials(parseInt(e.target.value))}
                                                disabled={isTraining}
                                                className="w-full accent-purple-500 mt-2"
                                            />
                                            <p className="text-[10px] text-slate-500 mt-2 font-medium leading-tight">
                                                Automatically searches for the best max_depth, learning_rate, and estimators before final training. High trials take longer.
                                            </p>
                                        </div>
                                    )}
                                </motion.div>
                            )}

                            {/* ✅ Advanced RL & Transformer Settings */}
                            {(algorithm === 'Transformer' || algorithm.includes('-RL') || ['QR-DQN', 'CQL', 'GAIL'].includes(algorithm)) && (
                                <motion.div 
                                    initial={{ opacity: 0 }} 
                                    animate={{ opacity: 1 }}
                                    className="mt-4 p-4 bg-cyan-50/70 dark:bg-cyan-500/5 border border-cyan-200 dark:border-cyan-500/20 rounded-2xl space-y-4"
                                >
                                    <h4 className="text-xs font-black text-cyan-700 dark:text-cyan-400 uppercase tracking-widest flex items-center gap-2">
                                        <Zap className="w-3.5 h-3.5" /> Engine Specific Settings
                                    </h4>
                                    
                                    {algorithm === 'Transformer' && (
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1 uppercase">Sequence Length (Window)</label>
                                            <input 
                                                type="number" 
                                                value={sequenceLength} 
                                                onChange={e => setSequenceLength(parseInt(e.target.value))}
                                                className="w-full bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                    )}

                                    {(algorithm.includes('-RL') || ['QR-DQN', 'CQL', 'GAIL'].includes(algorithm)) && (
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1 uppercase">Initial Balance ($)</label>
                                                <input 
                                                    type="number" 
                                                    value={initialBalance} 
                                                    onChange={e => setInitialBalance(parseInt(e.target.value))}
                                                    className="w-full bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1 uppercase">Trading Fees (%)</label>
                                                <input 
                                                    type="number" 
                                                    step="0.0001"
                                                    value={tradingFees} 
                                                    onChange={e => setTradingFees(parseFloat(e.target.value))}
                                                    className="w-full bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1 uppercase">Slippage (%)</label>
                                                <input 
                                                    type="number" 
                                                    step="0.0001"
                                                    value={slippage} 
                                                    onChange={e => setSlippage(parseFloat(e.target.value))}
                                                    className="w-full bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1 uppercase" title="0 = Disabled. Mask actions if drawdown exceeds this %">Max Drawdown (%)</label>
                                                <input 
                                                    type="number" 
                                                    step="0.1"
                                                    value={maxAllowedDrawdown} 
                                                    onChange={e => setMaxAllowedDrawdown(parseFloat(e.target.value) || 0)}
                                                    className="w-full bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                                                    placeholder="0 = Disabled"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </motion.div>
                            )}
                        </div>
                            </div>
                        </div>

                        {/* COLUMN 3: Data Engine & Features */}
                        <div className={`${mobileColumnTab !== 'all' && mobileColumnTab !== 'data' ? 'hidden lg:flex' : 'flex'} flex-col ${isPhoneMobileUI ? 'h-full min-h-0 rounded-xl' : 'lg:h-full rounded-2xl'} bg-slate-50/60 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800/90 border-t-2 border-t-emerald-500 overflow-hidden`}>
                            <div className="cosmo-studio-col-header px-4 py-3 bg-slate-100/80 dark:bg-[#070B14] border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between flex-shrink-0 relative z-20">
                                <h3 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-2 uppercase tracking-wider">
                                    <Database className="w-4 h-4" /> 03 · Data Engine &amp; Features
                                </h3>
                                <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/25">
                                    {allStudioFeatures.length} features
                                </span>
                            </div>
                            <div className={`cosmo-studio-col-body ${isPhoneMobileUI ? 'p-2.5 space-y-3.5 touch-pan-y' : 'p-4 space-y-5'} flex-1 min-h-0 overflow-y-auto custom-scrollbar h-full`}>
                                <AdvancedAIToolsPanel 
                                    isTraining={isTraining} 
                                    onOpenCorrelation={() => setShowCorrelationModal(true)} 
                                    onOpenBuilder={() => setShowFeatureBuilder(true)} 
                                    onAutoMLSelect={handleAutoMLSelect} 
                                />

                                <PreFlightHealthCard
                                    symbol={symbol}
                                    timeframe={timeframe}
                                    dataSource={dataSource}
                                    exchange={exchange}
                                    datasetFile={activeDatasetFile}
                                    features={allStudioFeatures}
                                    predictionTarget={predictionTarget}
                                    disabled={isTraining}
                                />

                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <label className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white mb-3">
                                    <Database className="w-4 h-4 text-cyan-600 dark:text-cyan-400" /> Data Source Engine
                                </label>
                                <button 
                                    onClick={handleClearL2Cache}
                                    disabled={isTraining || isClearing}
                                    className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1.5 bg-red-500/10 border border-red-500/20 px-3 py-1.5 rounded-lg transition-all hover:bg-red-500/20 hover:shadow-[0_0_10px_rgba(239,68,68,0.2)]"
                                >
                                    {isClearing ? <Loader2 className="w-3.5 h-3.5 animate-spin"/> : <Trash2 className="w-3.5 h-3.5" />}
                                    Clear L2 Cache
                                </button>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-2">
                                <button
                                    onClick={() => setDataSource('ohlcv')}
                                    disabled={isTraining}
                                    className={`py-2.5 rounded-xl text-sm font-bold transition-all duration-300 ${dataSource === 'ohlcv' ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-[0_0_15px_rgba(56,189,248,0.4)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white'}`}
                                >
                                    Standard OHLCV
                                </button>
                                <button
                                    onClick={() => setDataSource('l2_orderbook')}
                                    disabled={isTraining}
                                    className={`py-2.5 rounded-xl text-sm font-bold transition-all duration-300 ${dataSource === 'l2_orderbook' ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-[0_0_15px_rgba(168,85,247,0.4)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white'}`}
                                >
                                    Level 2 Orderbook
                                </button>
                                <button
                                    onClick={() => setDataSource('hybrid')}
                                    disabled={isTraining}
                                    className={`py-2.5 rounded-xl text-sm font-bold transition-all duration-300 ${dataSource === 'hybrid' ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.4)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white'}`}
                                >
                                    Hybrid (OHLCV + L2)
                                </button>
                            </div>
                            
                            <div className="grid grid-cols-2 gap-3 mb-5">
                                <button
                                    onClick={() => setDataSource('historical_trades')}
                                    disabled={isTraining}
                                    className={`py-2.5 rounded-xl text-sm font-bold transition-all duration-300 ${dataSource === 'historical_trades' ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-[0_0_15px_rgba(245,158,11,0.4)]' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white'}`}
                                >
                                    Historical Trades (CSV)
                                </button>
                                <button
                                    onClick={() => setDataSource('hybrid_deep')}
                                    disabled={isTraining}
                                    className={`py-2.5 rounded-xl text-sm font-bold transition-all duration-300 relative overflow-hidden ${dataSource === 'hybrid_deep' ? 'bg-gradient-to-r from-rose-600 via-red-500 to-orange-500 text-white shadow-[0_0_20px_rgba(244,63,94,0.5)] border border-rose-400/30' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:text-slate-900 dark:hover:text-white'}`}
                                >
                                    {dataSource === 'hybrid_deep' && (
                                        <span className="absolute inset-0 bg-gradient-to-r from-rose-500/0 via-white/10 to-rose-500/0 animate-pulse" />
                                    )}
                                    🔥 Hybrid Deep (L2 + Live Trade)
                                </button>
                            </div>


                            {/* ── L2 ORDERBOOK & HYBRID DEEP (ARCHIVED MERGE OPTION) ───────────────────────────────────────────── */}
                            {['l2_orderbook', 'hybrid_deep'].includes(dataSource) && (
                                <div className="mb-5 space-y-4">
                                    <div className="flex items-center justify-between p-4 bg-indigo-50 dark:bg-indigo-500/10 rounded-xl border border-indigo-200 dark:border-indigo-500/20 shadow-inner">
                                        <div>
                                            <h4 className="text-sm font-bold text-indigo-700 dark:text-indigo-400">Merge 10GB Auto-Archived Data</h4>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-medium">Merge live database with the auto-archived Parquet L2 files for a gap-free dataset.</p>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                className="sr-only peer" 
                                                checked={isIncludeArchived}
                                                onChange={() => setIsIncludeArchived(!isIncludeArchived)}
                                                disabled={isTraining}
                                            />
                                            <div className="w-11 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-indigo-500 peer-checked:to-blue-500"></div>
                                        </label>
                                    </div>

                                    {isIncludeArchived && (
                                        <div className="p-4 bg-white dark:bg-white/5 border border-indigo-200 dark:border-indigo-500/20 rounded-xl space-y-4 shadow-inner">
                                            <div>
                                                <h4 className="text-sm font-bold text-indigo-700 dark:text-indigo-400">Optional: Add Historical DVC CSV</h4>
                                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Leave empty to just merge Live DB + Parquet Archives, or upload an older CSV to include it.</p>
                                            </div>
                                            
                                            <input 
                                                type="file" 
                                                accept=".csv"
                                                onChange={(e) => setMergedFile(e.target.files?.[0] || null)}
                                                className="block w-full text-sm text-slate-600 dark:text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-indigo-100 dark:file:bg-indigo-500/10 file:text-indigo-700 dark:file:text-indigo-400 hover:file:bg-indigo-200 dark:hover:file:bg-indigo-500/20 cursor-pointer"
                                            />
                                            
                                            <button
                                                onClick={handleMergeDataset}
                                                disabled={isMerging}
                                                className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-blue-600 rounded-xl text-white font-bold disabled:opacity-50 flex items-center justify-center gap-2 transition-all hover:scale-[1.02]"
                                            >
                                                {isMerging ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                                                {isMerging ? "Merging Data..." : "Merge & Prepare Dataset"}
                                            </button>
                                            
                                            {mergedResult && (
                                                <div className="mt-3 p-3 bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 rounded-lg text-sm text-indigo-800 dark:text-indigo-200">
                                                    ✅ Mega Dataset Created: <span className="font-bold text-slate-900 dark:text-white">{mergedResult.total_rows.toLocaleString()}</span> rows!<br/>
                                                    <span className="text-xs opacity-75">(Sources: {mergedResult.sources.uploaded_csv ? 'Upload + ' : ''}{mergedResult.sources.parquet_archives} Archives + Live DB)</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* ── L2 ORDERBOOK (SCRAPING/SNAPSHOT OPTIONS) ───────────────────────────────────────────── */}
                            {dataSource === 'l2_orderbook' && (
                                <div className="mb-5 space-y-4">
                                    <div className="flex items-center justify-between p-4 bg-purple-50 dark:bg-purple-500/10 rounded-xl border border-purple-200 dark:border-purple-500/20 shadow-inner">
                                        <div>
                                            <h4 className="text-sm font-bold text-purple-700 dark:text-purple-400">Live L2 Scraping Engine</h4>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-medium">Scrape live L2 partial depth (Top 20) via WebSocket.</p>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                className="sr-only peer" 
                                                checked={isL2Scraping}
                                                onChange={() => setIsL2Scraping(!isL2Scraping)}
                                                disabled={isTraining}
                                            />
                                            <div className="w-11 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-purple-500 peer-checked:to-pink-500"></div>
                                        </label>
                                    </div>

                                    {isL2Scraping && (
                                        <div className="p-4 bg-white dark:bg-white/5 border border-purple-200 dark:border-purple-500/20 rounded-xl space-y-4 shadow-inner">
                                            <div className="flex justify-between items-center">
                                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Target Snapshot Rows</label>
                                                <span className="text-sm font-bold text-purple-700 dark:text-purple-400 bg-purple-100 dark:bg-purple-500/10 px-2.5 py-1 rounded-lg border border-purple-200 dark:border-purple-500/20 font-mono">
                                                    {targetRowOptions[targetRowsIndex].toLocaleString()} Rows
                                                </span>
                                            </div>
                                            <input 
                                                type="range" 
                                                min={0} 
                                                max={targetRowOptions.length - 1} 
                                                step={1}
                                                value={targetRowsIndex} 
                                                onChange={(e) => handleSliderChange(parseInt(e.target.value))}
                                                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-500"
                                                disabled={isTraining}
                                            />
                                            <div className="flex justify-between text-[10px] text-slate-500 font-medium -mt-1">
                                                <span>1K</span><span>50K</span><span>500K</span><span>5M</span><span>50M</span><span>100M</span>
                                            </div>

                                            <div className="flex items-center gap-2 mt-2">
                                                <div className="relative flex-1">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={100000000}
                                                        step={1000}
                                                        value={manualTargetRows}
                                                        onChange={(e) => handleManualRowInput(e.target.value)}
                                                        className="w-full bg-slate-50 dark:bg-[#0A0A0A] border border-purple-300 dark:border-purple-500/30 rounded-lg p-2.5 text-purple-700 dark:text-purple-400 font-mono text-center pl-8"
                                                        disabled={isTraining}
                                                    />
                                                    <Database className="w-4 h-4 text-purple-500/50 absolute left-3 top-1/2 -translate-y-1/2" />
                                                </div>
                                                <button 
                                                    onClick={() => handleManualRowInput("200000")}
                                                    className="px-3 py-2.5 bg-purple-100 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/20 rounded-lg text-xs font-bold text-purple-700 dark:text-purple-300 hover:bg-purple-200 dark:hover:bg-purple-500/20 transition-all"
                                                    disabled={isTraining}
                                                >
                                                    200K
                                                </button>
                                            </div>
                                            
                                            <button 
                                                onClick={handleStartL2Collector}
                                                disabled={isTraining || (l2ScrapeJob && ['PENDING', 'RUNNING'].includes(l2ScrapeJob.status)) as boolean}
                                                className="w-full mt-4 py-3 rounded-xl font-black text-sm text-white bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 shadow-[0_0_20px_rgba(168,85,247,0.4)] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                                            >
                                                <Play className="w-4 h-4" fill="currentColor" /> Start L2 Data Collector
                                            </button>

                                            {l2ScrapeJob && (
                                                <div className="mt-4 p-4 bg-slate-50 dark:bg-black/40 border border-purple-200 dark:border-purple-500/30 rounded-xl">
                                                    <div className="flex justify-between items-center mb-2">
                                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Live Scraping Progress</span>
                                                        <span className="text-xs text-purple-600 dark:text-purple-400">{l2ScrapeJob.progress.toFixed(1)}%</span>
                                                    </div>
                                                    <div className="w-full h-2 bg-purple-100 dark:bg-purple-900/30 rounded-full overflow-hidden mb-3">
                                                        <div 
                                                            className="h-full bg-gradient-to-r from-purple-500 to-pink-500 transition-all duration-300"
                                                            style={{ width: `${l2ScrapeJob.progress}%` }}
                                                        />
                                                    </div>
                                                    <div className="text-[10px] text-slate-600 dark:text-slate-400 font-mono mb-3 truncate">
                                                        {l2ScrapeJob.logs && l2ScrapeJob.logs.length > 0 ? l2ScrapeJob.logs[l2ScrapeJob.logs.length - 1] : 'Initializing...'}
                                                    </div>
                                                    
                                                    {['PENDING', 'RUNNING'].includes(l2ScrapeJob.status) ? (
                                                        <button 
                                                            onClick={handleCancelL2Scrape}
                                                            className="w-full py-1.5 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                                                        >
                                                            Stop Collector
                                                        </button>
                                                    ) : (
                                                        <div className={`text-center text-xs font-bold ${l2ScrapeJob.status === 'COMPLETED' ? 'text-emerald-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                                            {l2ScrapeJob.status === 'COMPLETED' ? '✅ Completed Successfully' : '❌ ' + (l2ScrapeJob.error_message || 'Stopped')}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {!isL2Scraping && (
                                        <div className="p-4 bg-purple-50 dark:bg-purple-500/10 rounded-xl border border-purple-200 dark:border-purple-500/20 shadow-inner space-y-4">
                                            <div>
                                                <div className="flex justify-between items-center mb-1">
                                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Select L2 Snapshot File</label>
                                                    <button
                                                        onClick={handleDeleteL2SnapshotFile}
                                                        disabled={isTraining || !selectedL2File}
                                                        className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1.5 bg-red-500/10 border border-red-500/20 px-2 py-1 rounded transition-all hover:bg-red-500/20 disabled:opacity-50"
                                                        title="Delete selected L2 snapshot"
                                                    >
                                                        <Trash2 className="w-3 h-3" />
                                                        Delete
                                                    </button>
                                                </div>
                                                <select 
                                                    value={selectedL2File} 
                                                    onChange={(e) => setSelectedL2File(e.target.value)}
                                                    className="w-full bg-white dark:bg-[#0A0A0A] border border-purple-300 dark:border-purple-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                    disabled={isTraining}
                                                >
                                                    <option value="" className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">⚡ Fetch Database Ticks (Default)</option>
                                                    {l2SnapshotFiles.length === 0 ? <option value="" disabled className="bg-white dark:bg-[#0A0A0A] text-slate-500">No L2 snapshots available</option> : null}
                                                    {l2SnapshotFiles.map(f => <option key={f} value={f} className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">📂 {f}</option>)}
                                                </select>
                                            </div>
                                            
                                            <div>
                                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">L2 Processing Mode</label>
                                                <select 
                                                    value={l2ProcessingMode} 
                                                    onChange={(e) => setL2ProcessingMode(e.target.value as 'raw' | 'bars')}
                                                    className="w-full bg-white dark:bg-[#0A0A0A] border border-purple-300 dark:border-purple-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                    disabled={isTraining}
                                                >
                                                    <option value="raw" className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">Raw Tick-by-Tick (Direct)</option>
                                                    <option value="bars" className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">Bar Aggregation (Recommended)</option>
                                                </select>
                                                <p className="text-[10px] text-purple-600 dark:text-purple-400/80 mt-1.5">
                                                    {l2ProcessingMode === 'raw' 
                                                        ? '⚠️ Uses raw snapshots. High memory usage for large files.' 
                                                        : '⚡ Aggregates ticks into Time/Volume bars for stable RL training.'}
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                            
                            {dataSource === 'historical_trades' && (
                                <div className="mb-5 space-y-4">
                                    <div className="flex items-center justify-between p-4 bg-amber-50 dark:bg-amber-500/10 rounded-xl border border-amber-200 dark:border-amber-500/20 shadow-inner">
                                        <div>
                                            <h4 className="text-sm font-bold text-amber-700 dark:text-amber-400">Deep Training (Live Scraping)</h4>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-medium">Scrape live trades instead of historical CSV.</p>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                className="sr-only peer" 
                                                checked={isDeepTraining}
                                                onChange={() => setIsDeepTraining(!isDeepTraining)}
                                                disabled={isTraining}
                                            />
                                            <div className="w-11 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-amber-500 peer-checked:to-orange-500"></div>
                                        </label>
                                    </div>
                                    
                                    {/* CSV File Selector — only when NOT live scraping */}
                                    {!isDeepTraining && (
                                        <div className="p-4 bg-amber-50 dark:bg-amber-500/10 rounded-xl border border-amber-200 dark:border-amber-500/20 shadow-inner">
                                            <div className="flex justify-between items-center mb-1">
                                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Select Downloaded Trade Data</label>
                                                <button
                                                    onClick={handleDeleteTradeFile}
                                                    disabled={isTraining || !selectedTradeFile}
                                                    className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1.5 bg-red-500/10 border border-red-500/20 px-2 py-1 rounded transition-all hover:bg-red-500/20 disabled:opacity-50"
                                                    title="Delete selected file"
                                                >
                                                    <Trash2 className="w-3 h-3" />
                                                    Delete
                                                </button>
                                            </div>
                                            <select 
                                                value={selectedTradeFile} 
                                                onChange={(e) => setSelectedTradeFile(e.target.value)}
                                                className="w-full bg-white dark:bg-[#0A0A0A] border border-amber-300 dark:border-amber-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                disabled={isTraining}
                                            >
                                                {tradeFiles.length === 0 ? <option value="" className="bg-white dark:bg-[#0A0A0A] text-slate-500">No trade files available in Backtester</option> : null}
                                                {tradeFiles.map(f => <option key={f} value={f} className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">{f}</option>)}
                                            </select>
                                        </div>
                                    )}

                                    {/* Bar Generation — always visible so user can control how ticks are aggregated */}
                                    <div className="space-y-3 p-4 bg-amber-50 dark:bg-amber-500/10 rounded-xl border border-amber-200 dark:border-amber-500/20 shadow-inner">
                                        {isDeepTraining && (
                                            <p className="text-[11px] text-amber-700 dark:text-amber-400/80 font-semibold flex items-center gap-1.5">
                                                <span>⚡</span> Live scraped ticks will be aggregated using these bar settings.
                                            </p>
                                        )}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Bar Generation Mode</label>
                                                <select 
                                                    value={tradeBarType} 
                                                    onChange={(e) => setTradeBarType(e.target.value)}
                                                    className="w-full bg-white dark:bg-[#0A0A0A] border border-amber-300 dark:border-amber-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                    disabled={isTraining}
                                                >
                                                    <option value="time" className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">Time Bars (Time-based aggregation)</option>
                                                    <option value="volume" className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">Volume Bars (Volume-based aggregation)</option>
                                                </select>
                                            </div>
                                            {tradeBarType === 'time' ? (
                                                <div>
                                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Bar Timeframe</label>
                                                    <select 
                                                        value={tradeBarSize} 
                                                        onChange={(e) => setTradeBarSize(e.target.value)}
                                                        className="w-full bg-white dark:bg-[#0A0A0A] border border-amber-300 dark:border-amber-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                        disabled={isTraining}
                                                    >
                                                        {TIMEFRAMES.map(t => <option key={t} value={t} className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">{t}</option>)}
                                                    </select>
                                                </div>
                                            ) : (
                                                <div>
                                                    <div className="flex justify-between items-center mb-1">
                                                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Volume Threshold (Units)</label>
                                                        <button 
                                                            type="button"
                                                            onClick={handleAutoCalculateThreshold}
                                                            disabled={isTraining || isCalculatingThreshold}
                                                            className="text-xs bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-500/30 px-2 py-1 rounded border border-amber-300 dark:border-amber-500/30 transition-colors flex items-center gap-1"
                                                        >
                                                            {isCalculatingThreshold ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                                                            Auto-Calculate
                                                        </button>
                                                    </div>
                                                    <input 
                                                        type="number"
                                                        value={tradeVolumeThreshold} 
                                                        onChange={(e) => setTradeVolumeThreshold(e.target.value)}
                                                        className="w-full bg-white dark:bg-[#0A0A0A] border border-amber-300 dark:border-amber-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                        disabled={isTraining}
                                                        step="0.1"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {isDeepTraining && (
                                        <div className="p-4 bg-white dark:bg-white/5 border border-amber-200 dark:border-amber-500/20 rounded-xl space-y-4 shadow-inner">
                                            <div className="flex justify-between items-center">
                                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Target Executed Trades (Ticks)</label>
                                                <span className="text-sm font-bold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-500/20 font-mono">
                                                    {targetRowOptions[targetRowsIndex].toLocaleString()} Ticks
                                                </span>
                                            </div>
                                            <input 
                                                type="range" 
                                                min={0} 
                                                max={targetRowOptions.length - 1} 
                                                step={1}
                                                value={targetRowsIndex} 
                                                onChange={(e) => handleSliderChange(parseInt(e.target.value))}
                                                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                                disabled={isTraining}
                                            />
                                            <div className="flex justify-between text-[10px] text-slate-500 font-medium -mt-1">
                                                <span>1K</span><span>50K</span><span>500K</span><span>5M</span><span>50M</span><span>100M</span>
                                            </div>

                                            <div className="flex items-center gap-2 mt-2">
                                                <div className="relative flex-1">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={100000000}
                                                        step={1000}
                                                        value={manualTargetRows}
                                                        onChange={(e) => handleManualRowInput(e.target.value)}
                                                        className="w-full bg-slate-50 dark:bg-[#0A0A0A] border border-amber-300 dark:border-amber-500/30 rounded-lg p-2.5 text-amber-700 dark:text-amber-400 font-mono text-center pl-8"
                                                        disabled={isTraining}
                                                    />
                                                    <Activity className="w-4 h-4 text-amber-500/50 absolute left-3 top-1/2 -translate-y-1/2" />
                                                </div>
                                                <button 
                                                    onClick={() => handleManualRowInput("100000")}
                                                    className="px-3 py-2.5 bg-amber-100 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-500/20 transition-all"
                                                    disabled={isTraining}
                                                >
                                                    100K
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="bg-white dark:bg-[#070B14] border border-amber-200 dark:border-amber-500/20 p-5 rounded-2xl shadow-sm">
                                        <div className="flex justify-between items-center mb-4">
                                            <div>
                                                <h3 className="text-sm font-bold text-amber-700 dark:text-amber-400 flex items-center gap-2">
                                                    <Layers className="w-4 h-4" />
                                                    Trade Feature Engineering
                                                </h3>
                                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Select highly-predictive features extracted from tick data.</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    onClick={() => {
                                                        if (selectedTradeFeatures.length === ALL_TRADE_FEATURES.length) {
                                                            setSelectedTradeFeatures([]);
                                                        } else {
                                                            setSelectedTradeFeatures(ALL_TRADE_FEATURES.map(f => f.internal));
                                                        }
                                                    }}
                                                    disabled={isTraining}
                                                    className="text-xs font-bold bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 px-3 py-1 rounded-lg border border-amber-200 dark:border-amber-500/20 hover:bg-amber-200 dark:hover:bg-amber-500/20 transition-all"
                                                >
                                                    {selectedTradeFeatures.length === ALL_TRADE_FEATURES.length ? 'Deselect All' : 'Select All'}
                                                </button>
                                                <div className="text-xs font-bold bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 px-3 py-1 rounded-full border border-amber-200 dark:border-amber-500/20">
                                                    {selectedTradeFeatures.length} / {ALL_TRADE_FEATURES.length} Selected
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 md:grid-cols-2 gap-3 max-h-[160px] overflow-y-auto pr-2 custom-scrollbar">
                                            {ALL_TRADE_FEATURES.map((feat) => {
                                                const isSelected = selectedTradeFeatures.includes(feat.internal);
                                                return (
                                                    <button
                                                        key={feat.internal}
                                                        onClick={() => handleToggleTradeFeature(feat.internal)}
                                                        disabled={isTraining}
                                                        className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all duration-300 ${
                                                            isSelected 
                                                                ? 'bg-amber-500/10 border-amber-400 dark:border-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.1)]' 
                                                                : 'bg-slate-50 dark:bg-[#0A0A0A] border-slate-200 dark:border-white/5 hover:border-amber-400 dark:hover:border-amber-500/30 hover:bg-slate-100 dark:hover:bg-white/5'
                                                        }`}
                                                    >
                                                        <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors ${
                                                            isSelected ? 'bg-amber-500 border-amber-500 text-white dark:text-black' : 'border-slate-300 dark:border-slate-600 bg-transparent'
                                                        }`}>
                                                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                                        </div>
                                                        <span className={`text-xs font-semibold ${isSelected ? 'text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'}`}>
                                                            {feat.name}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ── HYBRID DEEP: L2 + Live Trade ─────────────────────────────── */}
                            {dataSource === 'hybrid_deep' && (
                                <motion.div
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="mb-5 space-y-4"
                                >
                                    {/* Dual WS Info Badge */}
                                    <div className="p-4 bg-gradient-to-r from-rose-50 to-orange-50 dark:from-rose-900/30 dark:to-orange-900/20 rounded-xl border border-rose-200 dark:border-rose-500/30 shadow-[0_0_20px_rgba(244,63,94,0.08)] dark:shadow-[0_0_20px_rgba(244,63,94,0.1)] relative overflow-hidden">
                                        <div className="absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r from-transparent via-rose-500/50 to-transparent" />
                                        <div className="flex items-center gap-3 mb-2">
                                            <div className="flex gap-1.5">
                                                <div className="w-2 h-2 rounded-full bg-rose-500 dark:bg-rose-400 animate-ping" />
                                                <div className="w-2 h-2 rounded-full bg-orange-500 dark:bg-orange-400 animate-ping [animation-delay:0.3s]" />
                                            </div>
                                            <h4 className="text-sm font-black text-rose-700 dark:text-rose-300 tracking-wide">DUAL WEBSOCKET MODE</h4>
                                        </div>
                                        <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium ml-6">
                                            <div className="flex items-center gap-2">
                                                <span className="text-purple-700 dark:text-purple-400 font-bold">WS #1:</span>
                                                <code className="text-purple-700 dark:text-purple-300 bg-purple-100 dark:bg-purple-500/10 px-1.5 py-0.5 rounded text-[10px]">@depth20@100ms</code>
                                                <span>→ L2 Orderbook Snapshots</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-rose-700 dark:text-rose-400 font-bold">WS #2:</span>
                                                <code className="text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-500/10 px-1.5 py-0.5 rounded text-[10px]">@aggTrade</code>
                                                <span>→ Live Executed Trades (per tick)</span>
                                            </div>
                                            <p className="text-slate-500 mt-1.5 leading-relaxed">
                                                One row per aggTrade tick · L2 features forward-filled via as-of merge.
                                            </p>
                                        </div>
                                    </div>

                                    {/* Hybrid Scraper Toggle & UI */}
                                    <div className="flex items-center justify-between p-4 bg-rose-50 dark:bg-rose-500/10 rounded-xl border border-rose-200 dark:border-rose-500/20 shadow-inner">
                                        <div>
                                            <h4 className="text-sm font-bold text-rose-700 dark:text-rose-400">Live Hybrid Scraping Engine</h4>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-medium">Connect to Binance WSS to download real-time synced L2 + Trades data.</p>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                className="sr-only peer" 
                                                checked={isHybridScraping}
                                                onChange={() => setIsHybridScraping(!isHybridScraping)}
                                                disabled={isTraining || (hybridScrapeJob !== null && ['PENDING', 'RUNNING'].includes(hybridScrapeJob.status))}
                                            />
                                            <div className="w-11 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-rose-500 peer-checked:to-orange-500"></div>
                                        </label>
                                    </div>

                                    {isHybridScraping && (
                                        <AdvancedHybridCollectorPanel
                                            symbol={symbol}
                                            isTraining={isTraining}
                                            hybridScrapeJob={hybridScrapeJob}
                                            onStartCollector={handleStartHybridCollector}
                                            onCancelCollector={handleCancelHybridScrape}
                                        />
                                    )}

                                    {!isHybridScraping && (
                                        <div className="space-y-4">
                                            <div className="p-4 bg-rose-50 dark:bg-rose-500/10 rounded-xl border border-rose-200 dark:border-rose-500/20 shadow-inner">
                                                <div className="flex justify-between items-center mb-1">
                                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Select Hybrid Snapshot File</label>
                                                    <button
                                                        onClick={handleDeleteHybridSnapshotFile}
                                                        disabled={isTraining || !selectedHybridFile}
                                                        className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1.5 bg-red-500/10 border border-red-500/20 px-2 py-1 rounded transition-all hover:bg-red-500/20 disabled:opacity-50"
                                                        title="Delete selected snapshot"
                                                    >
                                                        <Trash2 className="w-3 h-3" />
                                                        Delete
                                                    </button>
                                                </div>
                                                <select 
                                                    value={selectedHybridFile} 
                                                    onChange={(e) => setSelectedHybridFile(e.target.value)}
                                                    className="w-full bg-white dark:bg-[#0A0A0A] border border-rose-300 dark:border-rose-500/30 rounded-lg p-2.5 text-slate-900 dark:text-slate-200"
                                                    disabled={isTraining}
                                                >
                                                    <option value="" disabled className="bg-white dark:bg-[#0A0A0A] text-slate-500">📂 Select a snapshot file...</option>
                                                    {hybridSnapshotFiles.length === 0 ? <option value="" disabled className="bg-white dark:bg-[#0A0A0A] text-slate-500">No Hybrid snapshots available</option> : null}
                                                    {hybridSnapshotFiles.map(f => <option key={f} value={f} className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-slate-200">📂 {f}</option>)}
                                                </select>
                                            </div>


                                        </div>
                                    )}

                                    {/* Trade Tick Feature Selector — 12 features */}
                                    <div className="bg-white dark:bg-white/5 border border-rose-200 dark:border-rose-500/20 p-5 rounded-2xl shadow-inner">
                                        <div className="flex justify-between items-center mb-4">
                                            <div>
                                                <h3 className="text-sm font-bold text-rose-700 dark:text-rose-400 flex items-center gap-2">
                                                    <Layers className="w-4 h-4" /> Trade Tick Features
                                                </h3>
                                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Real aggTrade features — not L2 proxies.</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    onClick={() => {
                                                        if (selectedHybridDeepTradeFeatures.length === ALL_HYBRID_DEEP_TRADE_FEATURES.length) {
                                                            setSelectedHybridDeepTradeFeatures([]);
                                                        } else {
                                                            setSelectedHybridDeepTradeFeatures(ALL_HYBRID_DEEP_TRADE_FEATURES.map(f => f.internal));
                                                        }
                                                    }}
                                                    disabled={isTraining}
                                                    className="text-xs font-bold bg-rose-100 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 px-3 py-1 rounded-lg border border-rose-200 dark:border-rose-500/20 hover:bg-rose-200 dark:hover:bg-rose-500/20 transition-all"
                                                >
                                                    {selectedHybridDeepTradeFeatures.length === ALL_HYBRID_DEEP_TRADE_FEATURES.length ? 'Deselect All' : 'Select All'}
                                                </button>
                                                <div className="text-xs font-bold bg-rose-100 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 px-3 py-1 rounded-full border border-rose-200 dark:border-rose-500/20">
                                                    {selectedHybridDeepTradeFeatures.length} / {ALL_HYBRID_DEEP_TRADE_FEATURES.length}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 gap-2 max-h-[260px] overflow-y-auto pr-1 custom-scrollbar">
                                            {ALL_HYBRID_DEEP_TRADE_FEATURES.map((feat) => {
                                                const isSel = selectedHybridDeepTradeFeatures.includes(feat.internal);
                                                return (
                                                    <button key={feat.internal}
                                                        onClick={() => handleToggleHybridDeepTradeFeature(feat.internal)}
                                                        disabled={isTraining}
                                                        className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-all duration-200 ${isSel ? 'bg-rose-500/10 border-rose-400 dark:border-rose-500/30' : 'bg-slate-50 dark:bg-[#0A0A0A] border-slate-200 dark:border-white/5 hover:border-rose-300 dark:hover:border-rose-500/20 hover:bg-slate-100 dark:hover:bg-white/5'}`}
                                                    >
                                                        <div className={`w-4 h-4 mt-0.5 rounded-md border flex-shrink-0 flex items-center justify-center relative ${isSel ? (isRetrainMode && initialLoadedTradeFeatures.includes(feat.internal) ? 'bg-purple-500 border-purple-400' : 'bg-rose-500 border-rose-500') : 'border-slate-300 dark:border-slate-600'}`}>
                                                            {isSel && <Check className="w-3 h-3 stroke-[3] text-white" />}
                                                            {isRetrainMode && initialLoadedTradeFeatures.includes(feat.internal) && isSel && (
                                                                <div className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-purple-300 rounded-full animate-ping"></div>
                                                            )}
                                                        </div>
                                                        <div>
                                                            <span className={`text-xs font-bold block ${isSel ? 'text-rose-700 dark:text-rose-300' : 'text-slate-800 dark:text-slate-300'}`}>{feat.name}</span>
                                                            <span className="text-[10px] text-slate-500 mt-0.5 block">{feat.desc}</span>
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* L2 Feature Selector (reused for hybrid_deep) */}
                                    <div className="p-4 bg-indigo-50/70 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-500/30 rounded-2xl shadow-inner">
                                        <div className="flex items-center justify-between mb-3">
                                            <div>
                                                <h4 className="text-sm font-black text-indigo-700 dark:text-indigo-400 flex items-center gap-2">
                                                    <Activity className="w-4 h-4" /> L2 Orderbook Features
                                                </h4>
                                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Forward-filled from nearest L2 snapshot onto each tick.</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    onClick={() => {
                                                        if (selectedL2Features.length === ALL_L2_FEATURES.length) {
                                                            setSelectedL2Features([]);
                                                        } else {
                                                            setSelectedL2Features(ALL_L2_FEATURES.map(f => f.internal));
                                                        }
                                                    }}
                                                    disabled={isTraining}
                                                    className="text-xs font-bold bg-indigo-100 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 px-3 py-1 rounded-lg border border-indigo-200 dark:border-indigo-500/20 hover:bg-indigo-200 dark:hover:bg-indigo-500/20 transition-all"
                                                >
                                                    {selectedL2Features.length === ALL_L2_FEATURES.length ? 'Deselect All' : 'Select All'}
                                                </button>
                                                <span className="text-xs font-bold bg-indigo-100 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 px-2 py-1 rounded-full border border-indigo-200 dark:border-indigo-500/20">
                                                    {selectedL2Features.length} / {ALL_L2_FEATURES.length}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mt-2 mb-2 px-1 border-b border-indigo-200 dark:border-indigo-500/20 pb-1">Basic Features (0ms Latency Support)</div>
                                        <div className="grid grid-cols-2 gap-2 mb-3">
                                            {BASIC_L2_FEATURES.map((feat) => {
                                                const isSel = selectedL2Features.includes(feat.internal);
                                                return (
                                                    <div key={feat.internal}
                                                        onClick={() => !isTraining && handleToggleL2Feature(feat.internal)}
                                                        className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-all ${isSel ? 'bg-indigo-100 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500/50 text-indigo-800 dark:text-indigo-200' : 'bg-white dark:bg-black/30 border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'}`}
                                                    >
                                                        <div className={`w-3.5 h-3.5 rounded-sm border flex-shrink-0 flex items-center justify-center relative ${isSel ? (isRetrainMode && initialLoadedL2Features.includes(feat.internal) ? 'bg-purple-500 border-purple-400' : 'bg-indigo-500 border-indigo-400') : 'border-slate-300 dark:border-white/20'}`}>
                                                            {isSel && <Check className="w-2.5 h-2.5 text-white" />}
                                                            {isRetrainMode && initialLoadedL2Features.includes(feat.internal) && isSel && (
                                                                <div className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-purple-300 rounded-full animate-ping"></div>
                                                            )}
                                                        </div>
                                                        <span className="text-[10px] font-medium leading-tight truncate" title={feat.name}>{feat.name}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <div className="text-[10px] font-bold text-slate-600 dark:text-slate-400 mt-2 mb-2 px-1 border-b border-slate-200 dark:border-white/10 pb-1">Advanced Features (High Latency)</div>
                                        <div className="grid grid-cols-2 gap-2 max-h-[140px] overflow-y-auto pr-1 custom-scrollbar">
                                            {ADV_L2_FEATURES.map((feat) => {
                                                const isSel = selectedL2Features.includes(feat.internal);
                                                return (
                                                    <div key={feat.internal}
                                                        onClick={() => !isTraining && handleToggleL2Feature(feat.internal)}
                                                        className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-all ${isSel ? 'bg-indigo-100 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500/50 text-indigo-800 dark:text-indigo-200' : 'bg-white dark:bg-black/30 border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'}`}
                                                    >
                                                        <div className={`w-3.5 h-3.5 rounded-sm border flex-shrink-0 flex items-center justify-center relative ${isSel ? (isRetrainMode && initialLoadedL2Features.includes(feat.internal) ? 'bg-purple-500 border-purple-400' : 'bg-indigo-500 border-indigo-400') : 'border-slate-300 dark:border-white/20'}`}>
                                                            {isSel && <Check className="w-2.5 h-2.5 text-white" />}
                                                            {isRetrainMode && initialLoadedL2Features.includes(feat.internal) && isSel && (
                                                                <div className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-purple-300 rounded-full animate-ping"></div>
                                                            )}
                                                        </div>
                                                        <span className="text-[10px] font-medium leading-tight truncate" title={feat.name}>{feat.name}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Predatory Liquidity Pipeline (PLP) */}
                                    <PredatoryLiquidityPipeline 
                                        selectedFeatures={selectedPlpFeatures}
                                        onToggleFeature={(id) => setSelectedPlpFeatures(prev => 
                                            prev.includes(id) ? prev.filter(f => f !== id) : [...prev, id]
                                        )}
                                        onSetMultipleFeatures={(ids) => setSelectedPlpFeatures(ids)}
                                        isTraining={isTraining}
                                        isRetrainMode={isRetrainMode}
                                        initialLoadedFeatures={initialLoadedPlpFeatures}
                                    />
                                </motion.div>
                            )}

                            {(dataSource === 'l2_orderbook' || dataSource === 'hybrid') && (

                                <div className="space-y-4">
                                    <div className="flex items-center justify-between p-4 bg-purple-50 dark:bg-purple-500/10 rounded-xl border border-purple-200 dark:border-purple-500/20 shadow-inner">
                                        <div>
                                            <h4 className="text-sm font-bold text-purple-700 dark:text-purple-400">Deep Training (Live Scraping)</h4>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-medium">Scrape live L2 data instead of historical.</p>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                className="sr-only peer" 
                                                checked={isDeepTraining}
                                                onChange={() => setIsDeepTraining(!isDeepTraining)}
                                                disabled={isTraining}
                                            />
                                            <div className="w-11 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-purple-500 peer-checked:to-pink-500"></div>
                                        </label>
                                    </div>

                                    {isDeepTraining ? (
                                        <div className="p-4 bg-white dark:bg-white/5 border border-purple-200 dark:border-purple-500/20 rounded-xl space-y-4">
                                            {/* Header row */}
                                            <div className="flex justify-between items-center">
                                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Target L2 Snapshots (100ms each)</label>
                                                <span className="text-sm font-bold text-purple-700 dark:text-purple-400 bg-purple-100 dark:bg-purple-500/10 px-2.5 py-1 rounded-lg border border-purple-200 dark:border-purple-500/20 font-mono">
                                                    {targetRowOptions[targetRowsIndex].toLocaleString()} Snaps
                                                </span>
                                            </div>

                                            {/* Range Slider */}
                                            <input 
                                                type="range" 
                                                min={0} 
                                                max={targetRowOptions.length - 1} 
                                                step={1}
                                                value={targetRowsIndex}
                                                onChange={(e) => handleSliderChange(parseInt(e.target.value))}
                                                disabled={isTraining}
                                                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-500"
                                            />
                                            <div className="flex justify-between text-[10px] text-slate-500 font-medium -mt-1">
                                                <span>1K</span><span>50K</span><span>500K</span><span>5M</span><span>50M</span><span>100M</span>
                                            </div>

                                            {/* Manual Input Row */}
                                            <div className="flex items-center gap-2">
                                                <div className="relative flex-1">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={100000000}
                                                        step={1000}
                                                        value={manualTargetRows}
                                                        onChange={(e) => handleManualRowInput(e.target.value)}
                                                        onFocus={() => setIsManualInputMode(true)}
                                                        onBlur={() => {
                                                            setIsManualInputMode(false);
                                                            // On blur clamp & sync slider
                                                            const num = parseInt(manualTargetRows.replace(/,/g, ''), 10);
                                                            if (!isNaN(num) && num > 0) {
                                                                const clamped = Math.max(1, Math.min(100_000_000, num));
                                                                const idx = snapToNearestPreset(clamped);
                                                                setTargetRowsIndex(idx);
                                                                setManualTargetRows(String(clamped));
                                                            } else {
                                                                setManualTargetRows(String(targetRowOptions[targetRowsIndex]));
                                                            }
                                                        }}
                                                        disabled={isTraining}
                                                        placeholder="Enter exact rows..."
                                                        className="w-full bg-slate-50 dark:bg-black/50 border border-purple-300 dark:border-purple-500/30 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-purple-500/50 focus:border-purple-400 outline-none transition-all disabled:opacity-50 placeholder-slate-400 dark:placeholder-white/20 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-purple-600/70 dark:text-purple-400/60 uppercase tracking-wider pointer-events-none">rows</span>
                                                </div>
                                                <button
                                                    onClick={() => {
                                                        const num = parseInt(manualTargetRows, 10);
                                                        if (!isNaN(num) && num > 0) {
                                                            const clamped = Math.max(1, Math.min(100_000_000, num));
                                                            const idx = snapToNearestPreset(clamped);
                                                            setTargetRowsIndex(idx);
                                                            setManualTargetRows(String(clamped));
                                                        }
                                                    }}
                                                    disabled={isTraining}
                                                    title="Apply manual value"
                                                    className="flex-shrink-0 p-2.5 rounded-xl bg-purple-100 dark:bg-purple-600/20 border border-purple-300 dark:border-purple-500/40 text-purple-700 dark:text-purple-400 hover:bg-purple-200 dark:hover:bg-purple-600/40 hover:text-purple-900 dark:hover:text-purple-200 transition-all disabled:opacity-40"
                                                >
                                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                                </button>
                                            </div>

                                            {/* Quick Preset Chips */}
                                            <div className="grid grid-cols-6 gap-1.5">
                                                {[
                                                    { label: '1K',   val: 1_000 },
                                                    { label: '10K',  val: 10_000 },
                                                    { label: '100K', val: 100_000 },
                                                    { label: '1M',   val: 1_000_000 },
                                                    { label: '10M',  val: 10_000_000 },
                                                    { label: '100M', val: 100_000_000 },
                                                ].map(({ label, val }) => {
                                                    const isActive = targetRowOptions[targetRowsIndex] === val;
                                                    return (
                                                        <button
                                                            key={label}
                                                            disabled={isTraining}
                                                            onClick={() => {
                                                                const idx = targetRowOptions.indexOf(val);
                                                                setTargetRowsIndex(idx);
                                                                setManualTargetRows(String(val));
                                                            }}
                                                            className={`py-1 text-[10px] font-black rounded-lg border transition-all ${
                                                                isActive
                                                                    ? 'bg-purple-100 dark:bg-purple-600/30 border-purple-400/80 dark:border-purple-400/60 text-purple-700 dark:text-purple-300 shadow-[0_0_8px_rgba(168,85,247,0.2)] dark:shadow-[0_0_8px_rgba(168,85,247,0.3)]'
                                                                    : 'bg-slate-100 dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:border-purple-400 dark:hover:border-purple-500/40 hover:text-purple-700 dark:hover:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-500/10'
                                                            }`}
                                                        >
                                                            {label}
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            <p className="text-[10px] text-slate-500 font-medium leading-relaxed">
                                                💡 Use the slider for quick selection or type an exact number in the input. Quick chips jump to common milestones.
                                            </p>
                                        </div>
                                    ) : (
                                        <div>
                                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Training Data Lookback (Hours)</label>
                                            <select 
                                                value={dataLookback}
                                                onChange={(e) => setDataLookback(Number(e.target.value))}
                                                disabled={isTraining}
                                                className="w-full bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-500/40 focus:border-purple-400 outline-none transition-colors disabled:opacity-50"
                                            >
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={0.08333}>Last 5 Minutes</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={0.25}>Last 15 Minutes</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={0.5}>Last 30 Minutes</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={1}>Last 1 Hour</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={4}>Last 4 Hours</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={6}>Last 6 Hours</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={12}>Last 12 Hours</option>
                                                <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={24}>Last 24 Hours</option>
                                            </select>
                                            <p className="text-xs text-slate-500 mt-1.5 ml-1 font-medium">Amount of historical tick data to use.</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {(dataSource === 'l2_orderbook' || dataSource === 'hybrid' || dataSource === 'hybrid_deep') && (
                                <div className="flex items-center justify-between p-4 bg-purple-50 dark:bg-purple-500/5 rounded-xl border border-purple-200 dark:border-purple-500/20 shadow-inner">
                                    <div>
                                        <h4 className="text-sm font-bold text-purple-700 dark:text-purple-400">Resample to Candle Interval</h4>
                                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-medium">Group High-Frequency tick data into {timeframe} candles.</p>
                                    </div>
                                    <label className="relative inline-flex items-center cursor-pointer">
                                        <input 
                                            type="checkbox" 
                                            className="sr-only peer" 
                                            checked={isResampleL2}
                                            onChange={() => setIsResampleL2(!isResampleL2)}
                                            disabled={isTraining}
                                        />
                                        <div className="w-11 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-purple-500 peer-checked:to-pink-500 shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.4)]"></div>
                                    </label>
                                </div>
                            )}

                            {(dataSource === 'l2_orderbook' || dataSource === 'hybrid') && (
                                <div className="mt-4 p-4 bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-500/30 rounded-2xl shadow-inner relative overflow-hidden">
                                    
                                    <div className="flex items-center justify-between mb-4 relative z-10">
                                        <div>
                                            <h4 className="text-sm font-black text-indigo-700 dark:text-indigo-400 flex items-center gap-2">
                                                <Activity className="w-4 h-4" /> AUTO-FEATURE SELECTION
                                            </h4>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 font-medium">Analyze live L2 metrics using <span className="text-indigo-700 dark:text-indigo-300 font-bold">Random Forest</span> & <span className="text-indigo-700 dark:text-indigo-300 font-bold">Mutual Information</span> to find the most predictive non-correlated features.</p>
                                        </div>
                                    </div>
                                    
                                    <button 
                                        onClick={handleSuggestFeatures}
                                        disabled={isTraining || isSuggesting}
                                        className={`w-full py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md relative z-10 ${isSuggesting ? 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-500/30 cursor-wait' : 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white hover:shadow-[0_0_15px_rgba(79,70,229,0.4)] border border-indigo-400/50 hover:scale-[1.02]'}`}
                                    >
                                        {isSuggesting ? (
                                            <><Loader2 className="w-4 h-4 animate-spin" /> SCANNING 50+ METRICS...</>
                                        ) : (
                                            <><BrainCircuit className="w-4 h-4" /> SUGGEST OPTIMAL METRICS</>
                                        )}
                                    </button>

                                    <AnimatePresence>
                                        {suggestedFeatures.length > 0 && (
                                            <motion.div 
                                                initial={{ opacity: 0, height: 0 }} 
                                                animate={{ opacity: 1, height: 'auto' }} 
                                                className="mt-4 space-y-2 relative z-10"
                                            >
                                                <div className="flex items-center justify-between mb-2">
                                                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Top Recommended Features:</p>
                                                    {analysisStats && (
                                                        <span className="text-[10px] bg-indigo-100 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-500/20">
                                                            Analyzed {analysisStats.rows} rows × {analysisStats.features} features
                                                        </span>
                                                    )}
                                                </div>
                                                {suggestedFeatures.map((feat, idx) => (
                                                    <div 
                                                        key={idx} 
                                                        onClick={() => !isTraining && handleToggleL2Feature(feat.internal)}
                                                        className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-all ${selectedL2Features.includes(feat.internal) ? 'bg-emerald-500/10 border-emerald-500/50 shadow-[0_0_10px_rgba(16,185,129,0.12)]' : 'bg-white dark:bg-black/40 border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'}`}
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors relative ${selectedL2Features.includes(feat.internal) ? (isRetrainMode && initialLoadedL2Features.includes(feat.internal) ? 'bg-purple-500 border-purple-400' : 'bg-emerald-500 border-emerald-400') : 'border-slate-300 dark:border-white/30'}`}>
                                                                {selectedL2Features.includes(feat.internal) && <CheckCircle2 className="w-3 h-3 text-white dark:text-black" />}
                                                                {isRetrainMode && initialLoadedL2Features.includes(feat.internal) && selectedL2Features.includes(feat.internal) && (
                                                                    <div className="absolute -top-1 -right-1 w-2 h-2 bg-purple-300 rounded-full animate-ping"></div>
                                                                )}
                                                            </div>
                                                            <span className={`text-xs font-bold ${selectedL2Features.includes(feat.internal) ? (isRetrainMode && initialLoadedL2Features.includes(feat.internal) ? 'text-purple-700 dark:text-purple-300' : 'text-emerald-800 dark:text-emerald-100') : 'text-slate-700 dark:text-slate-300'}`}>
                                                                {feat.name}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-500/30">
                                                                Score: {feat.score}%
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))}
                                                <p className="text-[10px] text-slate-500 mt-2 text-center">Click a feature to include/exclude it from training.</p>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>

                                    {/* Manual Selection Toggle */}
                                    <div className="mt-4 border-t border-indigo-200 dark:border-indigo-500/20 pt-4">
                                        <button 
                                            onClick={() => setShowManualFeatures(!showManualFeatures)}
                                            className="w-full flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors"
                                        >
                                            <span>Or Select Manually ({selectedL2Features.length}/{ALL_L2_FEATURES.length} Selected)</span>
                                            <span className="text-[10px] bg-indigo-100 dark:bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-500/20">
                                                {showManualFeatures ? 'Hide' : 'Show All'}
                                            </span>
                                        </button>
                                        
                                        <AnimatePresence>
                                            {showManualFeatures && (
                                                <motion.div 
                                                    initial={{ opacity: 0, height: 0 }} 
                                                    animate={{ opacity: 1, height: 'auto' }} 
                                                    exit={{ opacity: 0, height: 0 }}
                                                    className="mt-3 overflow-hidden"
                                                >
                                                    <div className="flex justify-end mb-2">
                                                        <button
                                                            onClick={() => {
                                                                if (selectedL2Features.length === ALL_L2_FEATURES.length) {
                                                                    setSelectedL2Features([]);
                                                                } else {
                                                                    setSelectedL2Features(ALL_L2_FEATURES.map(f => f.internal));
                                                                }
                                                            }}
                                                            disabled={isTraining}
                                                            className="text-[10px] font-bold bg-indigo-100 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 px-3 py-1 rounded-lg border border-indigo-200 dark:border-indigo-500/20 hover:bg-indigo-200 dark:hover:bg-indigo-500/20 transition-all"
                                                        >
                                                            {selectedL2Features.length === ALL_L2_FEATURES.length ? 'Deselect All' : 'Select All'}
                                                        </button>
                                                    </div>
                                                    <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mb-2 border-b border-indigo-200 dark:border-indigo-500/20 pb-1">Basic Features (0ms Latency Support)</div>
                                                    <div className="grid grid-cols-2 gap-2 mb-4">
                                                    {BASIC_L2_FEATURES.map((feat, idx) => (
                                                        <div 
                                                            key={idx} 
                                                            onClick={() => !isTraining && handleToggleL2Feature(feat.internal)}
                                                            className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-all ${selectedL2Features.includes(feat.internal) ? 'bg-indigo-100 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500/50 text-indigo-800 dark:text-indigo-200' : 'bg-white dark:bg-black/30 border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'}`}
                                                        >
                                                            <div className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center transition-colors flex-shrink-0 relative ${selectedL2Features.includes(feat.internal) ? (isRetrainMode && initialLoadedL2Features.includes(feat.internal) ? 'bg-purple-500 border-purple-400' : 'bg-indigo-500 border-indigo-400') : 'border-slate-300 dark:border-white/20'}`}>
                                                                {selectedL2Features.includes(feat.internal) && <CheckCircle2 className="w-2.5 h-2.5 text-white dark:text-black" />}
                                                                {isRetrainMode && initialLoadedL2Features.includes(feat.internal) && selectedL2Features.includes(feat.internal) && (
                                                                    <div className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-purple-300 rounded-full animate-ping"></div>
                                                                )}
                                                            </div>
                                                            <span className="text-[10px] font-medium leading-tight truncate" title={feat.name}>
                                                                {feat.name}
                                                            </span>
                                                        </div>
                                                    ))}
                                                    </div>
                                                    <div className="text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-2 border-b border-slate-200 dark:border-white/10 pb-1">Advanced Features (High Latency)</div>
                                                    <div className="grid grid-cols-2 gap-2">
                                                    {ADV_L2_FEATURES.map((feat, idx) => (
                                                        <div 
                                                            key={idx} 
                                                            onClick={() => !isTraining && handleToggleL2Feature(feat.internal)}
                                                            className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-all ${selectedL2Features.includes(feat.internal) ? 'bg-indigo-100 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500/50 text-indigo-800 dark:text-indigo-200' : 'bg-white dark:bg-black/30 border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'}`}
                                                        >
                                                            <div className={`w-3.5 h-3.5 rounded-sm border flex-shrink-0 flex items-center justify-center transition-colors flex-shrink-0 relative ${selectedL2Features.includes(feat.internal) ? (isRetrainMode && initialLoadedL2Features.includes(feat.internal) ? 'bg-purple-500 border-purple-400' : 'bg-indigo-500 border-indigo-400') : 'border-slate-300 dark:border-white/20'}`}>
                                                                {selectedL2Features.includes(feat.internal) && <CheckCircle2 className="w-2.5 h-2.5 text-white dark:text-black" />}
                                                                {isRetrainMode && initialLoadedL2Features.includes(feat.internal) && selectedL2Features.includes(feat.internal) && (
                                                                    <div className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-purple-300 rounded-full animate-ping"></div>
                                                                )}
                                                            </div>
                                                            <span className="text-[10px] font-medium leading-tight truncate" title={feat.name}>
                                                                {feat.name}
                                                            </span>
                                                        </div>
                                                    ))}
                                                    </div>
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                </div>
                            )}

                            {/* ── Predatory Liquidity Pipeline: L2 Orderbook & Hybrid (OHLCV+L2) ── */}
                            {(dataSource === 'l2_orderbook' || dataSource === 'hybrid') && (
                                <motion.div
                                    key="plp-l2-hybrid"
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="mb-5"
                                >
                                    <div className="mb-3 p-3 bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-900/30 dark:to-indigo-900/20 rounded-xl border border-purple-200 dark:border-purple-500/30 flex items-start gap-3">
                                        <div className="flex gap-1.5 mt-0.5 flex-shrink-0">
                                            <div className="w-2 h-2 rounded-full bg-purple-500 dark:bg-purple-400 animate-pulse" />
                                            <div className="w-2 h-2 rounded-full bg-indigo-500 dark:bg-indigo-400 animate-pulse [animation-delay:0.4s]" />
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold text-purple-700 dark:text-purple-300">
                                                {dataSource === 'hybrid' ? '✅ Hybrid Mode: Full PLP Quality' : '✅ L2 Mode: OBI/Spread-Powered PLP'}
                                            </p>
                                            <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                                                {dataSource === 'hybrid'
                                                    ? 'All 50 PLP features fully powered — OHLCV provides Close/Volume, L2 provides OBI/Spread.'
                                                    : 'Stop-Hunt, Sweep, SMC & Spread-based features at full quality. Volume proxies used where trade ticks are absent.'}
                                            </p>
                                        </div>
                                    </div>
                                    <PredatoryLiquidityPipeline
                                        selectedFeatures={selectedPlpFeatures}
                                        onToggleFeature={(id) => setSelectedPlpFeatures(prev =>
                                            prev.includes(id) ? prev.filter(f => f !== id) : [...prev, id]
                                        )}
                                        onSetMultipleFeatures={(ids) => setSelectedPlpFeatures(ids)}
                                        isTraining={isTraining}
                                        isRetrainMode={isRetrainMode}
                                        initialLoadedFeatures={initialLoadedPlpFeatures}
                                    />
                                </motion.div>
                            )}
                        </div>

                        {(dataSource === 'ohlcv' || dataSource === 'hybrid') && (
                                <div className="mb-4">
                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Historical Period (Date Range)</label>
                                    <div className="flex items-center gap-3">
                                        <div className="flex-1">
                                            <input 
                                                type="date" 
                                                value={ohlcvStartDate}
                                                onChange={(e) => setOhlcvStartDate(e.target.value)}
                                                disabled={isTraining}
                                                className="w-full bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400 outline-none transition-colors disabled:opacity-50 dark:[color-scheme:dark]"
                                            />
                                            <div className="text-[10px] text-slate-500 mt-1 ml-1 uppercase font-bold">Start Date</div>
                                        </div>
                                        <div className="text-slate-500 font-bold">-</div>
                                        <div className="flex-1">
                                            <input 
                                                type="date" 
                                                value={ohlcvEndDate}
                                                onChange={(e) => setOhlcvEndDate(e.target.value)}
                                                disabled={isTraining}
                                                className="w-full bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400 outline-none transition-colors disabled:opacity-50 dark:[color-scheme:dark]"
                                            />
                                            <div className="text-[10px] text-slate-500 mt-1 ml-1 uppercase font-bold">End Date</div>
                                        </div>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-2 ml-1 font-medium">Data will be fetched from the exchange via CCXT with pagination.</p>
                                </div>
                        )}

                        {(dataSource === 'ohlcv' || dataSource === 'hybrid' || dataSource === 'historical_trades') && (
                            <div className="mt-4 bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-2xl p-5 shadow-inner">
                                <div className="flex items-center justify-between mb-4">
                                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300 mb-3">
                                        <Activity className="w-4 h-4 text-cyan-600 dark:text-cyan-400" /> Feature Engineering Studio
                                    </label>
                                    <span className="flex items-center gap-2">
                                        <button
                                            onClick={() => {
                                                const allInds = INDICATOR_CATEGORIES.flatMap(c => c.indicators);
                                                if (selectedIndicators.length === allInds.length) {
                                                    setSelectedIndicators([]);
                                                } else {
                                                    setSelectedIndicators(allInds);
                                                }
                                            }}
                                            disabled={isTraining}
                                            className="text-xs font-bold bg-cyan-100 dark:bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 px-3 py-1 rounded-lg border border-cyan-200 dark:border-cyan-500/20 hover:bg-cyan-200 dark:hover:bg-cyan-500/20 transition-all"
                                        >
                                            {selectedIndicators.length === INDICATOR_CATEGORIES.flatMap(c => c.indicators).length ? 'Deselect All' : 'Select All'}
                                        </button>
                                        <span className="text-xs font-bold text-cyan-700 dark:text-cyan-400 bg-cyan-100 dark:bg-cyan-500/10 px-2.5 py-1 rounded-md border border-cyan-200 dark:border-cyan-500/20">
                                            {selectedIndicators.length} Selected
                                        </span>
                                    </span>
                                </div>

                                {/* Preset Packs */}
                                <div className="mb-5 bg-slate-50 dark:bg-white/5 p-3 rounded-xl border border-slate-200 dark:border-white/5">
                                    <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest mb-2">Preset Packs</p>
                                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                                        {PRESET_PACKS.map(pack => (
                                            <button
                                                key={pack.name}
                                                disabled={isTraining}
                                                onClick={() => applyPresetPack(pack.list)}
                                                className="py-2 px-2 rounded-lg text-xs font-semibold bg-white dark:bg-black/50 border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 hover:border-cyan-400 dark:hover:border-cyan-500/30 text-slate-700 dark:text-slate-300 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                                            >
                                                <span>{pack.icon}</span> <span className="truncate">{pack.name}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Categorized Indicators */}
                                <div className="space-y-4 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                                    {INDICATOR_CATEGORIES.map(category => (
                                        <div key={category.name} className="space-y-2">
                                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-white/5 pb-1">
                                                {category.name}
                                            </p>
                                            <div className="flex flex-wrap gap-2">
                                                {category.indicators.map(ind => (
                                                    <button
                                                        key={ind}
                                                        disabled={isTraining}
                                                        onClick={() => handleToggleIndicator(ind)}
                                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all duration-300 relative flex flex-col items-center justify-center gap-0.5 overflow-visible ${selectedIndicators.includes(ind) ? (isRetrainMode && initialLoadedIndicators.includes(ind) ? 'bg-purple-500/15 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/50 dark:border-purple-400/50 shadow-[0_0_15px_rgba(168,85,247,0.25)] dark:shadow-[0_0_15px_rgba(168,85,247,0.4)] scale-105' : 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-400 border-cyan-500/50 dark:border-cyan-400/50 shadow-[0_0_10px_rgba(34,211,238,0.15)] dark:shadow-[0_0_10px_rgba(34,211,238,0.2)]') : 'bg-slate-100 dark:bg-black/60 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/30 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10'}`}
                                                    >
                                                        <span>{ind}</span>
                                                        {MULTI_PARAM_MAP[ind] && selectedIndicators.includes(ind) && (
                                                            <span className="text-[9px] font-normal text-cyan-700/80 dark:text-cyan-200/80 leading-none">{MULTI_PARAM_MAP[ind]}</span>
                                                        )}
                                                        {isRetrainMode && initialLoadedIndicators.includes(ind) && selectedIndicators.includes(ind) && (
                                                            <div className="absolute -top-1 -right-1 w-2 h-2 bg-purple-400 rounded-full animate-ping"></div>
                                                        )}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Custom Indicators Builder */}
                        <CustomIndicatorBuilder 
                            dataSource={dataSource}
                            customIndicators={customIndicators}
                            setCustomIndicators={setCustomIndicators}
                            asmcHtf={asmcHtf}
                            setAsmcHtf={setAsmcHtf}
                            asmcLtf={asmcLtf}
                            setAsmcLtf={setAsmcLtf}
                            disabled={isTraining}
                        />

                        {/* Alternative Data (Google Trends, Fear & Greed, GitHub) */}
                        <AlternativeDataSettings 
                            isTraining={isTraining}
                            selectedAltFeatures={selectedAltFeatures}
                            setSelectedAltFeatures={setSelectedAltFeatures}
                        />

                        {/* God Mode ML Integration */}
                        <GodModeFeaturesSettings 
                            isTraining={isTraining}
                            selectedFeatures={selectedGodModeFeatures}
                            setSelectedFeatures={setSelectedGodModeFeatures}
                        />

                        <AdvancedExecutionSettings 
                            isTraining={isTraining}
                            executionStrategy={executionStrategy}
                            setExecutionStrategy={setExecutionStrategy}
                            icebergSlices={icebergSlices}
                            setIcebergSlices={setIcebergSlices}
                            twapDuration={twapDuration}
                            setTwapDuration={setTwapDuration}
                        />

                        <div className="p-5 mt-4 bg-gradient-to-br from-purple-50 to-blue-50 dark:from-purple-900/20 dark:to-blue-900/10 rounded-2xl border border-purple-200 dark:border-white/10 shadow-inner">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                        <BrainCircuit className="w-4 h-4 text-purple-600 dark:text-purple-400" /> Auto Retrain
                                    </h4>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 font-medium">Keep model updated with fresh data automatically</p>
                                </div>
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input 
                                        type="checkbox" 
                                        className="sr-only peer" 
                                        checked={isAutoRetrain}
                                        onChange={() => setIsAutoRetrain(!isAutoRetrain)}
                                        disabled={isTraining}
                                    />
                                    <div className="w-12 h-6 bg-slate-300 dark:bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all border-slate-300 dark:border-white/5 peer-checked:bg-gradient-to-r peer-checked:from-cyan-500 peer-checked:to-blue-500 shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.4)]"></div>
                                </label>
                            </div>
                            
                            {isAutoRetrain && (
                                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-white/5">
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Retrain Interval (Hours)</label>
                                    <select 
                                        value={retrainInterval}
                                        onChange={(e) => setRetrainInterval(Number(e.target.value))}
                                        disabled={isTraining}
                                        className="w-full bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400 outline-none transition-colors"
                                    >
                                        <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={1}>Every 1 Hour</option>
                                        <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={6}>Every 6 Hours</option>
                                        <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={12}>Every 12 Hours</option>
                                        <option className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white" value={24}>Every 24 Hours</option>
                                    </select>
                                </div>
                            )}

                            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-white/5">
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Prediction Target</label>
                                <select 
                                    value={predictionTarget}
                                    onChange={(e) => setPredictionTarget(e.target.value)}
                                    disabled={isTraining}
                                    className="w-full bg-white dark:bg-black/50 backdrop-blur-md border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400 outline-none transition-all shadow-inner"
                                >
                                    <option 
                                        value="classification" 
                                        disabled={['MuZero', 'Meta-RL', 'HRL', 'MAPPO'].includes(algorithm)}
                                        className={`bg-white dark:bg-gray-900 text-slate-900 dark:text-white ${['MuZero', 'Meta-RL', 'HRL', 'MAPPO'].includes(algorithm) ? 'opacity-30' : ''}`}
                                    >
                                        Classification (Up/Down Return)
                                    </option>
                                    <option 
                                        value="regression"
                                        disabled={['MuZero', 'Meta-RL', 'HRL', 'MAPPO'].includes(algorithm)}
                                        className={`bg-white dark:bg-gray-900 text-slate-900 dark:text-white ${['MuZero', 'Meta-RL', 'HRL', 'MAPPO'].includes(algorithm) ? 'opacity-30' : ''}`}
                                    >
                                        Regression (Exact Future Price)
                                    </option>
                                    <option value="advanced_setup" className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white">Advanced SMC Setups (Aether)</option>
                                    <option value="smc_dynamic_mtf" className="bg-white dark:bg-gray-900 text-slate-900 dark:text-white">SMC Dynamic MTF Target (1:2 R:R)</option>
                                </select>
                                {['MuZero', 'Meta-RL', 'HRL', 'MAPPO'].includes(algorithm) && (
                                    <p className="text-[10px] text-purple-600 dark:text-purple-400 mt-2 flex items-start gap-1.5">
                                        <Layers className="w-3 h-3 flex-shrink-0 mt-0.5" />
                                        <span>Advanced RL models use SL/TP setup as reward bounds. Classification/Regression is faded out.</span>
                                    </p>
                                )}
                            </div>
                            
                            {isAutoRetrain && (
                                <div className="mt-4">
                                    <ContinualLearningConfig 
                                        enableEwc={enableEwc}
                                        setEnableEwc={setEnableEwc}
                                        ewcLambda={ewcLambda}
                                        setEwcLambda={setEwcLambda}
                                    />
                                </div>
                            )}
                        </div>
                            </div>
                        </div>
                    </div>

                    <div className={`cosmo-studio-footer ${isPhoneMobileUI ? 'pt-1.5 mt-1 gap-1.5' : 'pt-3 mt-2 gap-3'} relative z-10 flex flex-col sm:flex-row sm:items-center justify-between border-t border-slate-200 dark:border-slate-800/80`}>
                        <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                            <span className="w-2 h-2 rounded-full bg-cyan-400 flex-shrink-0" />
                            <span className="truncate">
                                Ready: <strong className="text-slate-800 dark:text-white">{symbol}</strong> ({timeframe}) · <strong className="text-indigo-600 dark:text-indigo-300">{isEnsemble ? `Ensemble (${ensembleMethod})` : algorithm}</strong> · <strong className="text-emerald-600 dark:text-emerald-400">{allStudioFeatures.length} features</strong>
                            </span>
                        </div>
                        <div className="flex-1 sm:max-w-xl">
                            {!isTraining ? (
                                <button
                                    type="button"
                                    onClick={handleStartTraining}
                                    disabled={!symbol || (dataSource === 'hybrid_deep' && (isHybridScraping || !selectedHybridFile))}
                                    className={`cosmo-studio-launch-btn w-full ${isPhoneMobileUI ? 'py-2 px-3 rounded-xl text-[11px] gap-1.5' : 'py-3 px-6 rounded-xl text-xs gap-2.5'} font-bold uppercase tracking-wider flex items-center justify-center transition-colors shadow-md cursor-pointer ${
                                        (!symbol || (dataSource === 'hybrid_deep' && (isHybridScraping || !selectedHybridFile)))
                                            ? 'opacity-50 cursor-not-allowed bg-slate-200 dark:bg-slate-800 text-slate-500'
                                            : isRetrainMode
                                                ? 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white border border-purple-400/30'
                                                : 'bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 hover:from-cyan-500 hover:via-blue-500 hover:to-indigo-500 text-white border border-cyan-400/30'
                                    }`}
                                >
                                    <Play className="w-3.5 h-3.5 fill-current" />
                                    <span>{isRetrainMode ? 'Launch Incremental Fine-Tuning' : 'Launch Deep Training Pipeline'}</span>
                                </button>
                            ) : (
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setShowTerminal(true)}
                                        className={`flex-1 ${isPhoneMobileUI ? 'py-2 px-2.5 text-[11px]' : 'py-3 px-4 text-xs'} rounded-xl font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 hover:bg-cyan-500/25 transition-colors cursor-pointer`}
                                    >
                                        <Activity className="w-3.5 h-3.5" /> Live Console
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleCancelTraining}
                                        className={`flex-1 ${isPhoneMobileUI ? 'py-2 px-2.5 text-[11px]' : 'py-3 px-4 text-xs'} rounded-xl font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/35 hover:bg-rose-500/20 transition-colors cursor-pointer`}
                                    >
                                        <XCircle className="w-3.5 h-3.5" /> Stop Job
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Live Execution Terminal Modal */}
                <AnimatePresence>
                    {showTerminal && (
                        <motion.div 
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            className={`fixed inset-0 z-[100] flex items-center justify-center ${isPhoneMobileUI ? 'p-2' : 'p-6'} bg-slate-950/80`}
                        >
                            <div className={`w-full max-w-6xl ${isPhoneMobileUI ? 'h-[92dvh]' : 'h-[85vh]'} relative flex flex-col min-h-0`}>
                                {!isPhoneMobileUI && (
                                    <button 
                                        onClick={() => setShowTerminal(false)}
                                        className="absolute -top-12 right-0 p-2 text-slate-400 hover:text-white transition-colors"
                                    >
                                        <XCircle className="w-8 h-8" />
                                    </button>
                                )}

                                {/* TV Chart Button placed over the terminal header */}
                                {!isPhoneMobileUI && (
                                    <div className="absolute -top-2 right-24 z-[60]">
                                        <FloatingTVChartButton symbol={symbol} exchange={exchange} />
                                    </div>
                                )}

                                <div className="flex flex-col bg-[#070B14] border border-cyan-500/30 rounded-2xl shadow-2xl overflow-hidden h-full relative z-10 w-full">
                                    {/* Header */}
                        <div className={`${isPhoneMobileUI ? 'px-3 py-2.5' : 'px-6 py-4'} bg-gradient-to-r from-cyan-900/40 to-blue-900/20 border-b border-cyan-500/20 flex items-center justify-between gap-2`}>
                            <div className="flex items-center gap-2 min-w-0">
                                <Terminal className={`${isPhoneMobileUI ? 'w-4 h-4' : 'w-5 h-5'} text-cyan-400 shrink-0`} />
                                <span className={`${isPhoneMobileUI ? 'text-xs' : 'text-sm'} font-mono text-cyan-100 tracking-wider font-bold truncate`}>LIVE_CONSOLE_OUTPUT</span>
                            </div>
                            {isPhoneMobileUI ? (
                                <button
                                    type="button"
                                    onClick={() => setShowTerminal(false)}
                                    className="p-1 rounded-lg bg-white/10 text-slate-200 hover:text-white cursor-pointer shrink-0"
                                    aria-label="Close terminal"
                                >
                                    <XCircle className="w-5 h-5" />
                                </button>
                            ) : (
                                <div className="flex gap-2">
                                    <div className="w-3.5 h-3.5 rounded-full bg-red-500/50 border border-red-400 shadow-[0_0_10px_#ef4444]"></div>
                                    <div className="w-3.5 h-3.5 rounded-full bg-yellow-500/50 border border-yellow-400 shadow-[0_0_10px_#eab308]"></div>
                                    <div className="w-3.5 h-3.5 rounded-full bg-green-500/50 border border-green-400 shadow-[0_0_10px_#22c55e]"></div>
                                </div>
                            )}
                        </div>

                    {/* Progress Bar */}
                    {currentJob && (
                        <div className="h-1.5 bg-gray-900 w-full relative overflow-hidden shadow-inner">
                            <motion.div 
                                className={`absolute top-0 left-0 h-full ${currentJob.status === 'FAILED' ? 'bg-red-500 shadow-[0_0_10px_#ef4444]' : currentJob.status === 'COMPLETED' ? 'bg-emerald-500 shadow-[0_0_10px_#10b981]' : 'bg-gradient-to-r from-cyan-400 to-purple-500 shadow-[0_0_15px_#22d3ee]'}`}
                                initial={{ width: 0 }}
                                animate={{ width: `${currentJob.progress}%` }}
                                transition={{ duration: 0.5 }}
                            />
                        </div>
                    )}

                    {/* Terminal Logs Area */}
                    <div className={`flex-1 ${isPhoneMobileUI ? 'p-2.5 text-[11px] leading-snug' : 'p-5 text-sm leading-relaxed'} overflow-y-auto custom-scrollbar font-mono`}>
                        {!currentJob ? (
                            <div className="h-full flex flex-col items-center justify-center text-gray-600 space-y-4">
                                <Database className="w-12 h-12 opacity-20" />
                                <p>Awaiting training instructions...</p>
                            </div>
                        ) : (
                            <div className="space-y-1.5 pb-8">
                                <AnimatePresence>
                                    {currentJob.logs.map((log, idx) => {
                                        // Ignore raw timestamps for JSON extraction
                                        const cleanLog = log.replace(/^\[\d{2}:\d{2}:\d{2}\]\s*/, '');
                                        
                                        if (cleanLog.startsWith('[METRICS]')) {
                                            try {
                                                const metrics = JSON.parse(cleanLog.replace('[METRICS]', '').trim());
                                                return (
                                                    <motion.div key={idx} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="mt-4 mb-4 p-4 bg-gradient-to-br from-emerald-900/40 to-cyan-900/20 border border-emerald-500/30 rounded-xl shadow-[0_0_20px_rgba(10,185,129,0.15)]">
                                                        <h4 className="text-emerald-400 font-bold text-xs mb-2 tracking-widest flex items-center gap-2">
                                                            <Activity className="w-4 h-4" /> PERFORMANCE METRICS
                                                        </h4>
                                                        <div className="grid grid-cols-2 gap-4">
                                                            {Object.entries(metrics).map(([k, v]) => (
                                                                <div key={k} className="bg-black/40 rounded-lg p-3 border border-emerald-500/10">
                                                                    <div className="text-emerald-100/50 text-[10px] uppercase font-bold tracking-wider">{k}</div>
                                                                    <div className="text-emerald-400 text-lg font-black mt-1 drop-shadow-[0_0_5px_#10b981]">{Number(v).toFixed(4)}</div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </motion.div>
                                                );
                                            } catch (e) { return null; }
                                        }

                                        if (cleanLog.startsWith('[EQUITY_CURVE]')) {
                                            try {
                                                const equityData = JSON.parse(cleanLog.replace('[EQUITY_CURVE]', '').trim());
                                                return <EquityCurveChart key={idx} data={equityData} />;
                                            } catch (e) { return null; }
                                        }

                                        if (cleanLog.startsWith('[FEATURE_IMPORTANCE]')) {
                                            try {
                                                const featureData = JSON.parse(cleanLog.replace('[FEATURE_IMPORTANCE]', '').trim());
                                                return <FeatureImportanceChart key={idx} data={featureData} />;
                                            } catch (e) { return null; }
                                        }

                                        if (cleanLog.startsWith('[CORRELATION]')) {
                                            try {
                                                const corrData = JSON.parse(cleanLog.replace('[CORRELATION]', '').trim());
                                                const models = Object.keys(corrData);
                                                return (
                                                    <motion.div key={idx} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="mt-4 mb-4 p-4 bg-gradient-to-br from-indigo-900/40 to-purple-900/20 border border-indigo-500/30 rounded-xl shadow-[0_0_20px_rgba(99,102,241,0.15)]">
                                                        <h4 className="text-indigo-400 font-bold text-xs mb-3 tracking-widest flex items-center gap-2">
                                                            <Activity className="w-4 h-4" /> MODEL PREDICTION CORRELATION
                                                        </h4>
                                                        <div className="overflow-x-auto">
                                                            <table className="w-full text-left text-[10px] text-slate-300">
                                                                <thead className="bg-black/40 border-b border-indigo-500/20">
                                                                    <tr>
                                                                        <th className="p-2 font-bold text-indigo-300">Model</th>
                                                                        {models.map(m => <th key={m} className="p-2 font-bold text-indigo-300 text-center">{m}</th>)}
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    {models.map(rowModel => (
                                                                        <tr key={rowModel} className="border-b border-indigo-500/10 last:border-0 hover:bg-white/5">
                                                                            <td className="p-2 font-bold text-slate-200">{rowModel}</td>
                                                                            {models.map(colModel => {
                                                                                const val = corrData[rowModel][colModel];
                                                                                const isHigh = val > 0.85;
                                                                                const isLow = val < 0.4;
                                                                                return (
                                                                                    <td key={colModel} className={`p-2 text-center font-mono font-bold ${isHigh && rowModel !== colModel ? 'text-red-400' : isLow ? 'text-emerald-400' : 'text-slate-400'}`}>
                                                                                        {val.toFixed(2)}
                                                                                    </td>
                                                                                );
                                                                            })}
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                        <p className="text-[9px] text-slate-500 mt-2">Red: High correlation (bad for ensemble). Green: Low correlation (good).</p>
                                                    </motion.div>
                                                );
                                            } catch (e) { return null; }
                                        }

                                        let textColor = "text-gray-300";
                                        
                                        if (log.includes("ERROR")) textColor = "text-red-400 drop-shadow-[0_0_5px_#ef4444]";
                                        else if (log.includes("complete") || log.includes("successfully")) textColor = "text-emerald-400 drop-shadow-[0_0_5px_#10b981]";
                                        else if (log.includes("Epoch") || log.includes("Loss")) textColor = "text-cyan-400 drop-shadow-[0_0_5px_#22d3ee]";
                                        else if (log.includes("Fetching") || log.includes("Calculating")) textColor = "text-yellow-400";
                                        else if (log.includes("[Trade Scraper]") || log.includes("[Scraper]")) textColor = "text-amber-400 drop-shadow-[0_0_5px_#f59e0b]";
                                        else if (log.includes("🛑") || log.includes("cancelled") || log.includes("stopped")) textColor = "text-orange-400";

                                        if (isThermalGuardActive()) {
                                            return (
                                                <div key={idx} className={`break-words ${textColor}`}>
                                                    <span className="text-cyan-800 mr-3 opacity-50 select-none">root@core:~#</span>
                                                    {log}
                                                </div>
                                            );
                                        }

                                        return (
                                            <motion.div 
                                                key={idx}
                                                initial={{ opacity: 0, x: -10 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                className={`break-words ${textColor}`}
                                            >
                                                <span className="text-cyan-800 mr-3 opacity-50 select-none">root@core:~#</span>
                                                {log}
                                            </motion.div>
                                        );
                                    })}
                                </AnimatePresence>
                                
                                {isTraining && (
                                    <div className="flex items-center gap-2 text-cyan-400 mt-4 animate-pulse">
                                        <span className="text-cyan-800">root@core:~#</span>
                                        <span className="w-2.5 h-5 bg-cyan-400 shadow-[0_0_8px_#22d3ee]"></span>
                                    </div>
                                )}
                                <div ref={logsEndRef} />
                            </div>
                        )}
                    </div>

                    {/* Footer Status */}
                    {currentJob && (() => {
                        const isCancelled = currentJob.status === 'FAILED' && 
                            currentJob.error_message && 
                            currentJob.error_message.toLowerCase().includes('cancelled');
                        
                        const statusLabel = isCancelled ? 'STOPPED BY USER' : currentJob.status;
                        const statusColor = currentJob.status === 'COMPLETED' 
                            ? 'bg-emerald-500/20 text-emerald-400 border-t border-emerald-500/30'
                            : isCancelled 
                                ? 'bg-orange-500/20 text-orange-400 border-t border-orange-500/30'
                                : currentJob.status === 'FAILED'
                                    ? 'bg-red-500/20 text-red-400 border-t border-red-500/30'
                                    : 'bg-cyan-500/10 text-cyan-400 border-t border-cyan-500/20';
                        
                        const StatusIcon = currentJob.status === 'COMPLETED' ? CheckCircle2
                            : isCancelled ? XCircle
                            : currentJob.status === 'FAILED' ? XCircle
                            : Loader2;
                        
                        return (
                            <div className={`px-6 py-3 text-xs font-mono font-bold flex items-center justify-between ${statusColor}`}>
                                <div className="flex items-center gap-2 tracking-widest">
                                    <StatusIcon className={`w-4 h-4 ${currentJob.status === 'RUNNING' ? 'animate-spin' : ''}`} />
                                    SYSTEM_STATUS: {statusLabel}
                                </div>
                                <div className="flex items-center gap-3">
                                    {currentJob.status === 'COMPLETED' && currentJob.output_model_id && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDeployModelId(currentJob.output_model_id!);
                                                setShowDeployModal(true);
                                            }}
                                            className="px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-400/40 font-sans text-xs font-bold flex items-center gap-1.5 transition-all"
                                        >
                                            <Rocket className="w-3.5 h-3.5" /> 1-Click Deploy
                                        </button>
                                    )}
                                    <span>{currentJob.progress.toFixed(0)}%</span>
                                </div>
                            </div>
                        );
                    })()}
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Visualizer Floating Modal */}
            {algorithm.includes('-RL') ? (
                <RLTrainingVisualizer
                    isOpen={showVisualizer}
                    onClose={() => setShowVisualizer(false)}
                    jobId={currentJob?.id || ''}
                    algorithm={algorithm}
                    symbol={symbol}
                />
            ) : (
                <DatasetVisualizerModal 
                    isOpen={showVisualizer} 
                    onClose={() => setShowVisualizer(false)} 
                    symbol={symbol} 
                />
            )}

            <ShapValueModal
                isOpen={showShapModal}
                onClose={() => setShowShapModal(false)}
                data={shapData}
                method={shapMethod}
            />

            <FeatureCorrelationModal
                isOpen={showCorrelationModal}
                onClose={() => setShowCorrelationModal(false)}
                selectedFeatures={[...selectedIndicators, ...selectedL2Features, ...selectedTradeFeatures, ...selectedPlpFeatures, ...selectedAltFeatures, ...selectedGodModeFeatures, ...customFeatures.map(f => f.name)]}
            />

            <CustomFeatureBuilder
                isOpen={showFeatureBuilder}
                onClose={() => setShowFeatureBuilder(false)}
                onAddCustomFeature={handleAddCustomFeature}
            />

            <ModelComparisonModal
                isOpen={showCompareModal}
                onClose={() => setShowCompareModal(false)}
                onOpenDeploy={(mid) => {
                    setShowCompareModal(false);
                    setDeployModelId(mid);
                    setShowDeployModal(true);
                }}
                onRetrainSuccess={async (jobId) => {
                    setShowCompareModal(false);
                    try {
                        const job = await mlTrainingService.getJobStatus(jobId);
                        setCurrentJob(job);
                        setShowTerminal(true);
                    } catch {
                        // Ignore if polling handles later
                    }
                }}
            />

            <TrainingPresetsModal
                isOpen={showPresetsModal}
                onClose={() => setShowPresetsModal(false)}
                currentConfig={{
                    symbol,
                    timeframe,
                    algorithm,
                    dataSource,
                    config: {
                        dataset_type: dataSource,
                        exchange,
                        epochs,
                        learning_rate: learningRate,
                        max_depth: maxDepth,
                        prediction_target: predictionTarget,
                        eval_metric: evalMetric,
                        split_method: splitMethod,
                        is_auto_retrain: isAutoRetrain,
                        retrain_interval_hours: retrainInterval,
                        indicators: selectedIndicators,
                        l2_features: selectedL2Features,
                        trade_features: selectedTradeFeatures,
                        plp_features: selectedPlpFeatures,
                        alt_features: selectedAltFeatures,
                    },
                }}
                onApplyConfig={handleApplyPresetOrCloneConfig}
            />

            <OneClickDeployModal
                isOpen={showDeployModal}
                onClose={() => setShowDeployModal(false)}
                initialModelId={deployModelId}
            />
        </div>
    );
};

export default CryptoModelTrainingStudio;
