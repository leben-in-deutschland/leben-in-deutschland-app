// @vitest-environment jsdom
/*
 * The classic translation and explanation dialogs: text in another language is
 * marked as that language, Arabic runs from right to left, the last language
 * picked wins, and nothing is loaded from another website.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionContext } from "@/classic/components/modals/question-context";
import { Translation } from "@/classic/components/modals/translation";
import { AnswerOption } from "@/components/question/answer-option";
import { getTranslations } from "@/data/data";
import questions from "@/data/question.json";
import type { Question } from "@/types/question";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loader = vi.hoisted(() => ({ hold: new Map<string, Promise<void>>() }));

vi.mock("@/utils/question-loader", async () => {
    const read = (kind: string, lang: string) =>
        JSON.parse(readFileSync(path.join(__dirname, "..", "..", "public", "data", kind, `${lang}.json`), "utf8"));
    return {
        loadQuestionTranslation: async (num: string, lang: string) => {
            await loader.hold.get(lang);
            return read("translations", lang)[num] ?? null;
        },
        loadQuestionContext: async (num: string, lang: string) => {
            await loader.hold.get(lang);
            return read("context", lang)[num] ?? null;
        },
    };
});

const question = (questions as unknown as Question[]).find((entry) => entry.num === "3") as Question;
const t = getTranslations("de") as Record<string, string>;
const ARABIC = /[\u0600-\u06ff]{3}/;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    loader.hold.clear();
    // jsdom has no CSS.escape, which the opened language list calls.
    vi.stubGlobal("CSS", { escape: (value: string) => value });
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
    for (let i = 0; i < 300; i++) {
        if (check()) return;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
    throw new Error("condition not met");
}

const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement;

/** Picks a language through the native select the dialog keeps for forms and screen readers. */
async function pick(code: string) {
    const select = dialog().querySelector("select") as HTMLSelectElement;
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
        setter?.call(select, code);
        select.dispatchEvent(new Event("change", { bubbles: true }));
    });
}

/** The innermost elements that hold Arabic sentences, without the language picker. */
const arabicParts = () =>
    [...dialog().querySelectorAll<HTMLElement>("p")].filter((element) => ARABIC.test(element.textContent ?? ""));

const dialogs = [
    { name: "translation", element: <Translation isModelOpen handleClose={() => undefined} question={question} /> },
    { name: "explanation", element: <QuestionContext isModelOpen handleClose={() => undefined} question={question} translation={t} /> },
];

describe.each(dialogs)("the classic $name dialog", ({ element }) => {
    it("shows Arabic from right to left and marks it as Arabic", async () => {
        await act(async () => root.render(element));
        await waitFor(() => Boolean(dialog()?.querySelector("select")));
        await pick("ar");
        await waitFor(() => arabicParts().length > 0);
        for (const part of arabicParts()) {
            expect(part.closest("[lang]")?.getAttribute("lang")).toBe("ar");
            expect(part.closest("[dir]")?.getAttribute("dir")).toBe("rtl");
        }
    });

    it("goes back to left to right for English", async () => {
        await act(async () => root.render(element));
        await waitFor(() => Boolean(dialog()?.querySelector("select")));
        await pick("ar");
        await waitFor(() => arabicParts().length > 0);
        await pick("en");
        await waitFor(() => arabicParts().length === 0 && Boolean(dialog().querySelector('[lang="en"][dir="ltr"] p')));
    });

    it("keeps the last language picked when an earlier one arrives late", async () => {
        let release: () => void = () => undefined;
        loader.hold.set("ar", new Promise<void>((resolve) => (release = resolve)));
        await act(async () => root.render(element));
        await waitFor(() => Boolean(dialog()?.querySelector("select")));
        await pick("ar");
        await pick("fr");
        await waitFor(() => /Konrad Adenauer/.test(dialog().textContent ?? ""));
        await act(async () => {
            release();
            await new Promise((resolve) => setTimeout(resolve, 60));
        });
        expect(arabicParts()).toHaveLength(0);
    });

    it("asks no other website for a picture", async () => {
        await act(async () => root.render(element));
        await waitFor(() => Boolean(dialog()?.querySelector("select")));
        await act(async () => (dialog().querySelector('button[aria-haspopup="listbox"]') as HTMLElement).click());
        await waitFor(() => document.querySelectorAll('[role="option"]').length >= 7);
        const outside = [...document.querySelectorAll("img")].map((image) => image.src).filter((src) => /^https?:\/\/(?!localhost)/.test(src));
        expect(outside).toEqual([]);
    });
});

describe("AnswerOption", () => {
    it("marks the German answer as German, whatever language the app speaks", async () => {
        await act(async () =>
            root.render(
                <AnswerOption letter="a" srStatus="Your answer">
                    Konrad Adenauer
                </AnswerOption>,
            ),
        );
        expect(container.querySelector(".answer-text")?.getAttribute("lang")).toBe("de");
    });
});
