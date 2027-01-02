import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Study, type Workbook } from "@/components/workbook/study";

// Synthetic data only. No imports from the paid catalogue or the delivery service.
function items(group: string, count: number) {
    return Array.from({ length: count }, (_, i) => ({
        prompt: `Prompt ${group}:${i + 1}`,
        options: ["Red", "Green", "Blue", "Orange"],
        correct: i % 4,
        de: `Erklärung ${group}:${i + 1}`,
        en: `Explanation ${group}:${i + 1}`,
    }));
}
const book: Workbook = {
    version: 1,
    days: Array.from({ length: 7 }, (_, index) => {
        const exercises = Array.from({ length: 6 }, (_, i) => `Prompt ${index + 1}.${i + 1}`);
        return {
            title: `Titel ${index + 1}`,
            lesson: ["Subtitle", exercises[0], "Signal\nTipp\nTip"],
            exercises,
            answers: exercises.map(item => `Solution ${item}\nDeutsch\nEnglish`),
        };
    }),
    tests: { A: items("A", 30), B: items("B", 30) },
    states: ["BE", "HH"].map(code => ({ code, name: code, A: items(`${code}A`, 3), B: items(`${code}B`, 3) })),
};

let root: Root | undefined;
const container = document.createElement("div");
const text = () => container.textContent ?? "";
const storage = () => localStorage.getItem("lid:workbook:progress:v1");
function mount() {
    act(() => {
        root?.unmount();
        root = createRoot(container);
        root.render(<Study book={book} />);
    });
}
function button(title: string) {
    const result = [...container.querySelectorAll("button")].find(el => el.textContent.includes(title));
    if (!result) throw Error(`Missing button: ${title}`);
    return result;
}
function click(title: string) {
    act(() => button(title).click());
}
function fill(selector: string, value: string) {
    const el = container.querySelector<HTMLElement>(selector)!;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!;
    act(() => {
        setter.call(el, value);
        el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    });
}
function choose(i: number) {
    act(() => container.querySelectorAll<HTMLInputElement>("input[type=radio]")[i].click());
}
function start() {
    click("Tests");
    expect(button("Test A starten").disabled).toBe(true);
    fill("select", "BE");
    click("Test A starten");
}
function submit() {
    click("Submit test");
    click("Confirm submission");
}

beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    localStorage.clear();
    document.body.append(container);
});
afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("Workbook study", () => {
    it("resumes a written answer, offers self-checks and finishes all seven days", () => {
        mount();
        expect(text()).toContain("Prompt 1.1");
        fill("textarea", "Learner text");
        mount();
        expect(container.querySelector("textarea")!.value).toBe("Learner text");
        const details = container.querySelector("details")!;
        expect(details.open).toBe(false);
        act(() => details.querySelector("summary")!.click());
        expect(details.open).toBe(true);
        expect(details.textContent).toContain("Solution Prompt 1.1");
        for (let day = 1; day <= 7; day++) {
            for (let exercise = 1; exercise <= 6; exercise++) {
                expect(text()).toContain(`Prompt ${day}.${exercise}`);
                if (exercise > 1) expect(container.querySelector("details")!.open).toBe(false);
                if (exercise === 3) mount();
                click(exercise === 6 ? "Finish day" : "Next");
            }
        }
        expect(text()).toContain("Days · 7/7");
        expect(text()).toContain("Orientation course");
        expect(storage()).not.toMatch(/Prompt|Titel|Solution|Signal|Subtitle/);
    });

    it("shows bilingual opening choices, saving only the selected letter", () => {
        const exercise = "Choose one\nWelche Farbe?\nWhich colour?\nA Blau\nBlue\nB Rot\nRed";
        const day = { ...book.days[0], exercises: [exercise], lesson: ["Subtitle", exercise, "Hint"] };
        act(() => {
            root = createRoot(container);
            root.render(<Study book={{ ...book, days: [day] }} />);
        });
        expect(container.querySelectorAll("input[type=radio]")).toHaveLength(2);
        expect(container.querySelector("fieldset [lang=en]")!.textContent).toBe("Which colour?");
        choose(1);
        expect(JSON.parse(storage()!).writing).toEqual({ "0:0": "B" });
        expect(storage()).not.toMatch(/Welche|Blue|Red|Hint/);
    });

    it("keeps both distinct tests, grades 30 + 3 for the chosen state and compares the thresholds", () => {
        mount();
        start();
        for (const [paper, state, target] of [["A", "BE", 15], ["B", "HH", 17]] as const) {
            if (paper === "B") {
                fill("select", state);
                click("Test B starten");
            }
            for (let i = 0; i < 33; i++) {
                const index = i < 30 ? i : i - 30;
                expect(text()).toContain(`Prompt ${i < 30 ? paper : state + paper}:${index + 1}`);
                expect(text()).not.toContain("Explanation");
                // Three correct state questions are needed for each boundary.
                choose((index + (i < target - 3 || i >= 30 ? 0 : 1)) % 4);
                if (i < 32) click("Next");
            }
            expect(text()).toContain("0 unanswered");
            submit();
            mount();
            expect(text()).toContain(`${target}/33`);
            expect(text()).toContain(`Erklärung ${state}${paper}:3`);
            expect(text()).toContain(`Explanation ${state}${paper}:3`);
        }
        expect(text()).toContain("Test A · BE");
        expect(text()).toContain("Test B · HH");
        expect(text()).toContain("B − A: +2");
        expect(text()).toContain("2 short");
        expect(text().match(/Erreicht/g)).toHaveLength(3);
        expect(storage()).not.toMatch(/Prompt|Explanation|Erklärung|Green/);
    });

    it("resumes an active test with the original deadline, including offline time", () => {
        // Only the exam clock: React and jsdom also queue unrelated timeouts when details mount.
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        mount();
        start();
        expect(vi.getTimerCount()).toBe(1);
        expect(text()).toContain("60:00");
        fill("select", "30");
        choose(0);
        vi.setSystemTime(Date.now() + 3598000);
        mount();
        expect(text()).toContain("00:02");
        expect(text()).toContain("Prompt BEA:1");
        expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
        act(() => { vi.advanceTimersByTime(2000); });
        expect(text()).toContain("Time up");
        expect(text()).toContain("1/33");
        expect(container.querySelector("[role=timer]")).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("rejects a late answer even before the next timer tick", () => {
        vi.useFakeTimers();
        mount();
        start();
        vi.setSystemTime(Date.now() + 3600000);
        choose(0);
        expect(text()).toContain("Time up");
        expect(text()).toContain("0/33");
    });

    it("saves, reopens and removes a linked journal entry without saving the question", () => {
        mount();
        start();
        submit();
        act(() => container.querySelector<HTMLElement>("details summary")!.click());
        click("Add a note");
        fill("textarea[rows='2']", "I read too quickly");
        fill("input:not([type])", "clue");
        fill("textarea[rows='3']", "My full correction.");
        fill("input[type=date]", "2021-02-03");
        mount();
        expect(container.querySelector<HTMLInputElement>("input[type=date]")!.value).toBe("2021-02-03");
        click("Done");
        expect(text()).toContain("Fällig");
        expect(text()).toContain("I read too quickly");
        expect(text()).toContain("My full correction.");
        expect(container.querySelector("mark")!.textContent).toBe("clue");
        click("Edit note");
        expect(text()).toContain("Prompt A:1");
        expect(storage()).not.toMatch(/Prompt|Explanation|Erklärung|Green/);
        click("Delete");
        click("Confirm deletion");
        mount();
        expect(text()).toContain("Notes · 0");
    });

    it("keeps the workbook usable without overwriting unreadable progress", () => {
        localStorage.setItem("lid:workbook:progress:v1", "broken");
        mount();
        click("Next");
        expect(text()).toContain("Prompt 1.2");
        expect(container.querySelector("[role=alert]")).not.toBeNull();
        expect(storage()).toBe("broken");
    });
});
