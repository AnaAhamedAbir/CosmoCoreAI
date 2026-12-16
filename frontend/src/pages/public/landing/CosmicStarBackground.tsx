import React, { useEffect, useRef, useState } from 'react';
import { isThermalGuardActive } from '@/utils/deviceProfile';

// ============================
// Cosmic Star Background (Warp Speed / Back Window View)
// ============================
export const CosmicStarBackground: React.FC = () => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const galaxyImgRef = useRef<HTMLImageElement>(null);
    const [galaxyReady, setGalaxyReady] = useState(false);
    const thermalGuard = isThermalGuardActive();

    // Ensure cached galaxy image reveals immediately and uncached image reveals only after full decode
    useEffect(() => {
        const img = galaxyImgRef.current;
        if (!img) return;
        let cancelled = false;

        const reveal = () => {
            if (!cancelled) setGalaxyReady(true);
        };

        if (img.complete && img.naturalWidth > 0) {
            if (typeof img.decode === 'function') {
                img.decode().then(reveal).catch(reveal);
            } else {
                reveal();
            }
        }
        return () => {
            cancelled = true;
        };
    }, []);

    const handleGalaxyLoad = () => {
        const img = galaxyImgRef.current;
        if (img && typeof img.decode === 'function') {
            img.decode().then(() => setGalaxyReady(true)).catch(() => setGalaxyReady(true));
        } else {
            setGalaxyReady(true);
        }
    };

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let animId: number = 0;
        let resumeTimerId: number = 0;
        let isDisposed = false;
        const maxZ = 3000;
        const prefersReducedMotion =
            typeof window !== 'undefined' &&
            Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

        // Batched TypedArray + 30-bucket RGBA rendering across both Desktop & Mobile
        // keeps GPU/CPU cool at 60/120fps while delivering dense cosmic depth.
        const effectiveStarWidth = thermalGuard
            ? Math.min(window.innerWidth, window.screen?.width || window.innerWidth)
            : window.innerWidth;
        // Keep phone & Redmi Pad 2 Pro SoCs cool (~65% less GPU/CPU projection work under thermal guard)
        const starCount = thermalGuard
            ? Math.min(1600, Math.max(900, Math.round(effectiveStarWidth * 1.4)))
            : Math.min(6500, Math.max(2600, Math.round(effectiveStarWidth * 3.8)));

        const paletteRgb = [
            '255,255,255',
            '226,232,240',
            '165,243,252',
            '103,232,249',
            '139,92,246',
            '217,70,239',
        ];

        const resize = () => {
            const parent = canvas.parentElement;
            const nextWidth = parent ? parent.clientWidth : window.innerWidth;
            const nextHeight = parent ? parent.clientHeight : window.innerHeight;
            // Only update canvas backing store when dimensions actually change (ignores mobile URL-bar height shifts)
            if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
                canvas.width = nextWidth;
                canvas.height = nextHeight;
            }
        };

        const ALPHA_LEVELS = [0.2, 0.4, 0.6, 0.8, 1.0];
        const ALPHA_STEPS = ALPHA_LEVELS.length;
        const COLORS = paletteRgb.length;
        const TOTAL_BUCKETS = COLORS * ALPHA_STEPS;
        const bucketFillStyles: string[] = [];
        for (let c = 0; c < COLORS; c++) {
            for (let a = 0; a < ALPHA_STEPS; a++) {
                bucketFillStyles.push(`rgba(${paletteRgb[c]},${ALPHA_LEVELS[a]})`);
            }
        }

        const starX = new Float32Array(starCount);
        const starY = new Float32Array(starCount);
        const starZ = new Float32Array(starCount);
        const starSizeMul = new Float32Array(starCount);
        const starColorIdx = new Uint8Array(starCount);

        const maxPerColor = Math.ceil(starCount / COLORS) + 1;
        const bucketStride = maxPerColor * 3;
        const bucketData = new Float32Array(TOTAL_BUCKETS * bucketStride);
        const bucketCounts = new Int32Array(TOTAL_BUCKETS);

        const init = () => {
            const baseRadius = maxZ / 1.2;
            for (let i = 0; i < starCount; i++) {
                const angle = Math.random() * Math.PI * 2;
                const distance = Math.pow(Math.random(), 0.8) * baseRadius + 5;
                starX[i] = Math.cos(angle) * distance;
                starY[i] = Math.sin(angle) * distance;
                starZ[i] = Math.random() * maxZ;
                starSizeMul[i] = Math.random() < 0.9 ? (Math.random() * 0.4 + 0.1) : (Math.random() * 1.2 + 0.6);
                starColorIdx[i] = i % COLORS;
            }
        };

        let lastFrameTime = 0;
        const minMobileFrameMs = 49; // Caps mobile/tablet starfield to ~20 FPS for ultra-cool battery & GPU thermals

        const drawFrame = (speed: number) => {
            const width = canvas.width;
            const height = canvas.height;
            if (!width || !height) return;

            const fov = width * 0.8;
            const cx = width * 0.5;
            const cy = height * 0.5;
            const baseRadius = maxZ / 1.2;

            bucketCounts.fill(0);

            for (let i = 0; i < starCount; i++) {
                let z = starZ[i] + speed;
                if (z > maxZ) {
                    const angle = Math.random() * Math.PI * 2;
                    const distance = Math.pow(Math.random(), 0.8) * baseRadius + 5;
                    starX[i] = Math.cos(angle) * distance;
                    starY[i] = Math.sin(angle) * distance;
                    z = 10;
                }
                starZ[i] = z;

                const sx = (starX[i] / z) * fov + cx;
                if (sx < 0 || sx > width) continue;
                const sy = (starY[i] / z) * fov + cy;
                if (sy < 0 || sy > height) continue;

                const depthFactor = 1 - (z / maxZ);
                const mul = starSizeMul[i];
                const opacity = Math.min(1, Math.max(0, depthFactor * (mul + 0.5)));
                const alphaIdx = Math.min(ALPHA_STEPS - 1, Math.floor(opacity * ALPHA_STEPS));
                const b = starColorIdx[i] * ALPHA_STEPS + alphaIdx;
                const count = bucketCounts[b];
                const writePos = b * bucketStride + count * 3;
                bucketData[writePos] = sx;
                bucketData[writePos + 1] = sy;
                bucketData[writePos + 2] = Math.max(0.35, depthFactor * 2 * mul);
                bucketCounts[b] = count + 1;
            }

            ctx.globalAlpha = 1.0;
            ctx.clearRect(0, 0, width, height);

            for (let b = 0; b < TOTAL_BUCKETS; b++) {
                const count = bucketCounts[b];
                if (count === 0) continue;
                ctx.fillStyle = bucketFillStyles[b];
                ctx.beginPath();
                const base = b * bucketStride;
                for (let k = 0; k < count; k++) {
                    const p = base + k * 3;
                    const sz = bucketData[p + 2];
                    ctx.rect(bucketData[p], bucketData[p + 1], sz, sz);
                }
                ctx.fill();
            }
        };

        const scheduleResumeCheck = () => {
            if (isDisposed || resumeTimerId) return;
            resumeTimerId = window.setTimeout(() => {
                resumeTimerId = 0;
                if (isDisposed || document.hidden) return;
                if (canvas.offsetParent !== null && !animId) {
                    lastFrameTime = 0;
                    animId = requestAnimationFrame(animate);
                } else if (canvas.offsetParent === null) {
                    scheduleResumeCheck();
                }
            }, 500);
        };

        const animate = (timestamp: number = 0) => {
            if (isDisposed) return;

            if (typeof document !== 'undefined' && document.hidden) {
                animId = 0;
                return;
            }

            if (canvas.offsetParent === null) {
                animId = 0;
                scheduleResumeCheck();
                return;
            }

            if (thermalGuard && lastFrameTime && (timestamp - lastFrameTime) < minMobileFrameMs) {
                animId = requestAnimationFrame(animate);
                return;
            }

            const dt = lastFrameTime ? Math.min(50, timestamp - lastFrameTime) : 16.67;
            lastFrameTime = timestamp;
            const speed = Math.max(1.5, (dt / 16.67) * 4);

            drawFrame(speed);

            if (!prefersReducedMotion) {
                animId = requestAnimationFrame(animate);
            }
        };

        const handleResize = () => {
            resize();
            if (prefersReducedMotion) {
                drawFrame(0);
            }
        };

        const handleVisibilityChange = () => {
            if (isDisposed || prefersReducedMotion) return;
            if (document.hidden) {
                if (animId) {
                    cancelAnimationFrame(animId);
                    animId = 0;
                }
            } else if (!animId) {
                lastFrameTime = 0;
                animId = requestAnimationFrame(animate);
            }
        };

        resize();
        init();
        if (prefersReducedMotion) {
            drawFrame(0);
        } else {
            animId = requestAnimationFrame(animate);
        }
        window.addEventListener('resize', handleResize);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            isDisposed = true;
            window.removeEventListener('resize', handleResize);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            if (animId) cancelAnimationFrame(animId);
            if (resumeTimerId) clearTimeout(resumeTimerId);
        };
    }, [thermalGuard]);

    return (
        <>
            {/* Full-viewport solid black backdrop independent of browser toolbar height */}
            <div className="fixed inset-0 z-0 pointer-events-none bg-black" />
            {/* Bottom-anchored constant-lvh stage so top URL/tab bar hide/show on Chrome mobile & tablet never shifts the galaxy */}
            <div
                className="fixed bottom-0 left-0 right-0 z-0 w-full h-[100lvh] min-h-screen pointer-events-none overflow-hidden"
                style={{ transform: 'translateZ(0)' }}
            >
                {/* Instant 0ms CSS Nebula Fallback (eliminates blank wait before image decode) */}
                <div
                    aria-hidden="true"
                    className="absolute top-1/2 left-1/2 w-[600px] h-[600px] md:w-[800px] md:h-[800px] pointer-events-none"
                    style={{
                        transform: 'translate3d(-50%, -50%, 0)',
                        background:
                            'radial-gradient(circle at center, rgba(41,98,255,0.16) 0%, rgba(56,189,248,0.13) 28%, rgba(139,92,246,0.10) 48%, rgba(2,6,16,0) 70%)',
                    }}
                />
                {/* Distant Galaxy Image Background — Decoded off-thread & revealed smoothly with zero scanline tearing */}
                <picture
                    className="absolute top-1/2 left-1/2 w-[600px] h-[600px] md:w-[800px] md:h-[800px] pointer-events-none"
                    style={{
                        transform: 'translate3d(-50%, -50%, 0)',
                        mixBlendMode: thermalGuard ? 'normal' : 'screen',
                        WebkitMaskImage: 'radial-gradient(circle at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 70%)',
                        maskImage: 'radial-gradient(circle at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 70%)',
                    }}
                >
                    <source srcSet="/distant_galaxy_bg.webp" type="image/webp" />
                    <img
                        ref={galaxyImgRef}
                        src="/distant_galaxy_bg.png"
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        fetchPriority="high"
                        onLoad={handleGalaxyLoad}
                        className={`w-full h-full object-cover select-none transition-opacity duration-700 ease-out ${
                            galaxyReady ? 'opacity-45' : 'opacity-0'
                        }`}
                    />
                </picture>
                {/* 3D Starfield Canvas */}
                <canvas
                    ref={canvasRef}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    style={thermalGuard ? undefined : { willChange: 'transform', transform: 'translateZ(0)' }}
                />
            </div>
        </>
    );
};

export default CosmicStarBackground;
