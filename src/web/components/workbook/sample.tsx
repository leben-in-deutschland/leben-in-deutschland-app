"use client";

import { useState } from "react";
import { AppLink } from "@/components/ui/app-link";
import { useAppLanguage, useHydrated } from "@/utils/user-store";
import { enabled, native } from "@/services/workbook";
import { accent, card, heading, highlight, link, primary } from "./study-ui";

/** Free, self-contained preview. Never fetch purchase status from a study page. */
export function WorkbookSample() {
    const en = useAppLanguage() === "en";
    const [answer, setAnswer] = useState<number | "reveal" | null>(null);
    if (!useHydrated() || !enabled()) return null;
    const platform = native() ? "app" : "web";
    return (
        <section id="workbook-sample" aria-labelledby="workbook-question" className={`${card} mx-auto flex w-full max-w-2xl flex-col gap-3`}>
            <p className={`${accent} text-sm font-semibold`}>Deutsch für den Test · {en ? "Free sample" : "Leseprobe"}</p>
            <h2 id="workbook-question" className={heading}>{en ? "One word changes the rule." : "Ein Wort ändert die Regel."}</h2>
            <fieldset>
                <legend className="mb-3">{en ? "Which sentence gives you a choice?" : "Welcher Satz lässt dir die Wahl?"}</legend>
                <div lang="de" className="rounded-tile bg-[#fcf2f3] px-4 py-2 text-pass-deep dark:bg-[#502632] dark:text-white">
                    {["musst nicht", "darfst nicht"].map((phrase, index) => (
                        <label key={phrase} className="flex min-h-11 cursor-pointer items-center gap-3">
                            <input type="radio" name="workbook-sample" checked={answer === index} onChange={() => setAnswer(index)} />
                            <span>Du <mark className={highlight}>{phrase}</mark> wählen.</span>
                        </label>
                    ))}
                </div>
            </fieldset>
            {answer === null && (
                <button type="button" className={`${link} self-start`} onClick={() => setAnswer("reveal")}>
                    {en ? "See the explanation" : "Erklärung ansehen"}
                </button>
            )}
            <div role="status" aria-atomic="true">
                {answer !== null && <p>
                    {answer === 0 && <strong>{en ? "Correct! " : "Richtig! "}</strong>}
                    {answer === 1 && <strong>{en ? "Not quite. " : "Nicht ganz. "}</strong>}
                    {en ? "The first: you don’t have to vote. The second says you’re not allowed to vote." : "Der erste. „Du musst nicht“ heißt: Du entscheidest selbst. „Du darfst nicht“ bedeutet: Es ist verboten."}
                </p>}
            </div>
            {answer !== null && <>
                <p className="text-sm text-default-600">{en ? "7 study days · 2 tests · 81-page PDF" : "7 Lerntage · 2 Tests · PDF mit 81 Seiten"}</p>
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <AppLink className={`${link} inline-flex items-center`} href="/workbook#preview">{en ? "Sample pages" : "Zur Leseprobe"}</AppLink>
                    <AppLink href="/workbook" className={primary}>{platform === "web" ? (en ? "Workbook · €4.99 once" : "Zum Heft · einmalig 4,99 €") : (en ? "Open workbook" : "Zum Heft")}</AppLink>
                </div>
            </>}
        </section>
    );
}
