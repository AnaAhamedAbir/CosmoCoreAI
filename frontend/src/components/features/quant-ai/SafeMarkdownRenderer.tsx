import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '@/utils/clipboard';

interface SafeMarkdownRendererProps {
    content: string;
    variant?: 'assistant' | 'user';
}

const CodeBlock: React.FC<{ code: string; language?: string }> = ({ code, language }) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        const ok = await copyToClipboard(code);
        if (ok) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        }
    };

    return (
        <div className="my-2.5 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700/70 bg-slate-900 text-slate-100">
            <div className="flex items-center justify-between px-3 py-1.5 bg-slate-800/90 border-b border-slate-700/60 text-[10px] font-mono uppercase tracking-wider text-slate-300">
                <span>{language || 'code'}</span>
                <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                    {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
            </div>
            <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-slate-100">
                <code>{code}</code>
            </pre>
        </div>
    );
};

/** Safe inline tokenizer — zero dangerouslySetInnerHTML, zero XSS risk. */
const renderInlineTokens = (text: string, variant: 'assistant' | 'user'): React.ReactNode[] => {
    const nodes: React.ReactNode[] = [];
    // Matches `code`, **bold**, *italic* (non-space boundary so math like 2 * 3 * x stays intact), or [label](url)
    const tokenRegex = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*|\[[^\]\n]+\]\([^)\s]+\))/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let key = 0;

    while ((match = tokenRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            nodes.push(text.slice(lastIndex, match.index));
        }
        const tok = match[0];
        if (tok.startsWith('`') && tok.endsWith('`')) {
            nodes.push(
                <code
                    key={key++}
                    className={
                        variant === 'user'
                            ? 'px-1.5 py-0.5 rounded bg-white/15 font-mono text-[11px] text-white'
                            : 'px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 font-mono text-[11px] text-cyan-700 dark:text-cyan-300'
                    }
                >
                    {tok.slice(1, -1)}
                </code>,
            );
        } else if (tok.startsWith('**') && tok.endsWith('**')) {
            nodes.push(
                <strong
                    key={key++}
                    className={
                        variant === 'user'
                            ? 'font-bold text-white'
                            : 'font-semibold text-slate-900 dark:text-white'
                    }
                >
                    {tok.slice(2, -2)}
                </strong>,
            );
        } else if (tok.startsWith('*') && tok.endsWith('*')) {
            nodes.push(
                <em key={key++} className="italic">
                    {tok.slice(1, -1)}
                </em>,
            );
        } else if (tok.startsWith('[')) {
            const linkMatch = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/.exec(tok);
            if (linkMatch) {
                const label = linkMatch[1];
                const rawHref = linkMatch[2];
                const isSafeHttp = /^https?:\/\//i.test(rawHref);
                if (isSafeHttp) {
                    nodes.push(
                        <a
                            key={key++}
                            href={rawHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline text-cyan-600 dark:text-cyan-400 hover:opacity-80"
                        >
                            {label}
                        </a>,
                    );
                } else {
                    nodes.push(label);
                }
            } else {
                nodes.push(tok);
            }
        }
        lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
        nodes.push(text.slice(lastIndex));
    }
    return nodes;
};

const isTableDividerLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.includes('|')) return false;
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
    return cells.length >= 2 && cells.every((c) => /^\s*:?-{2,}:?\s*$/.test(c));
};

const splitTableRow = (line: string): string[] =>
    line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());

