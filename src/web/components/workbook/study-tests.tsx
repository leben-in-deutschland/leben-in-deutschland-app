import { PASS_MARKS } from "@/utils/user-defaults";
import { StudyExam } from "./study-exam";
import { questions, type StudyProps } from "./study-progress";
import { accent, card, field, heading, label, link, primary } from "./study-ui";

function threshold(score: number, minimum: number) {
    return <span className={`font-semibold ${score >= minimum ? "text-success-700" : "text-default-600"}`}>
        {score >= minimum ? "Erreicht · Met" : `Noch ${minimum - score} · ${minimum - score} short`}
    </span>;
}

function Results({ book, progress, note }: StudyProps) {
    const scores = (["A", "B"] as const).flatMap(paper => {
        const result = progress.results[paper];
        if (!result) return [];
        const items = questions(book, paper, result.state);
        const score = items.filter((item, i) => item.correct === result.choices[i]).length;
        return [{ result, items, score }];
    });
    if (!scores.length) return null;
    const difference = scores.length === 2 ? scores[1].score - scores[0].score : null;
    return (
        <section className={`${card} space-y-4`}>
            <h2 className={heading}>Ergebnisse · <span lang="en">Results</span></h2>
            <div className={`grid gap-3 ${scores.length === 2 ? "grid-cols-2" : ""}`}>
                {scores.map(({ result, items, score }) => (
                    <div key={result.paper} className="space-y-2 rounded-2xl bg-primary-50 p-3 text-sm sm:p-4">
                        <h3 className="font-bold">Test {result.paper} · {result.state}</h3>
                        <p className={`text-3xl font-bold tabular-nums ${accent}`}>{score}/{items.length}</p>
                        {result.timedOut && <p>Zeit abgelaufen · <span lang="en">Time up</span></p>}
                        <p>Orientierung ({PASS_MARKS.lid})<br />{threshold(score, PASS_MARKS.lid)}</p>
                        <p>Einbürgerung ({PASS_MARKS.einbuergerung})<br />{threshold(score, PASS_MARKS.einbuergerung)}</p>
                    </div>
                ))}
            </div>
            {difference !== null && <p className="font-semibold">B − A: {difference > 0 ? "+" : ""}{difference} Punkte · <span lang="en">points</span></p>}
            {scores.map(({ result: { paper, state, choices }, items }) => (
                <details key={paper} className="border-t border-divider">
                    <summary className={`cursor-pointer py-3 font-bold ${accent}`}>Test {paper} · Lösungen · <span lang="en">Review answers</span></summary>
                    <ol className="divide-y divide-divider">
                        {items.map((item, index) => {
                            const choice = choices[index];
                            const right = choice === item.correct;
                            return (
                                <li key={index} className="space-y-2 py-4">
                                    <h4 className="font-semibold">{index + 1}. {item.prompt}</h4>
                                    {!right && <p className="text-danger-700">Deine Antwort · <span lang="en">Your answer:</span> {choice === null ? "—" : item.options[choice]}</p>}
                                    <p className="font-semibold text-success-700">{right && "✓ "}Richtig · <span lang="en">Correct:</span> {item.options[item.correct]}</p>
                                    <p>{item.de}</p>
                                    <p lang="en" className="text-default-600">{item.en}</p>
                                    <button type="button" className={link} onClick={() => note({ paper, state, index })}>
                                        Ins Journal · <span lang="en">Add a note</span> <span className="sr-only">Test {paper} · Frage {index + 1}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                </details>
            ))}
        </section>
    );
}

export function StudyTests(props: StudyProps) {
    const { book, progress, update } = props;
    const { active, results, state } = progress;
    if (active) return <StudyExam {...props} test={active} />;
    return (
        <>
            <Results {...props} />
            <section className={`${card} space-y-4`}>
                <h2 className={heading}>30 + 3 Fragen · <span lang="en">60 minutes</span></h2>
                <p>30 allgemeine Fragen, 3 zu deinem Bundesland. Die Zeit läuft auch weiter, wenn du die App schließt.<br />
                    <span lang="en" className="text-default-600">30 general questions and 3 about your state. The timer keeps running even if you leave.</span>
                </p>
                <div className="rounded-2xl bg-primary-50 p-3 text-sm">
                    <p><b>{PASS_MARKS.lid}/33</b> Orientierungskurs · <span lang="en">Orientation course</span></p>
                    <p><b>{PASS_MARKS.einbuergerung}/33</b> Einbürgerung · <span lang="en">Naturalisation</span></p>
                </div>
                <label className={label}>Bundesland · <span lang="en">State</span>
                    <select value={state} onChange={event => update({ state: event.target.value })} className={field}>
                        <option value="" disabled>Bitte wählen · Choose a state</option>
                        {book.states.map(region => <option key={region.code} value={region.code}>{region.name}</option>)}
                    </select>
                </label>
                {(results.A || results.B) && <p className="text-sm text-default-600">Pro Test zählt der letzte Versuch. <span lang="en">Retaking a test replaces its result.</span></p>}
                <div className="flex flex-wrap gap-3">
                    {(["A", "B"] as const).map(paper => (
                        <button type="button" key={paper} disabled={!state} className={primary} onClick={() => {
                            const choices = questions(book, paper, state).map(() => null);
                            update({ active: { paper, state, index: 0, deadline: Date.now() + 60 * 60 * 1000, choices } });
                        }}>
                            Test {paper} {results[paper] ? "wiederholen" : "starten"} · <span lang="en">{results[paper] ? "Retake" : "Start"}</span>
                        </button>
                    ))}
                </div>
            </section>
        </>
    );
}
