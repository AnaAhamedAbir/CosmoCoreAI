/** @type {import('tailwindcss').Config} */
export default {
    darkMode: 'class',
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
        "./screens/**/*.{js,ts,jsx,tsx}",
        "./components/**/*.{js,ts,jsx,tsx}",
        "./contexts/**/*.{js,ts,jsx,tsx}",
        "./*.{js,ts,jsx,tsx}"
    ],
    theme: {
        extend: {
            screens: {
                // Custom laptop breakpoint — targets screens ≤1366px wide.
                // Usage: className="laptop:p-4 laptop:text-sm"
                // Note: 'laptop' is a max-width breakpoint (mobile-first reversed).
                'laptop': { 'max': '1600px' },
                'laptop-h': { 'raw': '(max-width: 1600px) and (max-height: 1000px)' },
            },
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
            },
            colors: {
                'brand-darkest': '#000000',       // pure black
                'brand-dark': '#0A0A0A',          // almost black
                'brand-primary': '#6366F1',       // indigo-500
                'brand-primary-hover': '#4F46E5', // indigo-600
                'brand-nav-active': '#111111',   // very dark gray
                'brand-success': '#10B981',       // emerald-500
                'brand-success-light': '#6EE7B7', // emerald-300
                'brand-danger': '#F43F5E',        // rose-500
                'brand-danger-light': '#FDA4AF',  // rose-300
                'brand-warning': '#FBBF24',       // amber-400
                'brand-light': '#F8FAFC',         // slate-50
                'brand-border-dark': '#1F1F1F',   // dark gray border
                'brand-border-light': '#E2E8F0',  // slate-200
                omni: {
                    bg: '#000000',      // Deep dark background
                    panel: '#0A0A0A',   // Panel background
                    accent: '#6366f1',  // Indigo-500 (Primary Accent)
                    success: '#10b981', // Emerald-500
                    warning: '#f59e0b', // Amber-500
                    danger: '#ef4444',  // Red-500
                    text: '#f8fafc',    // Slate-50
                    muted: '#94a3b8',   // Slate-400
                }
            },
            backgroundImage: {
                'striped-gradient': 'linear-gradient(45deg, rgba(255,255,255,.15) 25%, transparent 25%, transparent 50%, rgba(255,255,255,.15) 50%, rgba(255,255,255,.15) 75%, transparent 75%, transparent)',
            },
            animation: {
                'marquee-slow': 'marquee 600s linear infinite',
                'fade-in-down': 'fadeInDown 0.5s ease-out',
                'fade-in-up': 'fadeInUp 0.5s ease-out',
                'modal-fade-in': 'fadeIn 0.3s ease-out',
                'modal-content-slide-down': 'slideDown 0.3s ease-out',
                'striped-flow': 'stripe-move 1s linear infinite',
                'bar-glow': 'bar-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
                'warp-in': 'warpIn 1.5s cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
            },
            keyframes: {
                marquee: {
                    '0%': { transform: 'translateX(0)' },
                    '100%': { transform: 'translateX(-50%)' },
                },
                fadeInDown: {
                    '0%': { opacity: '0', transform: 'translateY(-10px)' },
                    '100%': { opacity: '1', transform: 'translateY(0)' },
                },
                fadeInUp: {
                    '0%': { opacity: '0', transform: 'translateY(10px)' },
                    '100%': { opacity: '1', transform: 'translateY(0)' },
                },
                fadeIn: {
                    '0%': { opacity: '0' },
                    '100%': { opacity: '1' },
                },
                slideDown: {
                    '0%': { opacity: '0', transform: 'translateY(-20px)' },
                    '100%': { opacity: '1', transform: 'translateY(0)' },
                },
                'stripe-move': {
                    '0%': { backgroundPosition: '0 0' },
                    '100%': { backgroundPosition: '30px 30px' },
                },
                'bar-pulse': {
                    '0%, 100%': { opacity: 1, boxShadow: '0 0 10px rgba(var(--brand-primary-rgb), 0.5)' },
                    '50%': { opacity: 0.9, boxShadow: '0 0 20px rgba(var(--brand-primary-rgb), 0.8)' },
                },
                warpIn: {
                    '0%': { opacity: '0', transform: 'scale(0.95)' },
                    '100%': { opacity: '1', transform: 'none' },
                }
            },
            gridTemplateColumns: {
                // আগে ছিল 40px, এখন বাড়িয়ে 60px করা হলো
                '13': 'minmax(60px, 0.5fr) repeat(12, minmax(0, 1fr))',
            }
        }
    },
    plugins: [],
}