const renderMarkdownBlock = (
    block: string,
    variant: 'assistant' | 'user',
    blockKey: number,
): React.ReactNode => {
    const lines = block.split(/\r?\n/);
    const elements: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed) {
            i++;
            continue;
        }

        // Headings
        const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
        if (headingMatch) {
            const level = headingMatch[1].length;
            const cls =
                level === 1
                    ? 'text-sm font-bold mt-3 mb-1.5 text-slate-900 dark:text-white'
                    : level === 2
                    ? 'text-[13px] font-bold mt-2.5 mb-1 text-slate-900 dark:text-white'
                    : 'text-xs font-bold uppercase tracking-wider mt-2 mb-1 text-cyan-700 dark:text-cyan-300';
            elements.push(
                <div key={`h-${blockKey}-${i}`} className={variant === 'user' ? 'font-bold text-white mt-1.5 mb-1' : cls}>
                    {renderInlineTokens(headingMatch[2], variant)}
                </div>,
            );
            i++;
            continue;
        }

        // GFM Table
        if (trimmed.includes('|') && i + 1 < lines.length && isTableDividerLine(lines[i + 1])) {
            const headers = splitTableRow(trimmed);
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length && lines[i].trim().includes('|')) {
                rows.push(splitTableRow(lines[i]));
                i++;
            }
            elements.push(
                <div
                    key={`tbl-${blockKey}-${i}`}
                    className="my-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/70"
                >
                    <table className="w-full text-left text-[11px] border-collapse">
                        <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
                            <tr>
                                {headers.map((h, idx) => (
                                    <th key={idx} className="px-2.5 py-1.5 font-semibold border-b border-slate-200 dark:border-slate-700/70 whitespace-nowrap">
                                        {renderInlineTokens(h, variant)}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                            {rows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                                    {headers.map((_, cIdx) => (
                                        <td key={cIdx} className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300 align-top">
                                            {renderInlineTokens(row[cIdx] || '', variant)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>,
            );
            continue;
        }

        // Blockquote
        if (trimmed.startsWith('>')) {
            const quoteLines: string[] = [];
            while (i < lines.length && lines[i].trim().startsWith('>')) {
                quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
                i++;
            }
            elements.push(
                <blockquote
                    key={`bq-${blockKey}-${i}`}
                    className="my-2 pl-3 border-l-2 border-cyan-500/60 text-slate-600 dark:text-slate-300 italic text-xs"
                >
                    {renderInlineTokens(quoteLines.join(' '), variant)}
                </blockquote>,
            );
            continue;
        }

        // Unordered list
        if (/^[-*•]\s+/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
                items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
                i++;
            }
            elements.push(
                <ul key={`ul-${blockKey}-${i}`} className="my-1.5 pl-4 list-disc space-y-1">
                    {items.map((item, idx) => (
                        <li key={idx} className="leading-relaxed">
                            {renderInlineTokens(item, variant)}
                        </li>
                    ))}
                </ul>,
            );
            continue;
        }

        // Ordered list
        if (/^\d+\.\s+/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
                items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
                i++;
            }
            elements.push(
                <ol key={`ol-${blockKey}-${i}`} className="my-1.5 pl-4 list-decimal space-y-1">
                    {items.map((item, idx) => (
                        <li key={idx} className="leading-relaxed">
                            {renderInlineTokens(item, variant)}
                        </li>
                    ))}
                </ol>,
            );
            continue;
        }

        // Paragraph (collect consecutive plain lines)
        const paraLines: string[] = [];
        while (
            i < lines.length &&
            lines[i].trim() !== '' &&
            !/^(#{1,3}\s+|>|[-*•]\s+|\d+\.\s+)/.test(lines[i].trim()) &&
            !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableDividerLine(lines[i + 1]))
        ) {
            paraLines.push(lines[i]);
            i++;
        }
        elements.push(
            <p key={`p-${blockKey}-${i}`} className="my-1.5 leading-relaxed whitespace-pre-wrap">
                {renderInlineTokens(paraLines.join('\n'), variant)}
            </p>,
        );
    }

    return elements;
};

export const SafeMarkdownRenderer: React.FC<SafeMarkdownRendererProps> = ({
    content,
    variant = 'assistant',
}) => {
    const safeText = typeof content === 'string' ? content : '';
    if (!safeText) return null;

    // Split by fenced code blocks ```lang ... ```
    const segments: Array<{ type: 'text' | 'code'; content: string; lang?: string }> = [];
    const fenceRegex = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
    let lastIdx = 0;
    let match: RegExpExecArray | null;

    while ((match = fenceRegex.exec(safeText)) !== null) {
        if (match.index > lastIdx) {
            segments.push({ type: 'text', content: safeText.slice(lastIdx, match.index) });
        }
        segments.push({ type: 'code', lang: match[1] || 'text', content: match[2].replace(/\n$/, '') });
        lastIdx = fenceRegex.lastIndex;
    }

    if (lastIdx < safeText.length) {
        segments.push({ type: 'text', content: safeText.slice(lastIdx) });
    }

    return (
        <div
            className={`text-[13px] break-words ${
                variant === 'user' ? 'text-white' : 'text-slate-700 dark:text-slate-200'
            }`}
        >
            {segments.map((seg, idx) =>
                seg.type === 'code' ? (
                    <CodeBlock key={`cb-${idx}`} code={seg.content} language={seg.lang} />
                ) : (
                    <React.Fragment key={`txt-${idx}`}>
                        {renderMarkdownBlock(seg.content, variant, idx)}
                    </React.Fragment>
                ),
            )}
        </div>
    );
};
