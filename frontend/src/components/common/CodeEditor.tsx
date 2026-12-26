import React, { useRef, useEffect } from 'react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

const pythonKeywordSet = new Set([
    'def', 'return', 'import', 'from', 'class', 'if', 'else', 'elif', 'for', 'while', 'in', 'and', 'or', 'not', 'is', 'None', 'True', 'False', 'with', 'as', 'try', 'except', 'finally', 'raise', 'assert', 'del', 'global', 'nonlocal', 'lambda', 'pass', 'yield'
]);

const escapeHtml = (str: string) =>
    str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Single-pass tokenizer so generated <span class="..."> markup is never re-tokenized
const TOKEN_REGEX =
    /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(#[^\n]*|\/\/[^\n]*)|\b(\d+(?:\.\d+)?)\b|\b([a-zA-Z_]\w*)\b/g;

const highlightSyntax = (code: string) => {
    const src = code ?? '';
    let result = '';
    let lastIndex = 0;

    for (const match of src.matchAll(TOKEN_REGEX)) {
        const idx = match.index ?? 0;
        if (idx > lastIndex) {
            result += escapeHtml(src.slice(lastIndex, idx));
        }

        const [full, strTok, commentTok, numTok, identTok] = match;
        if (strTok !== undefined) {
            result += `<span class="token-string">${escapeHtml(strTok)}</span>`;
        } else if (commentTok !== undefined) {
            result += `<span class="token-comment">${escapeHtml(commentTok)}</span>`;
        } else if (numTok !== undefined) {
            result += `<span class="token-number">${escapeHtml(numTok)}</span>`;
        } else if (identTok !== undefined) {
            if (pythonKeywordSet.has(identTok)) {
                result += `<span class="token-keyword">${escapeHtml(identTok)}</span>`;
            } else {
                const nextChar = src.slice(idx + full.length).match(/^\s*\(/);
                if (nextChar) {
                    result += `<span class="token-function">${escapeHtml(identTok)}</span>`;
                } else {
                    result += escapeHtml(identTok);
                }
            }
        } else {
            result += escapeHtml(full);
        }

        lastIndex = idx + full.length;
    }

    if (lastIndex < src.length) {
        result += escapeHtml(src.slice(lastIndex));
    }
    return result;
};


interface CodeEditorProps {
    value: string;
    onChange: (value: string) => void;
    language?: string;
}

const CodeEditor: React.FC<CodeEditorProps> = ({ value, onChange }) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    // Fix: Specified the correct ref type 'HTMLPreElement' for the <pre> tag.
    const preRef = useRef<HTMLPreElement>(null);

    const syncScroll = () => {
        if (textareaRef.current && preRef.current) {
            preRef.current.scrollTop = textareaRef.current.scrollTop;
            preRef.current.scrollLeft = textareaRef.current.scrollLeft;
        }
    };

    useEffect(() => {
        syncScroll();
    }, [value]);

    // Add a newline to prevent last line from being cut off and for better scrolling
    const highlightedCode = highlightSyntax(value) + '\n';

    return (
        <div className="relative h-full w-full">
            <textarea
                ref={textareaRef}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onScroll={syncScroll}
                wrap={isPhoneMobileUI ? 'off' : undefined}
                className={`absolute inset-0 z-10 w-full h-full bg-transparent text-transparent caret-slate-900 dark:caret-white font-mono border-0 rounded-md resize-none outline-none leading-relaxed tracking-wide ${
                    isPhoneMobileUI ? 'text-xs p-3 whitespace-pre overflow-auto' : 'text-sm p-4'
                }`}
                spellCheck="false"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
            />
            <pre
                ref={preRef}
                aria-hidden="true"
                className={`absolute inset-0 w-full h-full bg-slate-50 dark:bg-gray-900 text-slate-900 dark:text-gray-200 font-mono rounded-md border border-slate-200 dark:border-[#1A1A1A] resize-none overflow-auto pointer-events-none leading-relaxed tracking-wide ${
                    isPhoneMobileUI ? 'text-xs p-3 whitespace-pre' : 'text-sm p-4'
                }`}
            >
                <code dangerouslySetInnerHTML={{ __html: highlightedCode }} />
            </pre>
        </div>
    );
};

export default CodeEditor;
