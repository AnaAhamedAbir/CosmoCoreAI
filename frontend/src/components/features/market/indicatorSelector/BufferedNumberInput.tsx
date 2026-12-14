import React, { useEffect, useState } from 'react';

export interface BufferedNumberInputProps {
    value: number;
    min: number;
    max: number;
    integer?: boolean;
    step?: number;
    onChange: (val: number) => void;
    className?: string;
    placeholder?: string;
    title?: string;
}

/**
 * Buffered numeric input that preserves partial typing (empty, trailing dot, or
 * first digit below `min` like typing `2` before `0` for `20`), supports ArrowUp/Down
 * stepping, and clamps on blur.
 */
export const BufferedNumberInput: React.FC<BufferedNumberInputProps> = ({
    value,
    min,
    max,
    integer = false,
    step = 1,
    onChange,
    className = '',
    placeholder,
    title,
}) => {
    const [local, setLocal] = useState<string>(() => String(value));

    useEffect(() => {
        setLocal(prev => {
            const parsed = integer ? parseInt(prev, 10) : parseFloat(prev);
            return Number.isFinite(parsed) && parsed === value ? prev : String(value);
        });
    }, [value, integer]);

    const applyDelta = (direction: 1 | -1, multiplier: number) => {
        const parsed = integer ? parseInt(local, 10) : parseFloat(local);
        const base = Number.isFinite(parsed) ? parsed : value;
        const delta = step * multiplier * direction;
        const rawNext = base + delta;
        const clamped = Math.min(
            max,
            Math.max(min, integer ? Math.round(rawNext) : Number(rawNext.toFixed(4)))
        );
        setLocal(String(clamped));
        if (clamped !== value) {
            onChange(clamped);
        }
    };

    return (
        <input
            type="text"
            inputMode={integer ? 'numeric' : 'decimal'}
            value={local}
            placeholder={placeholder}
            title={title}
            className={className}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
                const raw = e.target.value;
                const pattern = integer ? /^\d*$/ : /^\d*\.?\d*$/;
                if (!pattern.test(raw)) return;
                setLocal(raw);
                if (raw === '' || raw === '.') return;
                const parsed = integer ? parseInt(raw, 10) : parseFloat(raw);
                if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
                    onChange(parsed);
                }
            }}
            onBlur={() => {
                const parsed = integer ? parseInt(local, 10) : parseFloat(local);
                const clamped = Number.isFinite(parsed)
                    ? Math.min(max, Math.max(min, integer ? Math.floor(parsed) : parsed))
                    : value;
                setLocal(String(clamped));
                if (clamped !== value) {
                    onChange(clamped);
                }
            }}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    applyDelta(1, e.shiftKey ? 5 : 1);
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    applyDelta(-1, e.shiftKey ? 5 : 1);
                } else if (e.key === 'Enter') {
                    (e.currentTarget as HTMLInputElement).blur();
                }
            }}
        />
    );
};

