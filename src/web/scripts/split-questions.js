#!/usr/bin/env node
/**
 * split-questions.js
 *
 * Splits the monolithic question.json (4.4MB) into:
 *   - data/questions-core.json           (~165KB) — statically imported at build time
 *   - public/data/context/de.json        (~280KB) — lazy-loaded after answer
 *   - public/data/context/{lang}.json    (~280KB each) — lazy-loaded after answer
 *   - public/data/translations/{lang}.json (~340KB each) — lazy-loaded on demand
 *
 * The files under public/data have one entry per line, so that fixes to
 * different questions of one language do not rewrite the same line in git.
 *
 * Run: node scripts/split-questions.js
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = path.join(ROOT, "data", "question.json");
const CORE_OUT = path.join(ROOT, "data", "questions-core.json");
const CONTEXT_DIR = path.join(ROOT, "public", "data", "context");
const TRANSLATION_DIR = path.join(ROOT, "public", "data", "translations");

const TRANSLATION_LANGS = ["en", "tr", "ru", "fr", "ar", "uk", "hi"];

// Read source
const questions = JSON.parse(fs.readFileSync(SOURCE, "utf8"));

// The public website's origin, from siteConfig.links.website in config/site.ts.
function websiteOrigin() {
  const site = fs.readFileSync(path.join(ROOT, "config", "site.ts"), "utf8");
  const match = site.match(/website:\s*"(https:\/\/[^"]+)"/);
  if (!match) {
    throw new Error("config/site.ts: siteConfig.links.website not found");
  }
  return new URL(match[1]).origin;
}
const ORIGIN = websiteOrigin();

// Apps up to 2.1.25 do not bundle public/questions but download this file
// every day, so a bundled picture path becomes its URL on the website here;
// newer builds map that URL back to the bundled file
// (utils/question-pictures.ts).
const coreImage = (image) => (/^\/questions\/[A-Za-z0-9-]+\.webp$/.test(image) ? `${ORIGIN}${image}` : image);

// One entry per line; parses to the same value as JSON.stringify(entries).
function writeEntries(file, entries) {
  const lines = Object.entries(entries).map(([num, entry]) => `${JSON.stringify(num)}:${JSON.stringify(entry)}`);
  fs.writeFileSync(file, `{\n${lines.join(",\n")}\n}\n`, "utf8");
}

// ---------- 1. Core questions (statically imported) ----------
const core = questions.map((q) => ({
  num: q.num,
  question: q.question,
  a: q.a,
  b: q.b,
  c: q.c,
  d: q.d,
  solution: q.solution,
  image: coreImage(q.image),
  category: q.category,
  id: q.id,
}));

fs.writeFileSync(CORE_OUT, JSON.stringify(core), "utf8");
console.log(`  questions-core.json: ${(fs.statSync(CORE_OUT).size / 1024).toFixed(1)} KB`);

// ---------- 2. German context ----------
fs.mkdirSync(CONTEXT_DIR, { recursive: true });

const deContext = {};
for (const q of questions) {
  if (q.context) {
    deContext[q.num] = q.context;
  }
}
const deContextPath = path.join(CONTEXT_DIR, "de.json");
writeEntries(deContextPath, deContext);
console.log(`  context/de.json: ${(fs.statSync(deContextPath).size / 1024).toFixed(1)} KB`);

// ---------- 3. Translation contexts ----------
for (const lang of TRANSLATION_LANGS) {
  const langContext = {};
  for (const q of questions) {
    if (q.translation && q.translation[lang] && q.translation[lang].context) {
      langContext[q.num] = q.translation[lang].context;
    }
  }
  const langContextPath = path.join(CONTEXT_DIR, `${lang}.json`);
  writeEntries(langContextPath, langContext);
  console.log(`  context/${lang}.json: ${(fs.statSync(langContextPath).size / 1024).toFixed(1)} KB`);
}

// ---------- 4. Full translations (question + a-d, keyed by num) ----------
fs.mkdirSync(TRANSLATION_DIR, { recursive: true });

for (const lang of TRANSLATION_LANGS) {
  const langTranslation = {};
  for (const q of questions) {
    if (q.translation && q.translation[lang]) {
      const t = q.translation[lang];
      langTranslation[q.num] = {
        question: t.question,
        a: t.a,
        b: t.b,
        c: t.c,
        d: t.d,
      };
    }
  }
  const langTransPath = path.join(TRANSLATION_DIR, `${lang}.json`);
  writeEntries(langTransPath, langTranslation);
  console.log(`  translations/${lang}.json: ${(fs.statSync(langTransPath).size / 1024).toFixed(1)} KB`);
}

console.log("\nDone! Split complete.");
