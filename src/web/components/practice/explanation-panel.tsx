"use client";

import { Spinner } from "@heroui/react";
import clsx from "clsx";
import { useEffect, useId, useState } from "react";
import { remark } from "remark";
import html from "remark-html";
import { InlineNotice } from "@/components/ui/feedback";
import { IconBadge } from "@/components/ui/icon-badge";
import { ChevronDownIcon, ChevronUpIcon, LightbulbIcon } from "@/components/ui/icons";
import { Surface } from "@/components/ui/surface";
import type { Translations } from "@/utils/i18n";
import { loadQuestionContext } from "@/utils/question-loader";
import { TRANSLATION_LANGUAGES } from "./session-logic";

/** Explanation of a question as sanitized HTML, or null when there is none. */
export async function renderExplanation(num: string, language: string): Promise<string | null> {
    try {
        const markdown = await loadQuestionContext(num, language);
        if (!markdown) {
            return null;
        }
        const file = await remark().use(html).process(markdown);
        return String(file);
    } catch {
        return null;
    }
}

/** The language's own name, as the translation panel shows it. */
function languageLabel(code: string): string {
    if (code === "de") {
        return "Deutsch";
    }
    return TRANSLATION_LANGUAGES.find((entry) => entry.code === code)?.label ?? code;
}

type ExplanationBodyProps = {
    num: string;
    language: string;
    t: Translations;
};

/** The explanation in one language. Mounted with a key per language so it loads again. */
function ExplanationBody({ num, language, t }: ExplanationBodyProps) {
    // undefined: not loaded yet; null: no explanation for this question.
    const [content, setContent] = useState<string | null | undefined>(undefined);
    const rtl = TRANSLATION_LANGUAGES.find((entry) => entry.code === language)?.rtl ?? false;

    useEffect(() => {
        let cancelled = false;
        renderExplanation(num, language).then((result) => {
            if (!cancelled) {
                setContent(result);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [num, language]);

    if (content === undefined) {
        return (
            <div className="flex justify-center py-4">
                <Spinner size="sm" color="primary" label={t.loading} />
            </div>
        );
    }
    if (content === null) {
        return <p className="text-sm text-default-500">{t.practice_explanation_empty}</p>;
    }
    return (
        <>
            <div
                className="rich-text text-[0.9375rem] text-foreground"
                lang={language}
                dir={rtl ? "rtl" : "ltr"}
                dangerouslySetInnerHTML={{ __html: content }}
            />
            <InlineNotice tone="warning" title={t.ai_warning_title} className="mt-4">
                {t.ai_warning_description}
            </InlineNotice>
        </>
    );
}

type ExplanationPanelProps = {
    num: string;
    /** The app language: the explanation opens in it. */
    language: string;
    /**
     * The learner's translation language. When it differs from `language`,
     * the open panel offers a toggle between the two.
     */
    translationLanguage?: string;
    /** Open right away (after a wrong answer). */
    defaultOpen: boolean;
    t: Translations;
};

/**
 * Collapsible explanation, loaded the first time it opens. Mount it with a
 * key per question and language so it starts fresh.
 */
export function ExplanationPanel({ num, language, translationLanguage, defaultOpen, t }: ExplanationPanelProps) {
    const panelId = useId();
    const [open, setOpen] = useState(defaultOpen);
    const [showTranslation, setShowTranslation] = useState(false);
    const canSwitch = Boolean(translationLanguage) && translationLanguage !== language;
    const shown = canSwitch && showTranslation && translationLanguage ? translationLanguage : language;

    return (
        <Surface padding="none" className="overflow-hidden animate-rise-in">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-content2"
            >
                <IconBadge icon={LightbulbIcon} accent="warning" size="sm" />
                <span className="flex-1 font-semibold text-foreground">{t.explanation}</span>
                {open ? (
                    <ChevronUpIcon size={20} className="text-default-400" aria-hidden="true" />
                ) : (
                    <ChevronDownIcon size={20} className="text-default-400" aria-hidden="true" />
                )}
            </button>
            {open ? (
                <div id={panelId} className="border-t border-divider px-4 py-4">
                    {canSwitch && translationLanguage ? (
                        <div
                            role="group"
                            aria-label={t.practice_explanation_language}
                            className="mb-3 inline-flex rounded-full border border-divider bg-content2 p-0.5 text-sm"
                        >
                            {[language, translationLanguage].map((code) => {
                                const active = code === shown;
                                return (
                                    <button
                                        key={code}
                                        type="button"
                                        lang={code}
                                        aria-pressed={active}
                                        onClick={() => setShowTranslation(code !== language)}
                                        className={clsx(
                                            "min-h-[36px] rounded-full px-3 font-medium transition-colors",
                                            active ? "bg-background text-foreground shadow-sm" : "text-default-500 hover:text-foreground",
                                        )}
                                    >
                                        {languageLabel(code)}
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}
                    <ExplanationBody key={shown} num={num} language={shown} t={t} />
                </div>
            ) : null}
        </Surface>
    );
}
