// @vitest-environment node
// The workbook delivery service (src/shop) and the iOS source checks use
// node:test and live outside src/web. `npm test` is the check that lands and
// deploys a change, so it has to run them too.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");

it.each(["shop", "ios"])("node --test passes in src/%s", (folder) => {
    const dir = path.join(root, folder);
    const files = readdirSync(dir).filter((name) => name.endsWith(".test.mjs"));
    expect(files).not.toHaveLength(0);

    const run = spawnSync(process.execPath, ["--test", ...files], { cwd: dir, encoding: "utf8", timeout: 60000 });
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
}, 70000);
