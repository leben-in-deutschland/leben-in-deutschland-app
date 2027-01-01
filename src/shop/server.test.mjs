import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { shop, configuration } from "./server.mjs";
import { entitlement, offers } from "./stripe.mjs";
import { recovery } from "./recovery.mjs";
import { privateAssets } from "./private.mjs";

const origin = "http://127.0.0.1:3918";
const email = "customer@example.invalid";
const book = { version: 1, days: Array(7).fill({}), states: Array(16).fill({}), tests: { A: Array(30).fill({}), B: Array(30).fill({}) } };
const buyer = { offer: "workbook", email };
const start = { offer: "workbook", accepted: true };
const receipt = "https://pay.stripe.com/receipts/example";

function fixture(offer = "workbook") {
    const { product, cents } = offers[offer];
    return {
        id: `cs_test_${offer}`, status: "complete", mode: "payment", payment_status: "paid", livemode: false,
        managed_payments: { enabled: true }, metadata: { lid_edition: offer, lid_consent: "v1" },
        currency: "eur", amount_total: cents, customer_details: { email: email.toUpperCase() },
        line_items: { has_more: false, data: [{ quantity: 1, price: {
            product, currency: "eur", type: "one_time", tax_behavior: "inclusive", unit_amount: cents,
        } }] },
        payment_intent: { status: "succeeded", currency: "eur", amount_received: cents, latest_charge: {
            paid: true, captured: true, refunded: false, amount_refunded: 0, disputed: false, receipt_url: receipt,
        } },
    };
}

