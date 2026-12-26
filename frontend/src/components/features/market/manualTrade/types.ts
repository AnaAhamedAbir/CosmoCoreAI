import type { OrderbookWall } from '@/utils/liquidityWallMagnet';

export interface AvailablePair {
  id: string;
  symbol: string;
  exchange: string;
  isMain?: boolean;
  price?: number;
}

export type ChartDragBracketType = 'tp' | 'sl' | 'buy' | 'sell' | 'peg_buy' | 'peg_sell';

export interface ManualTradeModalProps {
  symbol: string;
  currentPrice: number;
  activePairId?: string;
  availablePairs?: AvailablePair[];
  orderbookWalls?: OrderbookWall[];
  onSelectPair?: (pair: AvailablePair) => void;
  onApiKeyChange?: (apiKeyId: string) => void;
  clickedPrice?: number | null;
  openTrigger?: number;
  closeTrigger?: number;
  buttonSize?: 'sm' | 'md';
  onClose?: () => void;
  onOpenChange?: (isOpen: boolean) => void;
  onChartDragBracketStart?: (type: ChartDragBracketType) => void;
  onChartDragBracketMove?: (type: ChartDragBracketType, clientX: number, clientY: number) => number | null;
  onChartDragBracketEnd?: (type: ChartDragBracketType, clientX: number, clientY: number) => { inChart: boolean; price: number | null };
}
