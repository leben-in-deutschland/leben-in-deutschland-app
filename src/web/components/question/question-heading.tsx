import clsx from "clsx";
import type { Question } from "@/types/question";
import type { Translations } from "@/utils/i18n";
import { normalizeCategory } from "@/utils/question-bank";
import { questionImageAlt } from "@/utils/question-pictures";
import { BreakableText } from "./breakable-text";

type QuestionHeadingProps = {
    question: Question;
    t: Translations;
    /** Text shown before the question number, e.g. "Question 4 of 33". */
    position?: string;
    /** id for aria-labelledby on the answer group. */
    id?: string;
    className?: string;
    /**
     * "default" shows the catalogue number and topic; "sheet" shows only
     * `label` (e.g. "Frage 4") like the official test sheet, which gives no
     * hints about the question.
     */
    variant?: "default" | "sheet";
    /** Heading label of the "sheet" variant. */
    label?: string;
};

/** Question number, topic, text, and image (if the question has one). */
export function QuestionHeading({ question, t, position, id, className, variant = "default", label }: QuestionHeadingProps) {
    const category = normalizeCategory(question.category);
    const hasImage = Boolean(question.image) && question.image !== "-";
    return (
        <div className={clsx("flex flex-col gap-3", className)}>
            {variant === "sheet" ? (
                <p className="font-display text-base font-bold tabular text-primary">{label ?? position}</p>
            ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm text-default-500">
                    {position ? <span className="font-medium text-default-600">{position}</span> : null}
                    <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-xs font-semibold tabular text-primary-700">
                        {t.question_number_label ? `${t.question_number_label} ${question.num}` : question.num}
                    </span>
                    <span className="rounded-full bg-default-100 px-2.5 py-0.5 text-xs font-medium text-default-600 ring-1 ring-inset ring-foreground/[0.05]">{t[category] ?? category}</span>
                </div>
            )}
            <h2 id={id} className="question-text break-words font-display font-bold tracking-[-0.01em] text-foreground" lang="de">
                <BreakableText text={question.question} />
            </h2>
            {hasImage ? (
                // Pictures ship with the app (public/questions, written by src/catalogue/apply.mjs from the official BAMF PDF), so they show offline.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={question.image}
                    alt={questionImageAlt(question, t, variant === "sheet" ? (label ?? position) : undefined)}
                    loading="lazy"
                    className="max-h-72 w-auto self-start rounded-2xl bg-white object-contain p-1 shadow-card ring-1 ring-foreground/[0.06]"
                />
            ) : null}
        </div>
    );
}
