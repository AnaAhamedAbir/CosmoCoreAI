import {
    ISeriesApi,
    ISeriesPrimitive,
    IPrimitivePaneRenderer,
    IPrimitivePaneView,
    SeriesAttachedParameter,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';

export type OrderFlowPaintCallback = (target: CanvasRenderingTarget2D) => void;

class OrderFlowSyncPaneRenderer implements IPrimitivePaneRenderer {
    private _primitive: OrderFlowRenderSyncPrimitive;

    constructor(primitive: OrderFlowRenderSyncPrimitive) {
        this._primitive = primitive;
    }

    draw(target: CanvasRenderingTarget2D): void {
        this._primitive.invokePaint(target);
    }
}

class OrderFlowSyncPaneView implements IPrimitivePaneView {
    private _renderer: OrderFlowSyncPaneRenderer;
    private _zOrder: 'bottom' | 'normal' | 'top';

    constructor(primitive: OrderFlowRenderSyncPrimitive, zOrder: 'bottom' | 'normal' | 'top') {
        this._renderer = new OrderFlowSyncPaneRenderer(primitive);
        this._zOrder = zOrder;
    }

    zOrder(): 'bottom' | 'normal' | 'top' {
        return this._zOrder;
    }

    renderer(): IPrimitivePaneRenderer | null {
        return this._renderer;
    }
}

/**
 * Modular Lightweight Charts v5 Series Primitive that executes a paint callback
 * synchronously inside Lightweight Charts' own render loop — eliminating 1-frame
 * mouse-drag/pan/autoscale separation between candlesticks and OrderFlow layers.
 */
export class OrderFlowRenderSyncPrimitive implements ISeriesPrimitive<any> {
    public series: ISeriesApi<'Candlestick'> | null = null;
    private _paneViews: OrderFlowSyncPaneView[];
    private _onPaint: OrderFlowPaintCallback;
    private _requestUpdate: (() => void) | null = null;

    constructor(onPaint: OrderFlowPaintCallback, zOrder: 'bottom' | 'normal' | 'top' = 'bottom') {
        this._onPaint = onPaint;
        this._paneViews = [new OrderFlowSyncPaneView(this, zOrder)];
    }

    public setPaintCallback(onPaint: OrderFlowPaintCallback): void {
        this._onPaint = onPaint;
    }

    public invokePaint(target: CanvasRenderingTarget2D): void {
        try {
            this._onPaint(target);
        } catch (err) {
            console.error('[OrderFlowRenderSyncPrimitive] paint err:', err);
        }
    }

    public attached(param: SeriesAttachedParameter<any>): void {
        this.series = param.series as ISeriesApi<'Candlestick'>;
        this._requestUpdate = param.requestUpdate;
    }

    public detached(): void {
        this.series = null;
        this._requestUpdate = null;
    }

    public requestUpdate(): void {
        if (this._requestUpdate) {
            this._requestUpdate();
        }
    }

    public updateAllViews(): void {
        // Rendered synchronously from live refs inside draw()
    }

    public paneViews(): readonly IPrimitivePaneView[] {
        return this._paneViews;
    }
}
