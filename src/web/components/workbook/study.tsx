"use client";

import { useCallback, useRef, useState } from "react";
import { addDays, dayKey } from "@/utils/date-utils";
import { StudyDays } from "./study-days";
import { StudyJournal } from "./study-journal";
import { StudyTests } from "./study-tests";
import { loadProgress, saveProgress, type Origin, type Progress } from "./study-progress";
import { accent, usePageFocus } from "./study-ui";

interface Question {
    prompt: string;
    options: string[];
    correct: number;
    de: string;
    en: string;
}

export interface Workbook {
    version: 1;
    days: { title: string; lesson: string[]; exercises: string[]; answers: string[] }[];
    tests: { A: Question[]; B: Question[] };
    states: { code: string; name: string; A: Question[]; B: Question[] }[];
}

export function Study({ book }: { book: Workbook }) {
    // The parent mounts this client component only after loading the verified private book.
    const [loaded] = useState(() => loadProgress(book));
    const [saved, setSaved] = useState(loaded.writable);
    const [progress, setProgress] = useState(loaded.progress);
    const latest = useRef(progress);
    const update = useCallback((changes: Partial<Progress>) => {
        const next = { ...latest.current, ...changes };
        latest.current = next;
        setProgress(next);
        setSaved(loaded.writable && saveProgress(next));
    }, [loaded]);

    const { section, entries, completed, active, results, editing, day, exercise } = progress;
    const page = usePageFocus(`${section}:${day}:${exercise}:${editing}:${active?.paper}:${active?.index}`);
    function note(origin?: Origin) {
        const entry = { origin, mistake: "", signal: "", correction: "", review: addDays(dayKey(), 1) };
        update({ section: "journal", entries: [entry, ...entries], editing: 0 });
    }
    const props = { book, progress, update, note };
    const sections = [
        ["days", "Tage", `Days · ${completed.length}/${book.days.length}`],
        ["tests", "Tests", `A + B · ${Object.keys(results).length}/2`],
        ["journal", "Journal", `Notes · ${entries.length}`],
    ] as const;

    return (
        <div lang="de" className="space-y-4 text-foreground [overflow-wrap:anywhere]">
            {!active && (
                <nav aria-label="Arbeitsbuch / Workbook" className="grid grid-cols-3 gap-1 rounded-card border border-divider bg-content1 p-1">
                    {sections.map(([key, name, detail]) => (
                        <button key={key} type="button" aria-current={section === key ? "page" : undefined}
                            className={`rounded-2xl py-2 text-sm font-bold ${section === key ? `bg-primary-50 ${accent}` : "hover:bg-content2"}`}
                            onClick={() => update({ section: key, editing: undefined })}>
                            {name}<span lang="en" className="block text-xs font-medium">{detail}</span>
                        </button>
                    ))}
                </nav>
            )}
            {!saved && <p role="alert" className="text-sm font-semibold text-danger-700">
                Fortschritt nicht gespeichert. <span lang="en">Changes may be lost when you leave. Check device storage.</span>
            </p>}
            <div ref={page} tabIndex={-1} className="scroll-mt-24 space-y-4 focus:outline-none">
                {section === "days" && <StudyDays {...props} />}
                {section === "tests" && <StudyTests {...props} />}
                {section === "journal" && <StudyJournal {...props} />}
            </div>
            {saved && <p className="text-center text-xs text-default-600">Fortschritt nur auf diesem Gerät · <span lang="en">Saved on this device only</span></p>}
        </div>
    );
}
