/*
 * What the classic mock test writes to the learner's record: the test itself,
 * the day's counts and the per-question progress.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
// jsdom has no canvas; the timer is not under test here.
vi.mock("react-countdown-circle-timer", () => ({ CountdownCircleTimer: () => null }));
vi.mock("@/classic/components/modals/mock-result", () => ({ MockResult: () => null }));

import { Quiz } from "@/classic/components/quiz";
import { getTranslations, questionsData } from "@/data/data";
import type { User } from "@/types/user";
import { readUser } from "@/utils/user-store";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("saves the answered and skipped questions of a cancelled test", async () => {
    const user: User = {
        id: "test-user",
        state: { stateName: "Berlin", stateCode: "BE" },
        dailyProgress: [],
        questionProgress: [],
        testProgress: [],
        appLanguage: "de",
        appFirstTimeOpenDateTime: new Date(),
        lastReviewPromptDateTime: null,
        reviewNoCount: 0,
        userReviewed: false,
    };
    const questions = questionsData();
    const t = getTranslations("de");
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    await act(async () => root.render(<Quiz user={user} questions={questions} translation={t} />));

    const press = async (match: (text: string) => boolean) => {
        const button = Array.from(container.querySelectorAll<HTMLElement>('button, [role="button"]'))
            .find((element) => match(element.textContent?.trim() ?? ""));
        expect(button).toBeDefined();
        await act(async () => button!.click());
    };
    await press((text) => text.startsWith("A"));
    await press((text) => text === t.next);
    await press((text) => text === t.next);
    await press((text) => text === t.cancel);

    const saved = readUser()!;
    const test = saved.testProgress[0];
    expect(test.cancelled).toBe(true);
    expect(test.passed).toBe(false);
    expect(test.questions.map((q) => [q.answerSelected, q.skipped])).toEqual([["a", false], ["", true]]);
    const asked = questions.find((q) => q.num === test.questions[0].num)!;
    expect(test.questions[0].answeredCorrectly).toBe(asked.solution === "a");
    expect(saved.questionProgress.map((q) => q.num)).toEqual(test.questions.map((q) => q.num));
    expect(saved.dailyProgress[0].attempted).toBe(2);
    expect(saved.dailyProgress[0].correct + saved.dailyProgress[0].incorrect).toBe(1);

    act(() => root.unmount());
    container.remove();
});