async function harness(t, changes = {}) {
    const directory = await mkdtemp(join(tmpdir(), "lid-shop-"));
    const mailbox = join(directory, "mail");
    const calls = [];
    const sessions = new Map();
    const proofs = [];
    const config = configuration({ SHOP_MODE: "sandbox", SHOP_PRIVATE_DIR: directory, SHOP_MAILBOX_DIR: mailbox });
    await writeFile(join(directory, "workbook.pdf"), "%PDF-workbook");
    await writeFile(join(directory, "teacher.pdf"), "%PDF-teacher");
    await writeFile(join(directory, "workbook.json"), JSON.stringify(book));
    const server = shop({
        ...config,
        request: async (method, path, fields) => {
            calls.push({ method, path, fields: { ...fields } });
            if (method === "POST") {
                const session = fixture(fields["metadata[lid_edition]"]);
                session.status = "open";
                session.payment_status = "unpaid";
                session.url = "https://checkout.stripe.com/c/pay/example";
                sessions.set(session.id, session);
                return session;
            }
            if (path === "/v1/checkout/sessions") {
                return fields.starting_after ? { has_more: false, data: [fixture()] } : { has_more: true, data: [fixture("teacher")] };
            }
            return sessions.get(path.split("/").at(-1));
        },
        verify: async (platform, proof) => {
            proofs.push(platform);
            return proof === "valid";
        },
        ...changes,
    });
    t.after(async () => {
        server.close();
        await rm(directory, { recursive: true, force: true });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}/api/material/`;
    function post(route, data = { offer: "workbook" }, cookie = "", from = origin) {
        return fetch(base + route, {
            method: "POST", headers: { ...(from ? { origin: from } : {}), cookie, "Content-Type": "application/json" },
            body: JSON.stringify(data),
        });
    }
    return { base, calls, sessions, proofs, directory, mailbox, post };
}

const cookieOf = reply => reply.headers.get("Set-Cookie").split(";")[0];

test("credentialed CORS for one origin, narrow bodies and explicit consent", async t => {
    const { calls, base, post } = await harness(t);
    const preflight = await fetch(`${base}start`, { method: "OPTIONS", headers: { origin } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
    assert.equal((await post("status", undefined, "", null)).status, 403);
    assert.equal((await post("start", start, "", "https://other.invalid")).status, 403);
    assert.equal((await fetch(`${base}file`, { headers: { origin } })).status, 405);
    assert.equal((await post("status?offer=workbook")).status, 404);
    for (const body of [{}, { ...start, accepted: false }, { ...start, accepted: "true" },
        { ...start, offer: "small" }, { ...start, study: 2 }, { ...start, amount: 1 }]) {
        assert.equal((await post("start", body)).status, 400);
    }
    assert.deepEqual(await (await post("status")).json(), { paid: false });
    assert.equal((await post("file")).status, 403);
    assert.equal((await post("content")).status, 403);
    assert.equal(calls.length, 0);
});

for (const offer of ["workbook", "teacher"]) {
    test(`${offer}: resume cancellation, pending, confirm, re-check before each delivery and deny after reversal`, async t => {
        const { calls, sessions, post } = await harness(t);
        const body = { offer, accepted: true };
        const result = await post("start", body);
        assert.deepEqual(await result.json(), { url: "https://checkout.stripe.com/c/pay/example" });
        const cookie = cookieOf(result);
        assert.match(result.headers.get("Set-Cookie"), /HttpOnly; SameSite=Lax/);
        const fields = calls[0].fields;
        assert.equal(fields["line_items[0][price_data][unit_amount]"], offer === "workbook" ? "499" : "3900");
        assert.equal(fields["line_items[0][price_data][tax_behavior]"], "inclusive");
        assert.equal(fields["managed_payments[enabled]"], "true");
        assert.equal(fields.success_url, `${origin}/workbook?result=success&offer=${offer}`);
        assert.equal(fields.cancel_url, `${origin}/workbook?result=cancel&offer=${offer}`);
        assert.equal((await post("start", body, cookie)).status, 200);
        const session = sessions.get(`cs_test_${offer}`);
        session.status = "complete";
        assert.equal((await post("start", body, cookie)).status, 409);
        assert.equal((await post("file", { offer }, cookie)).status, 403);
        session.payment_status = "paid";
        assert.deepEqual(await (await post("status", { offer }, cookie)).json(), { paid: true, receipt });
        assert.deepEqual(await (await post("start", body, cookie)).json(), { paid: true });
        assert.equal(calls.filter(c => c.method === "POST").length, 1);
        const count = calls.length;
        const file = await post("file", { offer }, cookie);
        assert.equal(file.headers.get("content-type"), "application/pdf");
        assert.equal(file.headers.get("cache-control"), "private, no-store");
        assert.equal(await file.text(), `%PDF-${offer}`);
        const content = await post("content", { offer }, cookie);
        if (offer === "workbook") assert.deepEqual(await content.json(), book);
        else assert.equal(content.status, 403);
        assert.equal(calls.length, count + 2);
        assert.equal((await post("file", { offer }, cookie + "extra")).status, 403);
        const charge = session.payment_intent.latest_charge;
        charge.amount_refunded = 1;
        assert.equal((await post("file", { offer }, cookie)).status, 403);
        assert.deepEqual(await (await post("status", { offer }, cookie)).json(), { paid: false, revoked: true });
        charge.amount_refunded = 0;
        charge.disputed = true;
        assert.equal((await post("file", { offer }, cookie)).status, 403);
        assert.equal((await post("content", { offer }, cookie)).status, 403);
    });
}

test("private sandbox mailbox, one-use proof, fresh browser recovery and receipt without email in URLs", async t => {
    const { post, calls, mailbox, sessions } = await harness(t, { sales: false });
    sessions.set("cs_test_workbook", fixture());
    assert.equal((await post("start", start)).status, 403);
    assert.deepEqual(await (await post("recover", buyer)).json(), {});
    assert.equal((await post("recover", buyer)).status, 429);
    const [message] = await readdir(mailbox);
    assert.equal((await stat(join(mailbox, message))).mode & 0o777, 0o600);
    const proof = JSON.parse(await readFile(join(mailbox, message)));
    assert.match(proof.code, /^\d{6}$/);
    assert.equal((await post("verify", { ...proof, offer: "teacher" })).status, 403);
    assert.equal((await post("verify", { ...proof, email: "other@example.invalid" })).status, 403);
    assert.equal((await post("verify", { ...proof, code: "000000" })).status, 403);
    assert.equal(calls.length, 0);
    const verified = await post("verify", proof);
    assert.deepEqual(await verified.json(), { paid: true, receipt });
    assert.equal(calls.length, 3);
    assert.equal(JSON.stringify(calls).includes(email), false);
    assert.equal((await post("verify", proof)).status, 403);
    assert.equal((await post("file", undefined, cookieOf(verified))).status, 200);
});

test("recovery limits attempts and expires codes after ten minutes", async () => {
    let time = 0;
    let code;
    const challenges = recovery(async (_email, _offer, value) => { code = value; }, () => time);
    await challenges.issue(email, "teacher");
    for (let i = 0; i < 5; i++) assert.equal(challenges.consume(email, "teacher", "000000"), false);
    assert.equal(challenges.consume(email, "teacher", code), false);
    time += 60000;
    assert.equal(await challenges.issue(email, "teacher"), true);
    time += 600000;
    assert.equal(challenges.consume(email, "teacher", code), false);
});

test("store proof has no browser CORS, is verified per asset and cannot request the teacher edition", async t => {
    const { post, calls, proofs } = await harness(t);
    const native = body => post("native", body, "", null);
    const request = { platform: "ios", proof: "valid", asset: "content" };
    assert.equal((await post("native", request)).status, 403);
    assert.equal((await native({ ...request, offer: "teacher" })).status, 400);
    assert.equal((await native({ ...request, proof: "invalid" })).status, 403);
    assert.deepEqual(await (await native(request)).json(), book);
    assert.equal(await (await native({ ...request, platform: "android", asset: "file" })).text(), "%PDF-workbook");
    assert.deepEqual(proofs, ["ios", "ios", "android"]);
    assert.equal(calls.length, 0);
});

test("missing private assets block sales; Stripe and mail failures reveal nothing", async t => {
    const fail = async () => { throw new Error("provider detail"); };
    const { post, calls, directory } = await harness(t, { send: fail });
    await writeFile(join(directory, "workbook.json"), "{}");
    assert.equal((await post("start", start)).status, 503);
    assert.equal(calls.length, 0);
    assert.deepEqual(await (await post("recover", buyer)).json(), {});
    const outage = await harness(t, { request: fail });
    const result = await outage.post("start", start);
    assert.equal(result.status, 503);
    assert.deepEqual(await result.json(), {});
});

test("mode, identity, managed checkout, amount and product are all required", () => {
    for (const change of [{ livemode: true }, { mode: "subscription" }, { managed_payments: null }, { metadata: {} },
        { amount_total: 199 }, { currency: "usd" }, { line_items: fixture("teacher").line_items }, { line_items: null },
        { payment_intent: null }, { payment_intent: fixture("teacher").payment_intent }]) {
        assert.equal(entitlement({ ...fixture(), ...change }, "workbook", false).paid, false);
    }
    const unsafe = fixture();
    unsafe.payment_intent.latest_charge.receipt_url = "https://other.invalid/";
    assert.deepEqual(entitlement(unsafe, "workbook", false), { paid: true });
});

test("live checkout requires separate owner activation and production configuration", async t => {
    assert.deepEqual(configuration({}), {});
    assert.throws(() => configuration({ SHOP_MODE: "sandbox", WEB_ORIGIN: "https://shop.invalid" }));
    const env = {
        SHOP_MODE: "live", WEB_ORIGIN: "https://site.invalid", SHOP_COOKIE_KEY: "ab".repeat(32),
        SHOP_BLOB_CONTAINER: "https://storage.blob.core.windows.net/private", STRIPE_SECRET_KEY: "rk_live_example",
        RESEND_API_KEY: "example", SHOP_MAIL_FROM: "mail@example.invalid",
    };
    const nativeOnly = configuration({ SHOP_MODE: "native", SHOP_BLOB_CONTAINER: env.SHOP_BLOB_CONTAINER });
    assert.deepEqual(Object.keys(nativeOnly), ["assets"]);
    assert.equal(configuration(env).sales, false);
    assert.equal(configuration({ ...env, SHOP_LIVE_CHECKOUT: "owner-approved" }).sales, true);
    assert.throws(() => configuration({ ...env, STRIPE_SECRET_KEY: "sk_test_example" }));
    assert.throws(() => configuration({ ...env, WEB_ORIGIN: origin }));
    assert.throws(() => configuration({ ...env, SHOP_COOKIE_KEY: undefined }));
    assert.throws(() => configuration({ ...env, SHOP_BLOB_CONTAINER: "https://storage.invalid/" }));
    const session = { ...fixture(), livemode: true, id: "cs_live_example", status: "open", url: "https://checkout.stripe.com/c/pay/example" };
    const { post } = await harness(t, { live: true, request: async () => session });
    const started = await post("start", start);
    assert.match(started.headers.get("set-cookie"), /^__Host-lid-workbook=.+; Secure; Path=\/; HttpOnly; SameSite=Lax/);
});

test("Azure delivery uses managed identity, private filenames and no signed file URLs", async t => {
    const base = "https://storage.blob.core.windows.net/private";
    const read = privateAssets({ SHOP_BLOB_CONTAINER: base, IDENTITY_ENDPOINT: "http://identity.invalid/token", IDENTITY_HEADER: "test" });
    const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(options.redirect, "error");
        if (url instanceof URL) {
            assert.equal(url.searchParams.get("resource"), "https://storage.azure.com/");
            assert.equal(options.headers["X-IDENTITY-HEADER"], "test");
            return Response.json({ access_token: "temporary" });
        }
        assert.equal(url, `${base}/teacher.pdf`);
        assert.equal(options.headers.Authorization, "Bearer temporary");
        return new Response("%PDF-teacher");
    });
    assert.equal(String(await read("teacher", "file")), "%PDF-teacher");
    await assert.rejects(read("teacher", "content"));
    assert.equal(fetchMock.mock.callCount(), 2);
});
