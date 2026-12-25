import apiClient from './client';

export interface TrainingJob {
    id: string;
    symbol: string;
    timeframe: string;
    algorithm: string;
    market_type?: string;
    status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'PAUSED';
    progress: number;
    logs: string[];
    output_model_id?: string;
    error_message?: string;
    created_at: string;
    updated_at?: string;
    completed_at?: string;
}

export interface TrainingConfig {
    symbol: string;
    timeframe: string;
    algorithm: string;
    config: {
        indicators: string[];
        epochs: number;
        dataset_type?: string;
        data_source?: string;
        is_auto_retrain?: boolean;
        retrain_interval_hours?: number;
        data_lookback_hours?: number;
        ohlcv_start_date?: string;
        ohlcv_end_date?: string;
        resample_l2?: boolean;
        prediction_target?: string;
        missing_data_strategy?: string;
        outlier_removal?: string;
        scaling_method?: string;
        fractional_diff?: boolean;
        fractional_d_value?: number;
        apply_pca_collinearity?: boolean;
        apply_shap_selection?: boolean;
        shap_variance_threshold?: number;
        auto_feature_selection?: boolean;
        auto_feature_count?: number;
        missing_data_threshold?: number;
        fee_threshold?: number;
        augmentation_strategy?: string;
        augmentation_factor?: number;
        augmentation_samples?: number;
        use_clustered_importance?: boolean;
        enable_ewc?: boolean;
        ewc_lambda?: number;
        enable_adversarial?: boolean;
        adversarial_epsilon?: number;
        eval_metric?: string;
        split_method?: string;
        purge_length?: number;
        train_ratio?: number;
        val_ratio?: number;
        test_ratio?: number;
        imbalance_strategy?: string;
        forecast_horizon?: number;
        lookback_window?: number;
        learning_rate?: number;
        max_depth?: number;
        model_name?: string;
        exchange?: string;
        is_deep_training?: boolean;
        target_rows?: number;
        l2_features?: string[];
        initial_balance?: number; // ✅ New
        commission?: number;      // ✅ New
        slippage?: number;        // ✅ New
        max_allowed_drawdown?: number; // ✅ Risk Layer
        sequence_length?: number; // ✅ New
        target_model_id?: string;
        fine_tune?: boolean;
        is_cross_algorithm_transfer?: boolean;
        trade_file?: string;
        bar_type?: string;
        bar_size?: string;
        volume_threshold?: string;
        trade_features?: string[];
        // L2 Snapshot params (new)
        l2_snapshot_file?: string;
        l2_processing_mode?: string;
        hybrid_snapshot_file?: string; // ✅ Hybrid Deep
        hybrid_deep_trade_features?: string[]; // ✅ Hybrid Deep (L2 + aggTrade)
        plp_features?: string[]; // ✅ Predatory Liquidity Pipeline (PLP) Features
        merged_file?: string; // ✅ Merged Mega Dataset
        use_merged_file?: boolean; // ✅ Flag to use merged dataset
        execution_strategy?: string;
        iceberg_slices?: number;
        twap_duration_minutes?: number;
        alt_features?: string[];
        use_automl?: boolean;
        automl_trials?: number;
        is_ensemble?: boolean;
        ensemble_method?: 'voting' | 'stacking' | 'rl_moe';
        base_models?: string[];
        meta_model?: string;
        voting_strategy?: 'hard' | 'soft';
        auto_optimize_weights?: boolean;
        feature_subspacing?: boolean;
        rlAlgorithm?: 'PPO' | 'SAC' | 'A2C' | 'DDPG' | 'TD3' | 'DQN';
        moeRewardTarget?: 'PnL' | 'Sharpe' | 'Sortino';
        moeMode?: 'preset' | 'custom';
        custom_indicators?: any[];
        custom_features?: any[];
        asmc_htf?: string;
        asmc_ltf?: string;
        god_mode_features?: string[];
    };
}

export const mlTrainingService = {
    startTraining: async (config: TrainingConfig): Promise<TrainingJob> => {
        const response = await apiClient.post('/model-training/train', config);
        return response.data;
    },

    getJobs: async (): Promise<TrainingJob[]> => {
        const response = await apiClient.get('/model-training/jobs');
        return response.data;
    },

    getJobStatus: async (jobId: string): Promise<TrainingJob> => {
        const response = await apiClient.get(`/model-training/jobs/${jobId}`);
        return response.data;
    },

    cancelTraining: async (jobId: string): Promise<TrainingJob> => {
        const response = await apiClient.post(`/model-training/jobs/${jobId}/cancel`);
        return response.data;
    },

    pauseTraining: async (jobId: string): Promise<TrainingJob> => {
        const response = await apiClient.post(`/model-training/jobs/${jobId}/pause`);
        return response.data;
    },

    resumeTraining: async (jobId: string): Promise<TrainingJob> => {
        const response = await apiClient.post(`/model-training/jobs/${jobId}/resume`);
        return response.data;
    },

    mergeDataset: async (symbol: string, file: File | null): Promise<{
        status: string;
        merged_filename: string;
        total_rows: number;
        sources: any;
    }> => {
        const formData = new FormData();
        formData.append('symbol', symbol);
        if (file) {
            formData.append('file', file);
        }

        const response = await apiClient.post('/model-training/dataset/merge', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });
        return response.data;
    }
};
