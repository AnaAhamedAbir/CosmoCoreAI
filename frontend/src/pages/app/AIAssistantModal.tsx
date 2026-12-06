import React from 'react';
import { AppView } from '@/types';
import { QuantAICopilotDrawer } from '@/components/features/quant-ai/QuantAICopilotDrawer';

interface AIAssistantModalProps {
    isOpen: boolean;
    onClose: () => void;
    currentView: AppView;
    onNavigate?: (view: AppView, section?: string) => void;
}

const AIAssistantModal: React.FC<AIAssistantModalProps> = ({
    isOpen,
    onClose,
    currentView,
    onNavigate,
}) => {
    return (
        <QuantAICopilotDrawer
            isOpen={isOpen}
            onClose={onClose}
            currentView={currentView}
            onNavigate={onNavigate}
        />
    );
};

export default AIAssistantModal;
