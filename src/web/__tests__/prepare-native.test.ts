// @vitest-environment node
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SETTINGS_SECTION_IDS } from "@/components/preferences/settings-ids";
import { toNativeHref } from "@/utils/navigation";
import { TAB_ROUTES } from "@/utils/routes";

/**
 * Both app releases run scripts/prepare-native.sh over the web export. What it
 * deletes is gone from the installed app, so every page the app navigates to
 * has to survive it.
 */
const web = path.resolve(__dirname, "..");
const script = path.join(web, "scripts/prepare-native.sh");

const APP_PAGES = [
    "/",
    ...TAB_ROUTES,
    ...SETTINGS_SECTION_IDS.map((id) => `/settings/${id}`),
    "/prepare",
    "/termine",
    "/termine/BY",
    "/impressum",
    "/datenschutz",
    "/datenschutzrichtlinie",
    "/workbook",
];
const WEB_ONLY_PAGES = ["/pruefstellen/BY", "/question-catalogue", "/question-catalogue/BY"];

let dir: string;

const out = (file: string) => path.join(dir, "out", file);

function write(file: string) {
    mkdirSync(path.dirname(out(file)), { recursive: true });
    writeFileSync(out(file), "x");
}

const prepare = () => execFileSync("bash", [script], { cwd: dir, stdio: "pipe" }).toString();

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "prepare-native-"));
    for (const page of [...APP_PAGES.filter((p) => p !== "/"), ...WEB_ONLY_PAGES, "/pruefstellen"]) {
        write(`${page.slice(1)}.html`);
        write(`${page.slice(1)}.txt`);
    }
    write("index.html");
    write("mobile/shot.png");
    cpSync(path.join(web, "public/questions"), path.join(dir, "public/questions"), { recursive: true });
    cpSync(path.join(web, "public/questions"), out("questions"), { recursive: true });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the web export the apps ship", () => {
    it("keeps every page the app navigates to, and every question picture", () => {
        prepare();
        for (const page of APP_PAGES) {
            const file = toNativeHref(page).slice(1);
            expect(existsSync(out(file)), `${page} -> ${file}`).toBe(true);
        }
        const pictures = readdirSync(path.join(web, "public/questions"));
        expect(pictures.length).toBeGreaterThan(0);
        expect(readdirSync(out("questions"))).toEqual(pictures);
    });

    it("drops the website-only pages, which the app opens on the website", () => {
        prepare();
        for (const page of WEB_ONLY_PAGES) {
            expect(toNativeHref(page), page).toMatch(/^https:\/\//);
            expect(existsSync(out(`${page.slice(1)}.html`)), page).toBe(false);
        }
        expect(existsSync(out("mobile"))).toBe(false);
        expect(existsSync(out("termine/BY.html"))).toBe(false);
    });

    it("stops the release when the exam-dates page or a picture is missing", () => {
        const picture = readdirSync(out("questions"))[0];
        rmSync(out(`questions/${picture}`));
        expect(prepare).toThrow();
        write(`questions/${picture}`);
        rmSync(out("termine.html"));
        expect(prepare).toThrow();
    });
});
