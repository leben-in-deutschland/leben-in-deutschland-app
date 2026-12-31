import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "@/components/ui/icons";
import type { StudyProps } from "./study-progress";
import { accent, card, field, heading, highlight, label, link, primary, secondary } from "./study-ui";

function Lesson({ blocks }: { blocks: string[] }) {
    return (
        <details className="border-t border-divider">
            <summary className={`cursor-pointer py-3 font-semibold ${accent}`}>Lektion · <span lang="en">Read the lesson</span></summary>
            {blocks.map((block, index) => {
                const [title, ...lines] = block.split("\n");
                return (
                    <div key={index} className="space-y-1 pb-4">
                        <h4 className="font-bold">{title.length < 20 ? <mark className={highlight}>{title}</mark> : title}</h4>
                        {lines.map((line, i) => i === lines.length - 1
                            ? <p key={i} lang="en" className="text-sm text-default-600">{line}</p>
                            : <p key={i}>{line}</p>)}
                    </div>
                );
            })}
        </details>
    );
}

// In v1 the opening exercise pairs each German choice with an English line. If the
// wording changes, keep the whole exercise visible as a free response instead.
function Exercise({ prompt, value, write }: { prompt: string; value: string; write: (value: string) => void }) {
    const [instruction, question, translation, ...lines] = prompt.split("\n");
    const choices = lines.filter((_, i) => i % 2 === 0);
    if (lines.length >= 4 && lines.length % 2 === 0 && choices.every((line, i) => line.startsWith(`${"ABCD"[i]} `))) {
        return (
            <fieldset className="min-w-0 space-y-2">
                <legend className="mb-2 text-sm">{instruction}</legend>
                <p className="font-semibold">{question}</p>
                <p lang="en" className="text-sm text-default-600">{translation}</p>
                {choices.map((choice, i) => (
                    <label key={i} className={`flex cursor-pointer items-center gap-3 rounded-xl border bg-content1 p-3 ${choice[0] === value ? "border-primary" : "border-divider"}`}>
                        <input type="radio" name="workbook-exercise" value={choice[0]} checked={value === choice[0]}
                            className="h-5 w-5 shrink-0 accent-pass dark:accent-primary-700" onChange={() => write(choice[0])} />
                        <span>{choice}<span lang="en" className="block text-sm text-default-600">{lines[i * 2 + 1]}</span></span>
                    </label>
                ))}
            </fieldset>
        );
    }
    return (
        <>
            <p className="whitespace-pre-line leading-relaxed">{prompt}</p>
            <label className={label}>Meine Antwort · <span lang="en">My answer</span>
                <textarea rows={2} maxLength={1500} className={field} value={value} onChange={event => write(event.target.value)} />
            </label>
        </>
    );
}

export function StudyDays({ book, progress, update, note }: StudyProps) {
    const { day, exercise, writing, completed } = progress;
    const { title, lesson, exercises, answers } = book.days[day];
    const key = `${day}:${exercise}`;
    const last = exercise === exercises.length - 1;
    const blocks = lesson.slice(lesson[1] === exercises[0] ? 2 : 1);
    function finishDay() {
        const finished = completed.includes(day) ? completed : [...completed, day];
        const next = book.days.findIndex((_, i) => !finished.includes(i));
        update(next < 0 ? { completed: finished, section: "tests" } : { completed: finished, day: next, exercise: 0 });
    }

    return (
        <article className={`${card} space-y-4`}>
            <label className="block">
                <span className="sr-only">Lerntag / Study day</span>
                <select className={`min-h-11 w-full rounded-xl bg-primary-50 px-3 text-sm font-semibold ${accent}`}
                    value={day} onChange={event => update({ day: Number(event.target.value), exercise: 0 })}>
                    {book.days.map((_, index) => (
                        <option key={index} value={index}>Tag {index + 1} · Day {index + 1} {completed.includes(index) ? "✓" : ""}</option>
                    ))}
                </select>
            </label>
            <div>
                <h2 className={heading}>{title.split(/(„[^“]+“)/).map((part, i) => i % 2 ? <mark className={highlight} key={i}>{part}</mark> : part)}</h2>
                <p lang="en" className="mt-1 text-default-600">{lesson[0]}</p>
            </div>
            <div key={key} className="space-y-4">
                <section className="space-y-3 rounded-2xl bg-primary-50 p-4">
                    <h3 className={`text-sm font-bold ${accent}`}>Übung · <span lang="en">Exercise {exercise + 1}/{exercises.length}</span></h3>
                    <Exercise prompt={exercises[exercise]} value={writing[key] ?? ""}
                        write={value => update({ writing: { ...writing, [key]: value } })} />
                    <details>
                        <summary className={`cursor-pointer py-3 font-semibold ${accent}`}>Lösung · <span lang="en">Check my answer</span></summary>
                        <div className="space-y-2 rounded-xl bg-content1 p-3">
                            {answers[exercise].split("\n").map((line, i) => (
                                <p key={i} lang={i === 2 ? "en" : "de"} className={i === 0 ? "font-bold" : i === 2 ? "text-default-600" : ""}>{line}</p>
                            ))}
                            <button type="button" className={link} onClick={() => note({ day, index: exercise })}>
                                Ins Journal · <span lang="en">Add a note</span>
                            </button>
                        </div>
                    </details>
                </section>
                <Lesson blocks={blocks} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <button type="button" className={secondary} disabled={!exercise} onClick={() => update({ exercise: exercise - 1 })}>
                        <ArrowLeftIcon size={16} /> Zurück <span className="sr-only" lang="en">Back</span>
                    </button>
                    {last ? (
                        <button type="button" className={primary} onClick={finishDay}>
                            <CheckIcon size={16} /> Tag abschließen · <span lang="en">Finish day</span>
                        </button>
                    ) : (
                        <button type="button" className={primary} onClick={() => update({ exercise: exercise + 1 })}>
                            Weiter · <span lang="en">Next</span> <ArrowRightIcon size={16} />
                        </button>
                    )}
                </div>
            </div>
        </article>
    );
}
