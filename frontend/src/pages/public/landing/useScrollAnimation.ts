import { useEffect, useRef } from 'react';

export const useScrollAnimation = (threshold = 0.02) => {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        const rect = el.getBoundingClientRect();
        if (
            typeof IntersectionObserver === 'undefined' ||
            (rect.top < window.innerHeight * 0.98 && rect.bottom > 0)
        ) {
            el.classList.add('is-visible');
            return;
        }

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                }
            },
            { threshold, rootMargin: '0px 0px -24px 0px' }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [threshold]);

    return ref;
};
