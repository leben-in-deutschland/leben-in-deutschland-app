// @vitest-environment jsdom
/*
 * Official wording such as "Ministerpräsidentinnen/Ministerpräsidenten." is one
 * word for a browser and ran off the screen of a phone. It may wrap after the
 * slash, without a change to the text people copy or hear.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import common from "@/data/translations/areas/common.de.json";
import { AnswerOption } from "@/components/question/answer-option";
import { BreakableText } from "@/components/question/breakable-text";
import { QuestionHeading } from "@/components/question/question-heading";
import { questionsData } from "@/data/data";

const t = common as Record<string, string>;
const find = (num: string) => questionsData().find((entry) => entry.num === num)!;

function textOf(html: string): string {
    const box = document.createElement("div");
    box.innerHTML = html;
    return box.textContent ?? "";
}

describe("BreakableText", () => {
    it("offers a line break after each slash and only there", () => {
        expect(renderToStaticMarkup(<BreakableText text="Senator/Senatorin" />)).toBe("Senator/<wbr/>Senatorin");
        expect(renderToStaticMarkup(<BreakableText text="a/b/c" />)).toBe("a/<wbr/>b/<wbr/>c");
        expect(renderToStaticMarkup(<BreakableText text="Abgeordnete." />)).toBe("Abgeordnete.");
        expect(renderToStaticMarkup(<BreakableText text="" />)).toBe("");
    });

    it("keeps the exact wording of every question and answer", () => {
        for (const q of questionsData()) {
            for (const text of [q.question, q.a, q.b, q.c, q.d]) {
                expect(textOf(renderToStaticMarkup(<BreakableText text={text} />))).toBe(text);
            }
        }
    });
});

describe("long word pairs on a question card", () => {
    it("can wrap in the answers of question 210", () => {
        const html = renderToStaticMarkup(
            <AnswerOption letter="d" state="idle">
                {find("210").d}
            </AnswerOption>,
        );
        expect(html).toContain("Ministerpräsidentinnen/<wbr/>Ministerpräsidenten.");
    });

    it("can wrap in the heading of question 139", () => {
        const html = renderToStaticMarkup(<QuestionHeading question={find("139")} t={t} />);
        expect(html).toContain("Regierungschefinnen/<wbr/>Regierungschefs");
    });

    it("breaks a single word that is still too wide, as with larger text on a small phone", () => {
        const box = document.createElement("div");
        box.innerHTML =
            renderToStaticMarkup(<QuestionHeading question={find("BE-4")} t={t} />) +
            renderToStaticMarkup(
                <AnswerOption letter="d" state="idle">
                    {find("53").d}
                </AnswerOption>,
            );
        expect(box.querySelector(".question-text")!.classList.contains("break-words")).toBe(true);
        expect(box.querySelector(".answer-text")!.classList.contains("break-words")).toBe(true);
    });
});
