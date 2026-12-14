import React, { useEffect, useState } from 'react';
import type { CandlestickData } from 'lightweight-charts';
import { getNextCandleCloseMs } from '@/utils/candleTime';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { parseIntervalToMs } from './orderFlowHelpers';

export interface CandleCountdownProps {
    interval: string;
    lastCandleRef: React.MutableRefObject<CandlestickData | null>;
    compact?: boolean;
}

export const CandleCountdown = React.memo<CandleCountdownProps>(({ interval, lastCandleRef, compact = false }) => {
    const [countdownFormatted, setCountdownFormatted] = useState<string>('');

    useEffect(() => {
        const intervalMs = parseIntervalToMs(interval);

        const tick = () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            const now = Date.now();
            const nextCloseMs = getNextCandleCloseMs(
                lastCandleRef.current ? Number(lastCandleRef.current.time) : null,
                interval,
                now
            );
            const remaining = Math.max(0, nextCloseMs - now);

            const isSubMinute = intervalMs < 60000;
            const totalSec = isSubMinute ? Math.ceil(remaining / 1000) : Math.floor(remaining / 1000);
            const h = Math.floor(totalSec / 3600);
            const m = Math.floor((totalSec % 3600) / 60);
            const s = totalSec % 60;

            if (h > 0) {
                setCountdownFormatted(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
            } else {
                setCountdownFormatted(`${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
            }
        };

        tick();
        const timerId = setInterval(tick, intervalMs < 60000 ? 200 : 1000);
        const handleVisibility = () => {
            if (!document.hidden) tick();
        };
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            clearInterval(timerId);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [interval, lastCandleRef]);

    if (!countdownFormatted) return null;

    return (
        <div className={`bg-black/60 dark:bg-black/60 border border-white/10 text-[#d1d5db] font-mono font-bold rounded shadow-lg ${compact || isThermalGuardActive() ? '' : 'backdrop-blur-md'} ${compact ? 'text-[11px] px-2 py-0.5' : 'text-[20px] px-3 py-1.5'}`}>
            {countdownFormatted}
        </div>
    );
});
