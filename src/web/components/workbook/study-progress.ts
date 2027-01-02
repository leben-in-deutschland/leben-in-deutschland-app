import type { Workbook } from "./study";

export type Paper = "A" | "B";
export type Origin = { day: number; index: number } | { paper: Paper; state: string; index: number };
export interface Entry {
    origin?: Origin;
    mistake: string;
    signal: string;
    correction: string;
    review: string;
}

export interface Attempt {
    paper: Paper;
    state: string;
    deadline: number;
    index: number;
    choices: (number | null)[];
    timedOut?: boolean;
}

export interface Progress {
    section: "days" | "tests" | "journal";
    day: number;
    exercise: number;
    completed: number[];
    writing: Record<string, string>;
    state: string;
    active?: Attempt;
    results: Partial<Record<Paper, Attempt>>;
    entries: Entry[];
    editing?: number;
}

export interface StudyProps {
    book: Workbook;
    progress: Progress;
    update: (changes: Partial<Progress>) => void;
    note: (origin?: Origin) => void;
}

// Keep learner input and positions separate from both the entitlement and the paid text.
const KEY = "lid:workbook:progress:v1";
const initial: Progress = {
    section: "days", day: 0, exercise: 0, completed: [], writing: {},
    state: "", results: {}, entries: [],
};

export function questions(book: Workbook, paper: Paper, state: string) {
    const region = book.states.find(item => item.code === state);
    return region ? [...book.tests[paper], ...region[paper]] : [];
}

function validAttempt(book: Workbook, test: Attempt, paper: Paper) {
    if ((paper !== "A" && paper !== "B") || test.paper !== paper || !Number.isFinite(test.deadline)) return false;
    const items = questions(book, paper, test.state);
    return Number.isInteger(test.index) && !!items[test.index] && Array.isArray(test.choices) &&
        test.choices.length === items.length && test.choices.every((choice, i) =>
            choice === null || (Number.isInteger(choice) && !!items[i].options[choice]));
}

function validEntry(book: Workbook, entry: Entry) {
    const { origin, mistake, signal, correction, review } = entry;
    if (![mistake, signal, correction, review].every(value => typeof value === "string")) return false;
    if (!origin) return true;
    return "day" in origin ? !!book.days[origin.day]?.exercises[origin.index] :
        !!questions(book, origin.paper, origin.state)[origin.index];
}

export function loadProgress(book: Workbook) {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw === null) return { progress: initial, writable: true };
        const data: Progress = JSON.parse(raw);
        if (["days", "tests", "journal"].includes(data.section) &&
            Number.isInteger(data.day) && Number.isInteger(data.exercise) && book.days[data.day]?.exercises[data.exercise] &&
            Array.isArray(data.completed) && data.completed.every(day => Number.isInteger(day) && book.days[day]) &&
            typeof data.writing === "object" && Object.values(data.writing).every(value => typeof value === "string") &&
            (data.state === "" || book.states.some(state => state.code === data.state)) &&
            (!data.active || (data.section === "tests" && validAttempt(book, data.active, data.active.paper))) &&
            typeof data.results === "object" && Object.entries(data.results).every(([key, attempt]) => validAttempt(book, attempt, key as Paper)) &&
            Array.isArray(data.entries) && data.entries.every(entry => validEntry(book, entry)) &&
            (data.editing === undefined || (Number.isInteger(data.editing) && data.entries[data.editing]))) {
            return { progress: data, writable: true };
        }
    } catch {
        // Storage can be unavailable in a WebView or contain unreadable data. Never overwrite it.
    }
    return { progress: initial, writable: false };
}

export function saveProgress(progress: Progress) {
    try {
        localStorage.setItem(KEY, JSON.stringify(progress));
        return true;
    } catch {
        return false;
    }
}
