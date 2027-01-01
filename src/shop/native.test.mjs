import assert from "node:assert/strict";
import crypto from "node:crypto";
import { beforeEach, test } from "node:test";
import { verifyNative } from "./native.mjs";

// No store credentials or provider traffic. Generate ephemeral signing material
// in memory and replace the environment entirely for each test.
const ec = () => crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const play = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const apple = ec();
const store = ec();
const pem = (pair) => pair.privateKey.export({ type: "pkcs8", format: "pem" });
const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const app = "org.lebenindeutschland.app";
const googleAuth = "https://oauth2.googleapis.com/token";
const oauth = { token_type: "Bearer", access_token: "fixture" };
const fixtureToken = "token.AO-demo_1";
const certificate = Buffer.from("fixture").toString("base64");

beforeEach((t) => {
    const previous = process.env;
    t.after(() => { process.env = previous; });
    process.env = {
        WORKBOOK_APPLE_ENV: "sandbox",
        WORKBOOK_APPLE_KEY_ID: "fixture",
        WORKBOOK_APPLE_ISSUER_ID: "issuer",
        WORKBOOK_APPLE_KEY_BASE64: Buffer.from(pem(apple)).toString("base64"),
        WORKBOOK_PLAY_ENV: "sandbox",
        WORKBOOK_PLAY_SERVICE_ACCOUNT_BASE64: Buffer.from(JSON.stringify({
            type: "service_account", client_email: "fixture@example.invalid", private_key: pem(play),
        })).toString("base64"),
    };
    t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
});

function responses(...items) {
    fetch.mock.mockImplementation(async () => {
        const item = items.shift();
        return item instanceof Response ? item : Response.json(item);
    });
}

