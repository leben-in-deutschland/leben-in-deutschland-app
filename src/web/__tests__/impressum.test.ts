import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");

const read = (rel: string): string => fs.readFileSync(path.join(webRoot, rel), "utf8");

describe("legal pages (TASK-043)", () => {
    it("serves an Impressum page with the operator, address, contact and VSBG sentence", () => {
        const page = read("app/impressum/page.tsx");
        expect(page).toContain("Manish Tiwari");
        expect(page).toContain("Am Potekamp 22");
        expect(page).toContain("40885 Ratingen");
        expect(page).toContain("hello@lamplitlabs.com");
        expect(page).toContain("§ 5");
        expect(page).toContain("DDG");
        expect(page).toContain("§ 18 Abs. 2 MStV");
        expect(page).toContain("§ 36 VSBG");
        // short English summary is part of the page
        expect(page).toContain("English summary");
    });

    it("does not link the discontinued EU ODR platform anywhere on the legal pages", () => {
        const pages = ["app/impressum/page.tsx", "app/privacy-policy/page.tsx"];
        for (const rel of pages) {
            const page = read(rel);
            expect(page).not.toMatch(/ec\.europa\.eu\/consumers\/odr/);
            expect(page).not.toMatch(/Online-Streitbeilegung|OS-Plattform/i);
        }
    });

    it("names the GDPR controller with address on the privacy policy", () => {
        const page = read("app/privacy-policy/page.tsx");
        expect(page).toContain('const CONTROLLER = "Manish Tiwari"');
        expect(page).toContain("Am Potekamp 22, 40885 Ratingen, Germany");
    });

    it("mentions the GDPR rights (Art. 15-21) and a supervisory authority", () => {
        const page = read("app/privacy-policy/page.tsx");
        expect(page).toContain("Art. 15–21");
        expect(page).toMatch(/supervisory authority/);
        expect(page).toContain("Landesbeauftragte für Datenschutz und");
        expect(page).toContain("Nordrhein-Westfalen");
    });

    it("refreshes the privacy policy last-updated date", () => {
        const page = read("app/privacy-policy/page.tsx");
        expect(page).toContain('const LAST_UPDATED = "December 31, 2026"');
        expect(page).toContain("Stripe Managed Payments");
        expect(page).toContain("30 days");
        expect(page).toContain("Resend");
        expect(page).toContain("10 minutes");
        expect(page).not.toContain("we collect no personal data");
    });

    it("names the payment handler of each app's optional tips (Google Play on Android, Apple on iOS)", () => {
        const page = read("app/privacy-policy/page.tsx");
        expect(page).toContain("handled entirely by Google Play&apos;s billing");
        expect(page).toContain("handled entirely by Apple&apos;s In-App");
        expect(page).toContain("On iOS, the App Store may also be used");
        // both native apps fetch the daily public files (services/remote-file.ts)
        expect(page).toContain("the Android and iOS apps download a few small public files");
    });

    it("serves the German aliases /datenschutz and /datenschutzrichtlinie as the privacy policy", () => {
        // static export cannot use next.config redirects, so the aliases are
        // app routes that re-export the privacy policy page.
        for (const rel of ["app/datenschutz/page.tsx", "app/datenschutzrichtlinie/page.tsx"]) {
            const alias = read(rel);
            expect(alias).toContain('export { default } from "../privacy-policy/page"');
        }
    });

    it("gives /datenschutz German metadata and its own canonical, shared by /datenschutzrichtlinie", () => {
        const page = read("app/datenschutz/page.tsx");
        expect(page).toContain('alternates: { canonical: "/datenschutz" }');
        expect(page).toContain("landingDe.privacy_title");
        expect(page).toContain("landingDe.privacy_desc");
        expect(read("app/datenschutzrichtlinie/page.tsx")).toContain('export { metadata } from "../datenschutz/page"');
    });

    it("lists /datenschutz in the sitemap next to /privacy-policy and /impressum", () => {
        const sitemap = read("app/sitemap.xml");
        for (const path of ["/privacy-policy", "/datenschutz", "/impressum"]) {
            expect(sitemap).toContain(`<loc>https://www.lebenindeutschland.org${path}</loc>`);
        }
        // the longer alias stays out: its canonical points at /datenschutz
        expect(sitemap).not.toContain("/datenschutzrichtlinie");
    });

    it("links the Impressum from the website footer legal column", () => {
        const footer = read("components/footer.tsx");
        expect(footer).toContain('t.footer_link_impressum, href: "/impressum"');
    });

    it("links the Impressum from the app settings About section", () => {
        const about = read("components/preferences/about-section.tsx");
        expect(about).toContain('t.settings_impressum} href="/impressum"');
    });

    it("has Impressum labels in the common and settings translation areas (en + de)", () => {
        const commonEn = JSON.parse(read("data/translations/en.json"));
        const commonDe = JSON.parse(read("data/translations/de.json"));
        const settingsEn = JSON.parse(read("data/translations/areas/settings.en.json"));
        const settingsDe = JSON.parse(read("data/translations/areas/settings.de.json"));
        expect(commonEn.footer_link_impressum).toBeTruthy();
        expect(commonDe.footer_link_impressum).toBe("Impressum");
        expect(settingsEn.settings_impressum).toBeTruthy();
        expect(settingsDe.settings_impressum).toBe("Impressum");
    });
});
