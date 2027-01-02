import { useCallback, useEffect, useState } from "react";
import { ClockIcon } from "@/components/ui/icons";
import { formatClock } from "@/utils/i18n";
import { questions, type Attempt, type StudyProps } from "./study-progress";
import { accent, card, field, heading, label, link, primary, secondary } from "./study-ui";

export function StudyExam({ book, progress, update, test }: StudyProps & { test: Attempt }) {
    const { deadline, choices, paper, state, index } = test;
    const items = questions(book, paper, state);
    const item = items[index];
    const open = choices.filter(choice => choice === null).length;
    const [confirm, setConfirm] = useState(false);
    const [seconds, setSeconds] = useState(() => Math.ceil((deadline - Date.now()) / 1000));
    const finish = useCallback(() => {
        const result = { ...test, timedOut: Date.now() >= deadline };
        update({ active: undefined, results: { ...progress.results, [paper]: result } });
    }, [deadline, paper, progress.results, test, update]);

    // Count wall time, including sleep, navigation and app suspension. Never accept a late answer.
    useEffect(() => {
        const tick = () => {
            const remaining = Math.ceil((deadline - Date.now()) / 1000);
            if (remaining <= 0) finish();
            else setSeconds(remaining);
        };
        const interval = window.setInterval(tick, 1000);
        document.addEventListener("visibilitychange", tick);
        window.addEventListener("pageshow", tick);
        tick();
        return () => {
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", tick);
            window.removeEventListener("pageshow", tick);
        };
    }, [deadline, finish]);

    const change = useCallback((changes: Partial<Attempt>) => {
        if (Date.now() >= deadline) return finish();
        setConfirm(false);
        update({ active: { ...test, ...changes } });
    }, [deadline, finish, setConfirm, test, update]);
    function go(to: number) {
        change({ index: to });
    }

    return (
        <section className={`${card} space-y-5`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 font-bold ${accent}`}>
                <h2>Test {paper} · {state} · {index + 1}/{items.length}</h2>
                <span role="timer" aria-label="Restzeit / Time left" className={`flex items-center gap-2 rounded-full px-3 py-1 tabular-nums ${seconds <= 300 ? "bg-danger-100 text-danger-700" : "bg-primary-50"}`}>
                    <ClockIcon size={18} /> {formatClock(seconds)}
                </span>
            </div>
            <fieldset key={index} className="min-w-0 space-y-2">
                <legend className={`${heading} mb-3`}>{item.prompt}</legend>
                {item.options.map((option, i) => (
                    <label key={i} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border p-3 ${choices[index] === i ? "border-primary bg-primary-50" : "border-divider hover:bg-content2"}`}>
                        <input type="radio" name="workbook-choice" value={i} checked={choices[index] === i} className="h-5 w-5 shrink-0 accent-pass dark:accent-primary-700"
                            onChange={() => change({ choices: choices.map((choice, n) => index === n ? i : choice) })} />
                        <span><b className={accent}>{"ABCD"[i]}.</b> {option}</span>
                    </label>
                ))}
            </fieldset>
            <div className="flex flex-wrap justify-between gap-2">
                <button type="button" className={secondary} disabled={!index} onClick={() => go(index - 1)}>Zurück · <span lang="en">Back</span></button>
                {index < items.length - 1 ? (
                    <button type="button" className={primary} onClick={() => go(index + 1)}>Weiter · <span lang="en">Next</span></button>
                ) : open > 0 && <button type="button" className={secondary} onClick={() => go(choices.indexOf(null))}>Offen · <span lang="en">First blank</span></button>}
            </div>
            <label className={label}>Frage wählen · <span lang="en">Jump to question</span>
                <select className={field} value={index} onChange={event => go(Number(event.target.value))}>
                    {choices.map((choice, i) => <option key={i} value={i}>{i + 1} · {choice === null ? "Offen / Blank" : "ABCD"[choice]}</option>)}
                </select>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider pt-3">
                <p className="text-sm">{open} offen · <span lang="en">{open} unanswered</span></p>
                {!confirm && <button type="button" className={link} onClick={() => setConfirm(true)}>Abgeben · <span lang="en">Submit test</span></button>}
                {confirm && <>
                    <button type="button" className={secondary} onClick={() => setConfirm(false)}>Zurück · <span lang="en">Cancel</span></button>
                    <button type="button" className={primary} onClick={finish}>Jetzt abgeben · <span lang="en">Confirm submission</span></button>
                </>}
            </div>
        </section>
    );
}
