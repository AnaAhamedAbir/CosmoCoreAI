import React, { useRef, useState } from 'react';

export interface DepthChartProps {
    bidPoints: { price: number; vol: number }[];
    askPoints: { price: number; vol: number }[];
    formatPrice: (p: number) => string;
    formatSize: (s: number) => string;
}

export const DepthChart: React.FC<DepthChartProps> = ({ bidPoints, askPoints, formatPrice, formatSize }) => {
    const svgRef = useRef<SVGSVGElement>(null);
    const [hover, setHover] = useState<{ x: number; price: number; vol: number; side: 'bid' | 'ask' } | null>(null);
    const allPoints = [...bidPoints, ...askPoints];
    if (allPoints.length === 0) return <div className="text-gray-500 text-center pt-8 text-xs">No data</div>;
    const minPrice = Math.min(...allPoints.map(p => p.price));
    const maxPrice = Math.max(...allPoints.map(p => p.price));
    const maxVol = Math.max(...allPoints.map(p => p.vol), 1);
    const W = 100;
    const H = 100;
    const PAD = 2;
    const px = (price: number) => PAD + ((price - minPrice) / (maxPrice - minPrice || 1)) * (W - PAD * 2);
    const py = (vol: number) => (H - PAD) - (vol / maxVol) * (H - PAD * 2);
    const buildPath = (points: { price: number; vol: number }[]) => {
        if (points.length === 0) return '';
        let d = `M ${px(points[0].price)} ${H - PAD}`;
        points.forEach(p => { d += ` L ${px(p.price)} ${py(p.vol)}`; });
        d += ` L ${px(points[points.length - 1].price)} ${H - PAD} Z`;
        return d;
    };
    const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
        if (!svgRef.current) return;
        const rect = svgRef.current.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        const price = minPrice + relX * (maxPrice - minPrice);
        let closest: { price: number; vol: number; side: 'bid' | 'ask' } | null = null;
        let minDist = Infinity;
        bidPoints.forEach(p => { const d = Math.abs(p.price - price); if (d < minDist) { minDist = d; closest = { ...p, side: 'bid' }; } });
        askPoints.forEach(p => { const d = Math.abs(p.price - price); if (d < minDist) { minDist = d; closest = { ...p, side: 'ask' }; } });
        setHover(closest ? { x: relX * 100, ...closest } : null);
    };
    return (
        <div className="relative w-full h-full">
            <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                className="w-full h-full"
                preserveAspectRatio="none"
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setHover(null)}
            >
                <defs>
                    <linearGradient id="bidGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#22c55e" stopOpacity="0.4" />
                        <stop offset="100%" stopColor="#22c55e" stopOpacity="0.05" />
                    </linearGradient>
                    <linearGradient id="askGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ef4444" stopOpacity="0.4" />
                        <stop offset="100%" stopColor="#ef4444" stopOpacity="0.05" />
                    </linearGradient>
                </defs>
                <path d={buildPath(bidPoints)} fill="url(#bidGrad)" stroke="#22c55e" strokeWidth="0.5" />
                <path d={buildPath(askPoints)} fill="url(#askGrad)" stroke="#ef4444" strokeWidth="0.5" />
                {hover && <line x1={hover.x} y1="0" x2={hover.x} y2={H} stroke="rgba(255,255,255,0.2)" strokeWidth="0.5" strokeDasharray="2,2" />}
            </svg>
            {hover && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-black/80 border border-white/10 rounded px-2 py-1 text-[9px] font-mono pointer-events-none z-10 whitespace-nowrap">
                    <span className={hover.side === 'bid' ? 'text-green-400' : 'text-red-400'}>{hover.side.toUpperCase()}</span>
                    <span className="text-gray-300 ml-1">@ {formatPrice(hover.price)}</span>
                    <span className="text-white ml-1">Vol: {formatSize(hover.vol)}</span>
                </div>
            )}
        </div>
    );
};
