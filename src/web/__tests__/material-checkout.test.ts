// @vitest-environment node
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkout, offers, paid } from "../scripts/material-checkout.mjs";

const origin = "http://127.0.0.1:3918";
const prices = { workbook: "workbook-price", medium: "tip-price" };
const receipt = {
    id: "cs_test_example", livemode: false, mode: "payment", status: "complete", payment_status: "paid",
    currency: "eur", amount_total: 499,
    line_items: { has_more: false, data: [{ quantity: 1, price: { id: prices.workbook, product: offers.workbook.product } }] },
    payment_intent: { status: "succeeded", latest_charge: { paid: true, amount_refunded: 0, disputed: false } },
};

describe("material checkout: private test editions", () => {
    let directory: string;
    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), "lid-material-"));
        await writeFile(join(directory, "workbook.pdf"), "%PDF-workbook");
    });
    afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

    const request = vi.fn();
    beforeEach(() => { request.mockReset(); });
    async function call(action: string, offer: string, cookie = "") {
        const headers: Record<string, string> = {};
        const writeHead = vi.fn();
        const end = vi.fn();
        await checkout({ origin, prices, directory, request })({
            url: `/api/material/${action}?offer=${offer}`,
            method: action === "start" ? "POST" : "GET",
            headers: { host: new URL(origin).host, origin, cookie },
        }, { setHeader: (key: string, value: string) => { headers[key] = value; }, writeHead, end });
        return { status: writeHead.mock.calls[0][0], body: end.mock.calls[0][0], headers };
    }

    it("restores on a fresh request after missing the return; never charges twice", async () => {
        request.mockResolvedValueOnce({ ...receipt, status: "open", url: "https://checkout.stripe.com/example" });
        const first = await call("start", "workbook");
        expect(first.status).toBe(200);
        const cookie = first.headers["Set-Cookie"].split(";")[0];
        expect(cookie).toBe("lid-test-workbook=cs_test_example");
        expect(first.headers["Set-Cookie"]).toContain("HttpOnly");
        request.mockResolvedValue(receipt);
        expect(JSON.parse((await call("status", "workbook", cookie)).body)).toEqual({ paid: true });
        expect((await call("file", "workbook", cookie)).body.toString()).toBe("%PDF-workbook");
        expect(JSON.parse((await call("start", "workbook", cookie)).body)).toEqual({ paid: true });
        expect(request.mock.calls.map(args => args[0])).toEqual(["post", "get", "get", "get"]);
    });

    it("keeps a same-price tip separate, even after a successful payment", async () => {
        const tip = { ...receipt, line_items: { has_more: false, data: [{ quantity: 1, price: { id: prices.medium, product: offers.medium.product } }] } };
        expect(paid(tip, offers.medium, prices.medium)).toBe(true);
        expect(paid(tip, offers.workbook, prices.workbook)).toBe(false);
        request.mockResolvedValue(tip);
        expect((await call("file", "workbook", "lid-test-workbook=cs_test_example")).status).toBe(403);
        expect((await call("file", "medium", "lid-test-medium=cs_test_example")).status).toBe(403);
    });

    it("does not open checkout for a missing edition or deliver without proof", async () => {
        expect((await call("start", "teacher")).status).toBe(503);
        expect((await call("file", "workbook")).status).toBe(403);
        expect(request).not.toHaveBeenCalled();
    });

    it.each([
        { livemode: true }, { status: "open" }, { payment_status: "unpaid" }, { amount_total: 199 },
        { currency: "usd" }, { line_items: undefined }, { payment_intent: undefined },
        ...[{ amount_refunded: 499 }, { disputed: true }].map(change => ({
            payment_intent: { status: "succeeded", latest_charge: { ...receipt.payment_intent.latest_charge, ...change } },
        })),
    ])("refuses an ineligible receipt: %o", change => {
        expect(paid({ ...receipt, ...change }, offers.workbook, prices.workbook)).toBe(false);
    });
});
