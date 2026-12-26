/*
 * The study-material and tip section on the start page is a local Stripe
 * test-mode preview (`npm run dev:material`). Visitors of the published site
 * must never see it, whatever the build environment says.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingPage } from "@/components/landing/landing-page";
import { evaluationData, statesData } from "@/data/data";
import { summarizeEvaluation } from "@/components/landing/evaluation-summary";

vi.mock("@/components/landing/material-section", () => ({
    MaterialSection: () => <div data-testid="material-preview" />,
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function previewShown(nodeEnv: string, flag: string): Promise<boolean> {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("NEXT_PUBLIC_MATERIAL_PREVIEW", flag);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
        root!.render(<LandingPage evaluation={summarizeEvaluation(evaluationData())} states={statesData()} />);
    });
    // The page itself rendered, so a missing section is not a missing page.
    expect(container.querySelector("h1")).toBeTruthy();
    return container.querySelector('[data-testid="material-preview"]') !== null;
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
    if (root) {
        await act(async () => root!.unmount());
    }
    container?.remove();
    root = null;
    container = null;
    vi.unstubAllEnvs();
});

describe("Stripe test-mode preview on the start page", () => {
    it("stays off the published site, even with the preview flag set", async () => {
        expect(await previewShown("production", "sandbox")).toBe(false);
    });

    it("stays off in ordinary development", async () => {
        expect(await previewShown("development", "")).toBe(false);
    });

    it("shows in the local sandbox preview", async () => {
        expect(await previewShown("development", "sandbox")).toBe(true);
    });
});
