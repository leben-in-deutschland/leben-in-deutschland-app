import { useRef, useEffect } from "react";

export const card = "rounded-card border border-divider bg-content1 p-4 shadow-card sm:p-6";
export const accent = "text-pass dark:text-primary-700";
export const heading = "font-display text-xl font-bold leading-tight sm:text-2xl";
export const label = "block text-sm font-semibold";
export const field = "mt-1 block min-h-12 w-full min-w-0 rounded-xl border border-default-300 bg-content1 p-3 text-base font-normal text-foreground";
export const highlight = "rounded bg-yellow-200 px-1 text-stone-900";
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";
export const primary = `${action} bg-pass text-white hover:bg-pass-deep dark:bg-primary-700 dark:text-pass-deep dark:hover:bg-primary-800`;
export const secondary = `${action} ${accent} bg-primary-50 hover:bg-primary-100`;
export const link = `min-h-11 text-sm font-semibold hover:underline ${accent}`;

// Keep the next question in view after navigation, without stealing focus on page load or on input.
export function usePageFocus(page: string) {
    const ref = useRef<HTMLDivElement>(null);
    const previous = useRef(page);
    useEffect(() => {
        if (previous.current === page) return;
        previous.current = page;
        ref.current?.focus({ preventScroll: true });
        ref.current?.scrollIntoView?.({ block: "start" });
    }, [page]);
    return ref;
}
