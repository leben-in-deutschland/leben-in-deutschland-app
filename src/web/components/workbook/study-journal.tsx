import { useState } from "react";
import { dayKey, parseDayKey } from "@/utils/date-utils";
import { formatDate } from "@/utils/i18n";
import { questions, type StudyProps } from "./study-progress";
import { accent, card, field, heading, highlight, label, link, primary, secondary } from "./study-ui";

export function StudyJournal({ book, progress, update, note }: StudyProps) {
    const [confirm, setConfirm] = useState(false);
    const { entries, editing } = progress;
    if (editing === undefined) {
        const today = dayKey();
        const sorted = entries.map((entry, i) => ({ entry, i })).sort((a, b) => a.entry.review.localeCompare(b.entry.review));
        return (
            <section className={`${card} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className={heading}>Fehlerjournal</h2>
                    <button type="button" className={primary} onClick={() => { setConfirm(false); note(); }}>Neue Notiz · <span lang="en">Add note</span></button>
                </div>
                {!entries.length && <p>Was hast du überlesen? Notiere das Signalwort und schreibe den richtigen Satz.<br />
                    <span lang="en" className="text-default-600">What did you miss? Note the signal word and write the correct sentence.</span>
                </p>}
                {sorted.map(({ entry, i }) => (
                    <article key={i} className="space-y-2 border-t border-divider pt-4">
                        <div className={`text-sm font-bold ${accent}`}>
                            {entry.review && entry.review <= today ? "Fällig · Due" : "Wiederholen · Review"}{" "}
                            {entry.review ? formatDate(parseDayKey(entry.review), "de") : "—"}
                        </div>
                        <h3 className="font-semibold">{entry.mistake || "Entwurf · Draft"}</h3>
                        {entry.signal && <mark className={highlight}>{entry.signal}</mark>}
                        <p className="whitespace-pre-line">{entry.correction}</p>
                        <button type="button" className={link} onClick={() => { setConfirm(false); update({ editing: i }); }}>
                            Bearbeiten · <span lang="en">Edit note</span>
                        </button>
                    </article>
                ))}
            </section>
        );
    }

    const entry = entries[editing];
    const { origin } = entry;
    const item = origin && "paper" in origin ? questions(book, origin.paper, origin.state)[origin.index] : undefined;
    function write(key: "mistake" | "signal" | "correction" | "review", value: string) {
        update({ entries: entries.map((current, i) => i === editing ? { ...current, [key]: value } : current) });
    }
    return (
        <section className={`${card} space-y-4`}>
            <h2 className={heading}>Fehlerjournal · <span lang="en">Mistake journal</span></h2>
            {origin && <details className="rounded-xl bg-primary-50 px-3">
                <summary className={`cursor-pointer py-3 font-bold ${accent}`}>
                    {"day" in origin ? `Tag ${origin.day + 1} · Übung ${origin.index + 1}` : `Test ${origin.paper} · ${origin.state} · Frage ${origin.index + 1}`}
                </summary>
                <p className="whitespace-pre-line pb-3">{"day" in origin ? book.days[origin.day].exercises[origin.index] : item?.prompt}</p>
                <p className="whitespace-pre-line pb-3 font-semibold">{"day" in origin ? book.days[origin.day].answers[origin.index] : item?.options[item.correct]}</p>
            </details>}
            <label className={label}>Mein Fehler · <span lang="en">What did I get wrong?</span>
                <textarea rows={2} maxLength={1500} value={entry.mistake} className={field} onChange={event => write("mistake", event.target.value)} />
            </label>
            <label className={label}><mark className={highlight}>Signalwort</mark> · <span lang="en">Which word was the clue?</span>
                <input maxLength={150} value={entry.signal} className={field} onChange={event => write("signal", event.target.value)} />
            </label>
            <label className={label}>Mein richtiger Satz · <span lang="en">Write the full correction</span>
                <textarea rows={3} maxLength={1500} value={entry.correction} className={field} onChange={event => write("correction", event.target.value)} />
            </label>
            <label className={label}>Wiederholen am · <span lang="en">Review date</span>
                <input type="date" value={entry.review} className={field} onChange={event => write("review", event.target.value)} />
            </label>
            <div className="flex flex-wrap justify-between gap-3">
                <button type="button" className={primary} onClick={() => update({ editing: undefined })}>Fertig · <span lang="en">Done</span></button>
                {confirm ? (
                    <button type="button" className="min-h-11 text-sm font-bold text-danger-700" onClick={() => update({
                        entries: entries.filter((_, i) => i !== editing), editing: undefined,
                    })}>Wirklich löschen? · <span lang="en">Confirm deletion</span></button>
                ) : (
                    <button type="button" className={secondary} onClick={() => setConfirm(true)}>Löschen · <span lang="en">Delete</span></button>
                )}
            </div>
        </section>
    );
}
