import api from './api';
import { CustomMLModel } from '@/types';

const mapModel = (data: any): CustomMLModel => {
    const versions =
        data.versions?.map((v: any) => ({
            ...v,
            fileName: v.file_path?.split('/').pop() || v.file_path,
            uploadDate: v.upload_date,
            datasetPath: v.dataset_path ?? v.datasetPath,
        })) || [];
    const activeVer =
        versions.find((v: any) => v.id === data.active_version_id) || versions[0];
    return {
        ...data,
        modelType: data.model_type,
        marketType: data.market_type,
        activeVersionId: data.active_version_id,
        datasetPath: data.dataset_path ?? data.datasetPath ?? activeVer?.datasetPath,
        versions,
    };
};

export const mlModelsService = {
    // Get all custom models for the user (zero-arg compatible with React Query queryFn)
    getModels: async (): Promise<CustomMLModel[]> => {
        const response = await api.get('/ml-models');
        return response.data.map(mapModel);
    },

    // Get custom models filtered by market type
    getModelsByMarket: async (marketType: 'crypto' | 'forex' | 'stocks'): Promise<CustomMLModel[]> => {
        const response = await api.get('/ml-models', {
            params: { market_type: marketType },
        });
        return response.data.map(mapModel);
    },

    // Create a new model and upload its first version
    createModel: async (
        name: string,
        modelType: string,
        version: number,
        description: string,
        file: File,
        metadataFile?: File
    ): Promise<CustomMLModel> => {
        const formData = new FormData();
        formData.append('name', name);
        formData.append('model_type', modelType);
        formData.append('version', version.toString());
        formData.append('description', description);
        formData.append('file', file);
        if (metadataFile) {
            formData.append('metadata_file', metadataFile);
        }

        const response = await api.post('/ml-models', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });
        return mapModel(response.data);
    },

    // Upload an entire folder directly
    uploadFolder: async (files: File[]): Promise<CustomMLModel> => {
        const formData = new FormData();
        files.forEach((file) => {
            formData.append('files', file);
        });

        const response = await api.post('/ml-models/upload-folder', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });
        return mapModel(response.data);
    },

    // Upload a new version for an existing model
    uploadVersion: async (
        modelId: string,
        version: number,
        description: string,
        file: File,
        metadataFile?: File
    ): Promise<CustomMLModel> => {
        const formData = new FormData();
        formData.append('version', version.toString());
        formData.append('description', description);
        formData.append('file', file);
        if (metadataFile) {
            formData.append('metadata_file', metadataFile);
        }

        const response = await api.post(`/ml-models/${modelId}/versions`, formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });
        return mapModel(response.data);
    },

    // Set active version for a model
    setActiveVersion: async (modelId: string, versionId: string): Promise<CustomMLModel> => {
        const response = await api.put(`/ml-models/${modelId}/active-version`, {
            active_version_id: versionId
        });
        return mapModel(response.data);
    },

    // Delete a model
    deleteModel: async (modelId: string): Promise<void> => {
        await api.delete(`/ml-models/${modelId}`);
    },

    // Get model config for retraining/fine-tuning
    getModelConfig: async (modelId: string): Promise<any> => {
        const response = await api.get(`/ml-models/${modelId}/config`);
        return response.data;
    },

    // Get model explainability data
    getModelExplainability: async (modelId: string): Promise<any> => {
        const response = await api.get(`/ml-models/${modelId}/explainability`);
        return response.data;
    },

    // Download the active version file of a model
    downloadModel: async (modelId: string, modelName: string): Promise<void> => {
        const response = await api.get(`/ml-models/${modelId}/download`, {
            responseType: 'blob',
        });

        // Try to extract filename from Content-Disposition header
        const disposition = response.headers['content-disposition'] as string | undefined;
        let filename = `${modelName}.bin`;
        if (disposition) {
            const match = disposition.match(/filename[^;=\n]*=(['"]?)([^'";\n]+)\1/);
            if (match?.[2]) filename = match[2];
        }

        // Trigger browser download
        const url = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    },

    // Download the dataset snapshot used to train the active version of a model
    downloadDataset: async (modelId: string, modelName: string): Promise<void> => {
        const response = await api.get(`/ml-models/${modelId}/dataset/download`, {
            responseType: 'blob',
        });

        // Try to extract filename from Content-Disposition header
        const disposition = response.headers['content-disposition'] as string | undefined;
        let filename = `${modelName}_dataset.csv`;
        if (disposition) {
            const match = disposition.match(/filename[^;=\n]*=(['"]?)([^'";\n]+)\1/);
            if (match?.[2]) filename = match[2];
        }

        // Trigger browser download
        const url = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    },

    // Get live prediction signal for a model
    predictSignal: async (modelId: string, symbol?: string, sequenceLength?: number): Promise<{
        signal: 'BUY' | 'SELL' | 'HOLD';
        confidence: number;
        price: number;
        symbol: string;
        algorithm: string;
        timestamp: string;
        features_used: number;
        dataset_type: string;
    }> => {
        const response = await api.post('/model-training/predict', {
            model_id: modelId,
            symbol: symbol || null,
            sequence_length: sequenceLength || null,
        });
        return response.data;
    },
};
