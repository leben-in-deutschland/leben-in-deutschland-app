import { Fragment } from "react";

/**
 * Catalogue text that may wrap after a slash.
 *
 * The official wording joins both forms of a word, for example
 * "Ministerpräsidentinnen/Ministerpräsidenten". Browsers treat that as one
 * word, wider than a phone. The <wbr> lets the line break after the slash and
 * adds no character, so copied text and the accessible name stay the same.
 */
export function BreakableText({ text }: { text: string }) {
    const parts = text.split("/");
    return parts.map((part, index) => (
        <Fragment key={index}>
            {part}
            {index < parts.length - 1 ? (
                <>
                    /<wbr />
                </>
            ) : null}
        </Fragment>
    ));
}
