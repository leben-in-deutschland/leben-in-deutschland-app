/*
 * The classic practice screen stays mounted while the learner picks a state,
 * or changes it in the settings. It must then build its list from that state's
 * questions, not from the list it held before.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

import PrepareQuiz from "@/classic/components/prepare-quiz";
import { PrepareQuestionActions } from "@/classic/types/prepare-question";
import { getTranslations, questionsData } from "@/data/data";
import type { User } from "@/types/user";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// All 300 general questions answered, so the next one to prepare is a state question.
const user = (stateCode: string): User => ({
    id: "test-user",
    state: { stateName: stateCode, stateCode },
    dailyProgress: [],
    questionProgress: Array.from({ length: 300 }, (_, i) => ({
        num: String(i + 1),
        skipped: false,
        answerSelected: "a",
        flagged: false,
        answeredCorrectly: true,
    })),
    testProgress: [],
    appLanguage: "de",
    appFirstTimeOpenDateTime: new Date(),
    lastReviewPromptDateTime: null,
    reviewNoCount: 0,
    userReviewed: false,
});

it.each([
    ["picks the first state", ""],
    ["changes the state", "BW"],
])("asks the new state's questions when the learner %s", async (_, before) => {
    const questions = questionsData();
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    const screen = (stateCode: string) => (
        <PrepareQuiz
            originalQuestions={questions}
            user={user(stateCode)}
            prepareQuestion={{ selected: false, action: PrepareQuestionActions.Prepare }}
            translations={getTranslations("de")}
        />
    );

    await act(async () => root.render(screen(before)));
    await act(async () => root.render(screen("BY")));

    const first = questions.find((q) => q.num === "BY-1")!;
    expect(container.textContent).toContain(first.question);

    act(() => root.unmount());
    container.remove();
});

it("shows a question when the learner goes on to prepare from an empty list", async () => {
    const questions = questionsData();
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    const screen = (action: PrepareQuestionActions) => (
        <PrepareQuiz
            originalQuestions={questions}
            user={user("BY")}
            prepareQuestion={{ selected: false, action }}
            translations={getTranslations("de")}
        />
    );

    await act(async () => root.render(screen(PrepareQuestionActions.Flagged)));
    await act(async () => root.render(screen(PrepareQuestionActions.Prepare)));

    expect(container.textContent).toContain(questions.find((q) => q.num === "BY-1")!.question);

    act(() => root.unmount());
    container.remove();
});
