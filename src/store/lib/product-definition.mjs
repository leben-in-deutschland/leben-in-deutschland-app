// Never merge these catalogues: the existing --apply jobs are for consumable tips only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const TIPS = fileURLToPath(new URL("../metadata/android/one-time-products.json", import.meta.url));
const WORKBOOK = fileURLToPath(new URL("../metadata/workbook.json", import.meta.url));
const TIP_IDS = new Set(["tip_small", "tip_medium", "tip_large"]);

export function parseProductArgs(argv, { allowScreenshot = false } = {}) {
    const args = { apply: false, list: false, dryRun: false, help: false, workbook: false, products: [], screenshot: null };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--apply") args.apply = true;
        else if (arg === "--list") args.list = true;
        else if (arg === "--dry-run") args.dryRun = true;
        else if (arg === "--workbook") args.workbook = true;
        else if (arg === "--help" || arg === "-h") args.help = true;
        else if (arg === "--product" || (allowScreenshot && arg === "--review-screenshot")) {
            const value = argv[++i];
            if (!value || value.startsWith("-")) throw new Error(`${arg} needs a value`);
            if (arg === "--product") args.products.push(value);
            else args.screenshot = value;
        } else throw new Error(`unknown argument ${arg} (see --help)`);
    }
    if ([args.apply, args.list, args.dryRun].filter(Boolean).length > 1) {
        throw new Error("choose only one of --apply, --list or --dry-run");
    }
    if (args.workbook && (args.products.length || args.list)) {
        throw new Error("--workbook cannot be combined with --product or --list");
    }
    return args;
}

export function loadDefinition(workbook, appId) {
    const file = workbook ? WORKBOOK : TIPS;
    const definition = JSON.parse(readFileSync(file, "utf8"));
    if (workbook) {
        if (appId !== "org.lebenindeutschland.app") throw new Error("--workbook requires org.lebenindeutschland.app");
        const [product] = definition.products;
        if (definition.products.length !== 1 || product.productId !== "workbook_v1" || product.inAppPurchaseType !== "NON_CONSUMABLE") {
            throw new Error("--workbook requires exactly one NON_CONSUMABLE workbook_v1");
        }
        if (product.price !== "4.99" || definition.defaultCurrency !== "EUR" || definition.defaultRegion !== "DE" || definition.appStore?.baseTerritory !== "DEU" || definition.purchaseOptionId !== "buy") {
            throw new Error("workbook_v1 requires the buy option and a German base price of 4.99 EUR");
        }
    } else if (definition.products?.some((product) => !TIP_IDS.has(product.productId))) {
        throw new Error("the tip catalogue may contain only tip_small, tip_medium and tip_large");
    }
    return { ...definition, file, workbook };
}
