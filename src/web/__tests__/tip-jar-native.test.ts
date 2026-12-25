// Native source contract: the mocked bridge in tip-jar.test.ts cannot see which
// purchases Play consumes or StoreKit finishes. No store or SDK needed in CI.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TIP_PRODUCT_IDS } from "@/services/tip-jar";

const src = path.resolve(__dirname, "../..");
const android = readFileSync(path.join(src, "android/app/src/main/java/org/lebenindeutschland/app/TipJarPlugin.java"), "utf8");
const ios = readFileSync(path.join(src, "ios/App/App/TipJarPlugin.swift"), "utf8");

function inOrder(source: string, ...steps: string[]) {
    let cursor = 0;
    for (const step of steps) {
        const index = source.indexOf(step, cursor);
        expect(index, `Missing or out of order: ${step}`).toBeGreaterThanOrEqual(cursor);
        cursor = index + step.length;
    }
}

describe("native TipJar product boundaries", () => {
    it("only allows the three consumable tips, even if another store product is added", () => {
        expect(TIP_PRODUCT_IDS).toEqual(["tip_small", "tip_medium", "tip_large"]);
        const play = android.match(/TIP_IDS = [^;]*Arrays\.asList\(([^)]*)\)/)?.[1];
        const apple = ios.match(/tipIDs: Set<String> = \[([^\]]*)\]/)?.[1];
        for (const ids of [play, apple]) {
            expect(JSON.parse(`[${ids}]`)).toEqual(TIP_PRODUCT_IDS);
        }
    });

    it("filters listings and stops non-tip purchases before contacting either store", () => {
        inOrder(android, "ids.retainAll(TIP_IDS)", "queryDetails(ids,", "if (!TIP_IDS.contains(id))",
            'outcome("unavailable",', "return;", "queryDetails(Collections.singletonList(id)");
        inOrder(ios, "requested.filter(tipIDs.contains)", "Product.products(for: ids)", "guard tipIDs.contains(id) else",
            'outcome("unavailable",', "return", "Product.products(for: [id])", "$0.id == id && $0.type == .consumable", "product.purchase()");
    });

    it("never consumes an empty, mixed, unrelated or pending Play token, including on recovery", () => {
        expect(android).toContain("ids.size() == 1 && TIP_IDS.contains(ids.get(0)) && (expectedId == null || expectedId.equals(ids.get(0)))");
        expect(android).toContain("consumePaidTips(purchases, id,");
        expect(android).toContain("consumePaidTips(purchases, expectedId, callback)");
        expect(android.match(/client\.consumeAsync\(/g)).toHaveLength(1);
        inOrder(android, "if (isTip(purchase, expectedId) && purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED)",
            "paid.add(purchase)", "for (Purchase purchase : paid)", "client.consumeAsync(", "BillingResponseCode.OK", "consumed.incrementAndGet()");
    });

    it("gates StoreKit purchases, updates and recovery before marking, finishing or crediting", () => {
        inOrder(ios, "Transaction.updates", "ledger.settle(result, credit: true)",
            "ledger.settle(verification, credit: false, expectedID: id)", "Transaction.unfinished", "ledger.settle(result, credit: true)");
        expect(ios.match(/\.finish\(\)/g)).toHaveLength(1);
        inOrder(ios, "guard case .verified(let transaction)", "guard tipIDs.contains(transaction.productID)",
            "transaction.productType == .consumable", "expectedID == nil || transaction.productID == expectedID else",
            "return .rejected", "handled.insert(", "transaction.finish()", "defaults.set(", "return .counted");
    });
});