function authClaims(jwt, pair) {
    const [head, body, signature] = jwt.split(".");
    assert.equal(crypto.verify("sha256", Buffer.from(`${head}.${body}`),
        { key: pair.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")), true);
    const claims = JSON.parse(Buffer.from(body, "base64url"));
    assert.equal(claims.exp - claims.iat, 300);
    return { header: JSON.parse(Buffer.from(head, "base64url")), claims };
}

function purchase(offer = {}, updates = {}) {
    return {
        purchaseStateContext: { purchaseState: "PURCHASED" },
        acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
        testPurchaseContext: { fopType: "TEST" },
        productLineItem: [{ productId: "workbook_v1", productOfferDetails: {
            quantity: 1, refundableQuantity: 1, consumptionState: "CONSUMPTION_STATE_YET_TO_BE_CONSUMED", ...offer,
        } }],
        ...updates,
    };
}

function proof(updates = {}, signer = store, header = {}) {
    const claims = {
        transactionId: "1234567890", environment: "Sandbox", signedDate: 1000,
        productId: "workbook_v1", bundleId: app, type: "Non-Consumable",
        inAppOwnershipType: "PURCHASED", quantity: 1, ...updates,
    };
    const input = `${encode({ alg: "ES256", x5c: [certificate], ...header })}.${encode(claims)}`;
    const signature = crypto.sign("sha256", Buffer.from(input), { key: signer.privateKey, dsaEncoding: "ieee-p1363" });
    return `${input}.${signature.toString("base64url")}`;
}

function syntheticStoreCertificate(t) {
    // Stand in only for the X.509 container. JWS signing and verification are real.
    t.mock.method(crypto, "X509Certificate", class {
        publicKey = store.publicKey;
        constructor(der) {
            if (der.toString("base64") !== certificate) throw new Error("Unknown certificate");
        }
    });
}

test("no default environment or credentials; unsupported proofs never contact the stores", async () => {
    for (const value of [undefined, null, [], {}, "", "a".repeat(16385)]) {
        assert.equal(await verifyNative("android", value), false);
        assert.equal(await verifyNative("ios", value), false);
    }
    assert.equal(await verifyNative("web", fixtureToken), false);
    assert.equal(await verifyNative("ios", "1234567890"), false);
    assert.equal(await verifyNative("ios", "not.a.jws"), false);
    assert.equal(await verifyNative("android", "../invalid"), false);
    assert.equal(await verifyNative("android", "a".repeat(2049)), false);
    for (const value of [undefined, "", "test"]) {
        process.env.WORKBOOK_PLAY_ENV = process.env.WORKBOOK_APPLE_ENV = value;
        assert.equal(await verifyNative("ios", proof()), false);
        assert.equal(await verifyNative("android", fixtureToken), false);
    }
    process.env = { WORKBOOK_PLAY_ENV: "sandbox", WORKBOOK_APPLE_ENV: "sandbox" };
    assert.equal(await verifyNative("ios", proof()), false);
    assert.equal(await verifyNative("android", fixtureToken), false);
    assert.equal(fetch.mock.callCount(), 0);
});

test("signing material must be valid for the selected store", async () => {
    process.env.WORKBOOK_APPLE_KEY_BASE64 = Buffer.from(pem(play)).toString("base64");
    process.env.WORKBOOK_PLAY_SERVICE_ACCOUNT_BASE64 = Buffer.from(JSON.stringify({
        type: "service_account", client_email: "fixture@example.invalid", private_key: pem(apple),
    })).toString("base64");
    assert.equal(await verifyNative("ios", proof()), false);
    assert.equal(await verifyNative("android", fixtureToken), false);
    assert.equal(fetch.mock.callCount(), 0);
});

test("Play uses signed OAuth and a read-only scoped lookup for new and restored purchases", async () => {
    const restored = purchase({}, { acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" });
    responses(oauth, purchase(), oauth, restored);
    assert.equal(await verifyNative("android", fixtureToken), true);
    assert.equal(await verifyNative("android", fixtureToken), true);
    assert.equal(fetch.mock.callCount(), 4);
    const [token, lookup] = fetch.mock.calls.map((call) => call.arguments);
    assert.equal(token[0], googleAuth);
    assert.equal(token[1].method, "POST");
    const { claims, header } = authClaims(token[1].body.get("assertion"), play);
    assert.equal(header.alg, "RS256");
    assert.equal(claims.scope, "https://www.googleapis.com/auth/androidpublisher");
    assert.equal(claims.aud, googleAuth);
    assert.equal(lookup[0], `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${app}/purchases/productsv2/tokens/${fixtureToken}`);
    assert.equal(lookup[1].headers.Authorization, "Bearer fixture");
    assert.equal(lookup[1].method ?? "GET", "GET");
    for (const [, options] of [token, lookup]) {
        assert.equal(options.redirect, "error");
        assert.ok(options.signal instanceof AbortSignal);
    }
});

test("Play does not mix production and test purchases", async () => {
    const live = purchase({}, { testPurchaseContext: undefined });
    responses(oauth, live, oauth, purchase(), oauth, live);
    assert.equal(await verifyNative("android", fixtureToken), false);
    process.env.WORKBOOK_PLAY_ENV = "production";
    assert.equal(await verifyNative("android", fixtureToken), false);
    assert.equal(await verifyNative("android", fixtureToken), true);
});

test("Play denies pending, canceled, refunded, consumed, rental, wrong or ambiguous purchases", async () => {
    for (const invalid of [
        purchase({}, { purchaseStateContext: { purchaseState: "PENDING" } }),
        purchase({}, { purchaseStateContext: { purchaseState: "CANCELLED" } }),
        purchase({ refundableQuantity: 0 }), purchase({ quantity: 2 }), purchase({ rentOfferDetails: {} }),
        purchase({ consumptionState: "CONSUMPTION_STATE_CONSUMED" }), purchase({ consumptionState: undefined }),
        purchase({}, { productLineItem: [{ ...purchase().productLineItem[0], productId: "tip" }] }),
        purchase({}, { productLineItem: Array(2).fill(purchase().productLineItem[0]) }),
        purchase({}, { testPurchaseContext: {} }), {},
    ]) {
        responses(oauth, invalid);
        assert.equal(await verifyNative("android", fixtureToken), false);
    }
});

test("Apple accepts matching signed ownership with separate signing dates and authenticates the lookup", async (t) => {
    syntheticStoreCertificate(t);
    responses({ signedTransactionInfo: proof({ signedDate: 2000 }) });
    assert.equal(await verifyNative("ios", proof()), true);
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.equal(url, "https://api.storekit-sandbox.apple.com/inApps/v1/transactions/1234567890");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    const { claims, header } = authClaims(options.headers.Authorization.slice(7), apple);
    assert.equal(header.alg, "ES256");
    assert.equal(header.kid, "fixture");
    assert.equal(claims.iss, "issuer");
    assert.equal(claims.bid, app);
    assert.equal(claims.aud, "appstoreconnect-v1");
});

test("Apple uses only the configured environment, no local or sandbox fallback", async (t) => {
    syntheticStoreCertificate(t);
    const live = proof({ environment: "Production" });
    assert.equal(await verifyNative("ios", live), false);
    assert.equal(await verifyNative("ios", proof({ environment: "Xcode" })), false);
    process.env.WORKBOOK_APPLE_ENV = "production";
    assert.equal(await verifyNative("ios", proof()), false);
    assert.equal(fetch.mock.callCount(), 0);
    responses({ signedTransactionInfo: proof() }, { signedTransactionInfo: live });
    assert.equal(await verifyNative("ios", live), false);
    assert.equal(await verifyNative("ios", live), true);
    assert.equal(fetch.mock.callCount(), 2);
    for (const call of fetch.mock.calls) {
        assert.equal(call.arguments[0], "https://api.storekit.apple.com/inApps/v1/transactions/1234567890");
    }
});

test("Apple checks ownership on both records and rechecks revocation at restore", async (t) => {
    syntheticStoreCertificate(t);
    const initial = proof();
    responses({ signedTransactionInfo: initial });
    assert.equal(await verifyNative("ios", initial), true);
    for (const update of [
        { revocationDate: 2500 }, { revocationReason: 0 }, { revocationType: "REFUND_FULL" },
        { bundleId: "another.app" }, { productId: "tip" }, { type: "Consumable" },
        { inAppOwnershipType: "FAMILY_SHARED" }, { expiresDate: 1000 }, { quantity: 0 },
    ]) {
        const invalid = proof(update);
        responses({ signedTransactionInfo: invalid });
        assert.equal(await verifyNative("ios", initial), false);
        responses({ signedTransactionInfo: initial });
        assert.equal(await verifyNative("ios", invalid), false);
    }
    responses({ signedTransactionInfo: proof({ transactionId: "1000000000" }) });
    assert.equal(await verifyNative("ios", initial), false);
});

test("Apple verifies both JWS signatures with the signer returned directly by Apple", async (t) => {
    syntheticStoreCertificate(t);
    const differentSigner = proof({}, ec());
    responses({ signedTransactionInfo: proof() }, { signedTransactionInfo: differentSigner });
    assert.equal(await verifyNative("ios", differentSigner), false);
    assert.equal(await verifyNative("ios", proof()), false);
    assert.equal(await verifyNative("ios", proof({}, store, { alg: "none" })), false);
    assert.equal(fetch.mock.callCount(), 2);
});

test("provider errors, unavailable auth, unreadable certificates and unexpected responses deny delivery", async () => {
    assert.equal(await verifyNative("android", fixtureToken), false);
    assert.equal(await verifyNative("ios", proof()), false);
    for (const item of [new Response(null, { status: 403 }), new Response("not JSON"), {}]) {
        responses(item);
        assert.equal(await verifyNative("android", fixtureToken), false);
    }
    const submitted = proof();
    responses({ signedTransactionInfo: submitted }, new Response(null, { status: 404 }), {});
    for (let i = 0; i < 3; i++) assert.equal(await verifyNative("ios", submitted), false);
});
