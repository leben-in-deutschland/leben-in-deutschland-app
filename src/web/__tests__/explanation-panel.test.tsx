// @vitest-environment jsdom
/* The explanation panel switches between the app language and the learner's translation language. */
import { readFileSync } from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplanationPanel } from "@/components/practice/explanation-panel";
import { getTranslations } from "@/data/data";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PUBLIC = path.join(__dirname, "..", "public");
const contextOf = (lang: string) =>
    JSON.parse(readFileSync(path.join(PUBLIC, "data", "context", `${lang}.json`), "utf8")) as Record<string, string>;

/** A plain-text piece of a markdown explanation: the first four words of its first line, without markup. */
const snippet = (markdown: string) =>
    markdown
        .replace(/[*_#`>[\]()]/g, "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)[0]
        .split(/\s+/)
        .slice(0, 4)
        .join(" ");

let container: HTMLDivElement;
let root: Root;
const requested: string[] = [];

beforeEach(() => {
    requested.length = 0;
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            requested.push(url);
            const file = path.join(PUBLIC, url.replace(/^\//, ""));
            return new Response(readFileSync(file, "utf8"), { status: 200, headers: { "content-type": "application/json" } });
        }),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

async function waitFor(check: () => boolean) {
    for (let i = 0; i < 100; i++) {
        if (check()) return;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
    throw new Error("condition not met");
}

const t = getTranslations("de") as Record<string, string>;

describe("ExplanationPanel", () => {
    it("opens in the app language and switches to the translation language", async () => {
        const de = snippet(contextOf("de")["1"]);
        const ar = snippet(contextOf("ar")["1"]);
        expect(de.length).toBeGreaterThan(5);
        expect(ar.length).toBeGreaterThan(5);

        await act(async () => {
            root.render(<ExplanationPanel num="1" language="de" translationLanguage="ar" defaultOpen t={t} />);
        });
        await waitFor(() => container.textContent?.includes(de) ?? false);
        expect(container.textContent).not.toContain(ar);

        const group = container.querySelector(`[role="group"][aria-label="${t.practice_explanation_language}"]`);
        expect(group).not.toBeNull();
        const toggle = Array.from(group!.querySelectorAll("button")).find((b) => b.textContent === "العربية");
        expect(toggle?.getAttribute("aria-pressed")).toBe("false");

        await act(async () => toggle!.click());
        await waitFor(() => container.textContent?.includes(ar) ?? false);
        expect(container.textContent).not.toContain(de);
        expect(toggle!.getAttribute("aria-pressed")).toBe("true");
        const body = container.querySelector(".rich-text");
        expect(body?.getAttribute("lang")).toBe("ar");
        expect(body?.getAttribute("dir")).toBe("rtl");
        expect(requested.some((url) => url.endsWith("/data/context/ar.json"))).toBe(true);

        // And back to German.
        const back = Array.from(group!.querySelectorAll("button")).find((b) => b.textContent === "Deutsch");
        await act(async () => back!.click());
        await waitFor(() => container.textContent?.includes(de) ?? false);
    });

    it("offers no toggle when the translation language is the app language or missing", async () => {
        await act(async () => {
            root.render(<ExplanationPanel num="1" language="en" translationLanguage="en" defaultOpen t={t} />);
        });
        await waitFor(() => container.querySelector(".rich-text") !== null);
        expect(container.querySelector('[role="group"]')).toBeNull();

        await act(async () => {
            root.render(<ExplanationPanel key="other" num="1" language="de" defaultOpen t={t} />);
        });
        await waitFor(() => container.querySelector(".rich-text") !== null);
        expect(container.querySelector('[role="group"]')).toBeNull();
    });
});
