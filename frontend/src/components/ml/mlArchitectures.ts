/**
 * Shared ML architecture classifiers and feature-support lists for Crypto Model Training Studio.
 */

export const STUBBED_EXPERIMENTAL_ALGOS: readonly string[] = [
    'MuZero',
    'Meta-RL',
    'HRL',
    'MAPPO',
    'GAIL',
];

export const STUBBED_EXPERIMENTAL_REASON =
    'Experimental / Coming Soon — disabled to prevent training uncalibrated dummy models.';

export const ADVANCED_SETUP_SUPPORTED_ALGOS: readonly string[] = [
    'LSTM',
    'GRU',
    'TCN',
    '1D-CNN',
    'DeepLOB',
    'Transformer',
    'PPO-RL',
    'SAC-RL',
    'A2C-RL',
    'DDPG-RL',
    'TD3-RL',
    'DQN-RL',
    'QR-DQN',
    'CQL',
    'Decision-Transformer',
    'Liquid-NN',
    'Ensemble Model',
    'Mamba SSM',
    'KAN Network',
    'JEPA World Model',
    'Time-LLM',
    'TTFT',
    'GNN-RL',
    'SNN Liquid',
    'Sparse MoE Router',
    'Random Forest',
    'XGBoost',
    'LightGBM',
    'CatBoost',
];

export function isStubbedExperimentalAlgo(algorithm?: string | null): boolean {
    if (!algorithm) return false;
    const normalized = algorithm.trim().toLowerCase();
    return STUBBED_EXPERIMENTAL_ALGOS.some((a) => a.toLowerCase() === normalized);
}

export function isRLArchitecture(algorithm?: string | null): boolean {
    if (!algorithm) return false;
    const upper = algorithm.trim().toUpperCase();
    return (
        upper.includes('-RL') ||
        upper.includes('RL-BASED MOE') ||
        [
            'QR-DQN',
            'CQL',
            'GAIL',
            'DECISION-TRANSFORMER',
            'LIQUID-NN',
            'MUZERO',
            'META-RL',
            'HRL',
            'MAPPO',
        ].includes(upper)
    );
}
