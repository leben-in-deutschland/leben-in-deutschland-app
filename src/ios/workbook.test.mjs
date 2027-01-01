// Offline source/fixture checks, in addition to the client mocks. Run with
// node --test src/ios/workbook.test.mjs. Actual purchases need StoreKit testing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const swift = read("App/App/WorkbookStorePlugin.swift");
const project = read("App/App.xcodeproj/project.pbxproj");

test("Xcode Run uses a local-only workbook matching both store listings, isolated from tips", () => {
    const scheme = read("App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme");
    const fixture = scheme.match(/<StoreKitConfigurationFileReference\s+identifier\s*=\s*"([^"]+)"/)?.[1];
    assert.ok(fixture);
    assert.doesNotMatch(project, /\.storekit in Resources/);
    const { products } = JSON.parse(read(`App/App.xcodeproj/xcshareddata/${fixture}`));
    const [store] = JSON.parse(read("../store/metadata/workbook.json")).products;
    assert.deepEqual(products.filter(p => p.type === "Consumable").map(p => p.productID).sort(),
        ["tip_large", "tip_medium", "tip_small"]);
    const workbooks = products.filter(p => p.productID === "workbook_v1");
    assert.equal(workbooks.length, 1);
    const [book] = workbooks;
    assert.equal(book.productID, store.productId);
    assert.equal(book.type, "NonConsumable");
    assert.equal(book.familyShareable, false);
    assert.equal(book.displayPrice, store.price);
    for (const [locale, listing] of Object.entries(store.listings)) {
        const local = book.localizations.find(l => l.locale === locale.replace("-", "_"));
        assert.equal(local.displayName, listing.title);
        assert.equal(local.description, listing.appStoreDescription);
    }
});

test("the app compiles and registers all six WorkbookStore promises", () => {
    assert.match(project, /PBXSourcesBuildPhase;[^}]*WorkbookStorePlugin\.swift in Sources/);
    assert.match(read("App/App/AppViewController.swift"), /registerPluginInstance\(WorkbookStorePlugin\(\)\)/);
    assert.match(swift, /jsName = "WorkbookStore"/);
    const promises = [...swift.matchAll(/CAPPluginMethod\(name: "(\w+)", returnType: CAPPluginReturnPromise\)/g)];
    assert.deepEqual(promises.map(m => m[1]).sort(), ["current", "finish", "getProduct", "purchase", "restore", "savePdf"]);
    for (const [, method] of promises) assert.ok(swift.includes(`@objc func ${method}(_ call: CAPPluginCall)`));
});

test("only verified non-revoked workbook purchases can be finished, and only Restore syncs", () => {
    assert.match(swift, /productID = "workbook_v1"/);
    assert.match(swift, /\.id == productID && \$0\.type == \.nonConsumable/);
    assert.match(swift, /case \.verified\(let transaction\)[^}]*transaction\.productID == productID[^}]*transaction\.productType == \.nonConsumable/);
    assert.match(swift, /guard transaction\.revocationDate == nil else \{ return \.missing \}\s*return \.owned\(transaction, proof: result\.jwsRepresentation\)/);
    assert.match(swift, /Transaction\.currentEntitlements/);
    const restore = swift.slice(swift.indexOf("@objc func restore"), swift.indexOf("@objc func finish"));
    const finish = swift.slice(swift.indexOf("@objc func finish"), swift.indexOf("@objc func savePdf"));
    assert.equal(swift.match(/AppStore\.sync\(\)/g)?.length, 1);
    assert.match(restore, /try await AppStore\.sync\(\)/);
    assert.equal(swift.match(/\.finish\(\)/g)?.length, 1);
    assert.match(finish, /case \.owned\(let transaction, let verifiedProof\) = await Self\.entitlement\(\),\s*proof == verifiedProof else \{[^}]*false[^}]*\}\s*await transaction\.finish\(\)/);
});
