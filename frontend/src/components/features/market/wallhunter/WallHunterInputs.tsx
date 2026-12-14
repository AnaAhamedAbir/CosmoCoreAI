import React, { useEffect, useState } from 'react';

export const InputField = ({ label, value, onChange, step = 1 }: any) => (
    <div>
        <label className="text-[10px] font-mono font-bold text-gray-400 uppercase mb-1 block">{label}</label>
        <input
            type="number"
            step={step}
            className="w-full bg-[#0a101d] border border-white/10 focus:border-cyan-400/60 rounded-lg py-1.5 px-2.5 text-white text-[13px] font-mono font-bold outline-none transition-colors"
            value={Number.isNaN(value) ? '' : (value ?? '')}
            onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') {
                    onChange('');
                    return;
                }
                const parsed = parseFloat(raw);
                onChange(Number.isNaN(parsed) ? '' : parsed);
            }}
        />
    </div>
);

export const DualInput = ({
    label,
    valuePct,
    onChangePct,
    currentPrice,
    direction,
    mode,
    precision = 4
}: any) => {
    const [priceStr, setPriceStr] = useState('');
    const [inputType, setInputType] = useState<'price' | 'gap'>('price');
    const [lastInputType, setLastInputType] = useState(inputType);

    useEffect(() => {
        let newPrice = currentPrice;
        const newDistance = (valuePct / 100) * currentPrice;

        if (mode === 'stop_loss') {
            newPrice = direction === 'long'
                ? currentPrice * (1 - valuePct / 100)
                : currentPrice * (1 + valuePct / 100);
        } else {
            newPrice = direction === 'long'
                ? currentPrice * (1 + valuePct / 100)
                : currentPrice * (1 - valuePct / 100);
        }

        const forceUpdate = inputType !== lastInputType;
        if (forceUpdate) setLastInputType(inputType);

        if (inputType === 'price') {
            if (forceUpdate || !priceStr || Math.abs(parseFloat(priceStr) - newPrice) > (currentPrice * 0.001)) {
                setPriceStr(newPrice.toFixed(precision));
            }
        } else {
            if (forceUpdate || !priceStr || Math.abs(parseFloat(priceStr) - newDistance) > (currentPrice * 0.001)) {
                setPriceStr(newDistance.toFixed(precision));
            }
        }
    }, [valuePct, currentPrice, direction, mode, precision, priceStr, inputType, lastInputType]);

    const handlePriceChange = (e: any) => {
        const pStr = e.target.value;
        setPriceStr(pStr);
        const p = parseFloat(pStr);
        if (isNaN(p) || p <= 0 || currentPrice <= 0) return;

        let newPct = 0;
        if (inputType === 'price') {
            if (mode === 'stop_loss') {
                if (direction === 'long') newPct = (1 - (p / currentPrice)) * 100;
                else newPct = ((p / currentPrice) - 1) * 100;
            } else {
                if (direction === 'long') newPct = ((p / currentPrice) - 1) * 100;
                else newPct = (1 - (p / currentPrice)) * 100;
            }
        } else {
            newPct = (p / currentPrice) * 100;
        }

        if (newPct < 0.01) newPct = 0.01;
        if (newPct > 100 && mode === 'stop_loss') newPct = 100;

        onChangePct(parseFloat(newPct.toFixed(2)));
    };

    const toggleInputType = (e: React.MouseEvent) => {
        e.preventDefault();
        setInputType(prev => prev === 'price' ? 'gap' : 'price');
    };

    return (
        <div className="flex flex-col bg-[#04070e]/90 border border-white/10 rounded-xl p-2 focus-within:border-cyan-400/60 transition-colors">
            <div className="flex justify-between items-center mb-1">
                <label className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-tight flex items-center gap-1">
                    {label}
                    <span className="bg-[#0a101d] px-1 py-0.2 rounded text-[8.5px] text-gray-400 font-mono border border-white/10">
                        {direction === 'long' ? 'LONG' : 'SHORT'}
                    </span>
                </label>
            </div>
            <div className="flex gap-1 items-center">
                <div className="relative flex-1 min-w-0 group">
                    <span
                        className="absolute z-10 left-1 top-1/2 -translate-y-1/2 text-cyan-300 font-mono font-bold text-[9px] cursor-pointer hover:text-white bg-[#0a101d] hover:bg-white/10 px-1 py-0.5 rounded transition-all select-none border border-white/10 shadow-sm"
                        onClick={toggleInputType}
                        title={`Toggle input: currently entering ${inputType === 'price' ? 'Asset Price' : 'Spread Gap'}`}
                    >
                        {inputType === 'price' ? '$' : 'GAP'}
                    </span>
                    <input
                        type="number"
                        step={1 / Math.pow(10, precision)}
                        className={`w-full bg-[#0a101d] border border-white/10 rounded-md py-1 ${inputType === 'price' ? 'pl-6' : 'pl-8'} pr-1 text-white outline-none font-mono font-bold text-[12px] focus:border-cyan-400/60 transition-all`}
                        value={priceStr}
                        onChange={handlePriceChange}
                        placeholder={inputType === 'price' ? 'Price' : 'Gap'}
                    />
                </div>
                <div className="text-gray-600 font-black text-[13px] shrink-0">≈</div>
                <div className="relative w-[60px] shrink-0 group">
                    <input
                        type="number"
                        step="0.1"
                        className="w-full bg-brand-primary/10 border border-brand-primary/30 rounded-md py-1 pr-4 pl-1 text-brand-primary outline-none font-mono text-[12px] text-right focus:bg-brand-primary/20 focus:border-brand-primary transition-all"
                        value={valuePct}
                        onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            onChangePct(isNaN(val) ? 0 : val);

                            const valNum = isNaN(val) ? 0 : val;
                            if (inputType === 'price') {
                                let newPrice = currentPrice;
                                if (mode === 'stop_loss') {
                                    newPrice = direction === 'long' ? currentPrice * (1 - valNum / 100) : currentPrice * (1 + valNum / 100);
                                } else {
                                    newPrice = direction === 'long' ? currentPrice * (1 + valNum / 100) : currentPrice * (1 - valNum / 100);
                                }
                                setPriceStr(newPrice.toFixed(precision));
                            } else {
                                const newDistance = (valNum / 100) * currentPrice;
                                setPriceStr(newDistance.toFixed(precision));
                            }
                        }}
                    />
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-brand-primary font-mono text-[11px] group-focus-within:text-white transition-colors">%</span>
                </div>
            </div>
        </div>
    );
};
