// @vitest-environment node
/*
 * scripts/split-questions.js writes the explanations and translations with one
 * entry per line. As one long line, any two fixes of one language conflicted
 * in git and finished corrections did not reach learners.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../public/data");
const files = ["context", "translations"].flatMap((folder) =>
    readdirSync(path.join(root, folder))
        .filter((name) => name.endsWith(".json"))
        .map((name) => `${folder}/${name}`),
);

describe("generated files in public/data", () => {
    it("covers the explanations and the translations", () => {
        expect(files).toContain("context/de.json");
        expect(files).toContain("translations/en.json");
    });

    it.each(files)("%s has one entry per line", (file) => {
        const text = readFileSync(path.join(root, file), "utf8");
        const entries = Object.entries(JSON.parse(text) as Record<string, unknown>);
        const lines = entries.map(([num, entry]) => `${JSON.stringify(num)}:${JSON.stringify(entry)}`);
        // Compared as a boolean: a diff of two 500 KB texts is unreadable.
        expect(text === `{\n${lines.join(",\n")}\n}\n`, `${file}: run node scripts/split-questions.js in src/web`).toBe(true);
    });
});
