/**
 * Lightweight Pub/Sub Bus for Pre-Trade Draft TP/SL/Entry & Multi-TP Preview Lines
 * ================================================================================
 * Syncs ManualTradeModal <-> OrderFlowChart TradePositionOverlay directly
 * without forcing top-level OrderFlowHeatmap re-renders.
 */

export interface DraftTpLadderItem {
  id: string;
  label: string; // e.g. 'TP1', 'TP2', 'TP3'
  price: number;
  pctShare: number; // e.g. 50, 30, 20
}

export interface DraftBracketState {
  active: boolean;
  symbol: string;
  side: 'Buy' | 'Sell';
  orderType: 'Limit' | 'Market' | 'SmartPeg';
  entryPrice: number;
  baseAmount: number;
  leverage: number;
  tpEnabled: boolean;
  tpPrice: number | null;
  slEnabled: boolean;
  slPrice: number | null;
  multiTpEnabled?: boolean;
  tpLadder?: DraftTpLadderItem[];
  makerFeeRate?: number;
  takerFeeRate?: number;
}

export interface DraftBracketChartPatch {
  symbol: string;
  entryPrice?: number;
  tpPrice?: number;
  slPrice?: number;
  tpLadderId?: string;
  tpLadderPrice?: number;
}

type StateListener = (state: DraftBracketState | null) => void;
type PatchListener = (patch: DraftBracketChartPatch) => void;

let currentDraft: DraftBracketState | null = null;
const stateListeners = new Set<StateListener>();
const patchListeners = new Set<PatchListener>();

export function normalizeDraftSymbol(sym: string | undefined | null): string {
  return String(sym || '').trim().toUpperCase();
}

export function publishDraftBracketState(next: DraftBracketState | null): void {
  currentDraft = next;
  stateListeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      // isolate listener errors
    }
  });
}

export function getDraftBracketState(): DraftBracketState | null {
  return currentDraft;
}

export function subscribeDraftBracketState(fn: StateListener): () => void {
  stateListeners.add(fn);
  return () => {
    stateListeners.delete(fn);
  };
}

export function emitDraftBracketPatchFromChart(patch: DraftBracketChartPatch): void {
  patchListeners.forEach((fn) => {
    try {
      fn(patch);
    } catch {
      // isolate listener errors
    }
  });
}

export function subscribeDraftBracketChartPatch(fn: PatchListener): () => void {
  patchListeners.add(fn);
  return () => {
    patchListeners.delete(fn);
  };
}
