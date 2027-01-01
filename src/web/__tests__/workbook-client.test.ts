import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workbook } from "@/components/workbook/study";
import { buy, enabled, loadBook, native, recover, restore, savePdf, status, verify } from "@/services/workbook";

const mocks = vi.hoisted(() => ({
    platform: "web", available: true, post: vi.fn(), fetch: vi.fn(),
    store: {
        current: vi.fn(), getProduct: vi.fn(), purchase: vi.fn(), restore: vi.fn(), finish: vi.fn(), savePdf: vi.fn(),
    },
}));
vi.mock("@capacitor/core", () => ({
    Capacitor: {
        isNativePlatform: () => mocks.platform !== "web",
        getPlatform: () => mocks.platform,
        isPluginAvailable: (name: string) => name === "WorkbookStore" && mocks.available,
    },
    registerPlugin: (name: string) => name === "WorkbookStore" ? mocks.store : undefined,
    CapacitorHttp: { post: mocks.post },
}));

// No paid assets. Exercise the real document validator with a structural fixture.
function book(): Workbook {
    const lines = (size: number) => Array.from({ length: size }, () => "fixture");
    const paper = (size: number) => lines(size).map(prompt => ({ prompt, options: lines(4), de: prompt, en: prompt, correct: 1 }));
    return {
        version: 1, days: lines(7).map(title => ({ title, lesson: lines(1), exercises: lines(6), answers: lines(6) })),
        states: lines(16).map((name, i) => ({ name, code: String(i), A: paper(3), B: paper(3) })),
        tests: { A: paper(30), B: paper(30) },
    };
}

// jsdom has no IndexedDB. Model its asynchronous open/transaction lifecycle and
// make persisted rows observable separately from the mocked network and store.
const rows = new Map<string, unknown>();
function database() {
    const assets = {
        get: (key: string) => ({ result: rows.get(key) }),
        count: (key: string) => ({ result: Number(rows.has(key)) }),
        delete: (key: string) => ({ result: rows.delete(key) }),
        put: (value: unknown, key: string) => ({ result: rows.set(key, value) }),
    };
    return {
        open() {
            const db = {
                close: vi.fn(),
                transaction() {
                    const tx = { objectStore: () => assets, oncomplete: () => {} };
                    queueMicrotask(() => tx.oncomplete());
                    return tx;
                },
            };
            const request = { result: db, onsuccess: () => {} };
            queueMicrotask(() => request.onsuccess());
            return request;
        },
    };
}

const api = "https://shop.example.org";
const paid = { state: "purchased", proof: "fresh" };
const reply = (data: unknown, status = 200) => ({ status, json: async () => data, arrayBuffer: async () => data });
const pdf = new Uint8Array([37, 80, 68, 70, 45, 49]).buffer;
const offline = () => vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

beforeEach(() => {
    vi.resetAllMocks();
    rows.clear();
    mocks.platform = "web";
    mocks.available = true;
    mocks.store.finish.mockResolvedValue({ ok: true });
    mocks.store.savePdf.mockResolvedValue({ ok: true });
    vi.stubEnv("NEXT_PUBLIC_WORKBOOK_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_WORKBOOK_API", api);
    vi.stubGlobal("fetch", mocks.fetch);
    vi.stubGlobal("indexedDB", database());
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe("workbook rollout", () => {
    it("requires an explicit HTTPS live API or a development-only loopback sandbox", async () => {
        expect(enabled()).toBe(true);
        for (const address of ["", "http://shop.example.org", "//example.org", "https://user@example.org", "https://example.org/path"]) {
            vi.stubEnv("NEXT_PUBLIC_WORKBOOK_API", address);
            expect(enabled()).toBe(false);
        }
        vi.stubEnv("NEXT_PUBLIC_WORKBOOK_MODE", "sandbox");
        vi.stubEnv("NEXT_PUBLIC_WORKBOOK_API", "http://127.0.0.1:4000");
        vi.stubEnv("NODE_ENV", "production");
        expect(enabled()).toBe(false);
        await expect(buy("teacher")).rejects.toThrow();
        vi.stubEnv("NODE_ENV", "development");
        expect(enabled()).toBe(true);
        vi.stubEnv("NEXT_PUBLIC_WORKBOOK_API", api);
        expect(enabled()).toBe(false);
        vi.stubEnv("NEXT_PUBLIC_WORKBOOK_MODE", "");
        expect(enabled()).toBe(false);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
});

describe("web purchase and recovery", () => {
    it("sends consent only on start and never follows an untrusted checkout URL", async () => {
        mocks.fetch.mockResolvedValueOnce(reply({ paid: true })).mockResolvedValueOnce(reply({}, 409))
            .mockResolvedValueOnce(reply({ url: "https://checkout.stripe.com.example.org/" }));
        expect(await buy("teacher")).toBe("purchased");
        expect(mocks.fetch).toHaveBeenCalledWith(`${api}/api/material/start`, expect.objectContaining({
            method: "POST", credentials: "include", cache: "no-store", redirect: "error",
            body: JSON.stringify({ offer: "teacher", accepted: true }),
        }));
        expect(await buy("workbook")).toBe("pending");
        await expect(buy("teacher")).rejects.toThrow("Invalid checkout");
        await expect(restore()).rejects.toThrow();
        expect(mocks.store.restore).not.toHaveBeenCalled();
    });

    it("keeps recovery details out of URLs and storage and requires successful verification", async () => {
        const email = "learner@example.org";
        mocks.fetch.mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply({ paid: false })).mockResolvedValueOnce(reply({ paid: true }));
        await recover("teacher", email);
        await expect(verify("teacher", email, "123456")).rejects.toThrow();
        await verify("teacher", email, "012345");
        expect(mocks.fetch).toHaveBeenCalledWith(`${api}/api/material/recover`, expect.objectContaining({ body: JSON.stringify({ offer: "teacher", email }) }));
        expect(mocks.fetch).toHaveBeenCalledWith(`${api}/api/material/verify`, expect.objectContaining({ body: JSON.stringify({ offer: "teacher", email, code: "012345" }) }));
        expect(rows.size).toBe(0);
    });

    it("reopens without a cookie, receipt or connection; a confirmed refund removes only this offer", async () => {
        const receipt = "https://pay.stripe.com/receipts/example";
        const copy = book();
        mocks.fetch.mockResolvedValueOnce(reply({ paid: true, receipt })).mockResolvedValueOnce(reply(copy))
            .mockResolvedValueOnce(reply({ paid: false })).mockResolvedValueOnce(reply({}, 503))
            .mockResolvedValueOnce(reply({ paid: false, revoked: true }));
        expect(await status("workbook")).toEqual({ paid: true, receipt });
        await loadBook();
        expect([...rows.values()]).toEqual([copy]);
        rows.set("live:web:teacher:file", pdf);
        expect(await status("workbook")).toEqual({ paid: true });
        expect(await status("workbook")).toEqual({ paid: true });
        expect(await loadBook()).toEqual(copy);
        expect(await status("workbook")).toEqual({ paid: false });
        expect([...rows.values()]).toEqual([pdf]);
        offline();
        expect(await status("teacher")).toEqual({ paid: true });
        expect(mocks.fetch).toHaveBeenCalledTimes(5);
    });

    it("does not let an older delivery repopulate a refunded cache", async () => {
        let complete!: (value: unknown) => void;
        const response = new Promise(resolve => { complete = resolve; });
        mocks.fetch.mockReturnValueOnce(response).mockResolvedValueOnce(reply({ paid: false, revoked: true }));
        const opening = loadBook();
        await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
        await status("workbook");
        complete(reply(book()));
        await expect(opening).rejects.toThrow("Ownership changed");
        expect(rows.size).toBe(0);
    });

    it("rejects non-PDF bodies and exports the teacher edition offline from a temporary blob URL", async () => {
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
        class Downloads extends URL {
            static createObjectURL = vi.fn(() => "blob:example");
            static revokeObjectURL = vi.fn();
        }
        vi.stubGlobal("URL", Downloads);
        mocks.fetch.mockResolvedValueOnce(reply(new ArrayBuffer(8))).mockResolvedValueOnce(reply(pdf));
        await expect(savePdf("teacher")).rejects.toThrow();
        expect(rows.size).toBe(0);
        await savePdf("teacher");
        offline();
        await savePdf("teacher");
        expect(mocks.fetch).toHaveBeenCalledTimes(2);
        expect(click).toHaveBeenCalledTimes(2);
        expect(Downloads.revokeObjectURL).toHaveBeenCalledWith("blob:example");
    });
});

describe("native store and private delivery", () => {
    beforeEach(() => { mocks.platform = "android"; });

    it("never falls back to Stripe or exposes teacher/recovery, even without a plugin", async () => {
        expect(native()).toBe(true);
        await expect(buy("teacher")).rejects.toThrow();
        await expect(savePdf("teacher")).rejects.toThrow();
        await expect(recover("workbook", "reader@example.org")).rejects.toThrow();
        await expect(verify("workbook", "reader@example.org", "123456")).rejects.toThrow();
        mocks.available = false;
        await expect(buy("workbook")).rejects.toThrow();
        expect(mocks.fetch).not.toHaveBeenCalled();
        expect(mocks.store.purchase).not.toHaveBeenCalled();
    });

    it("shows the store price, handles cancelled and pending, then delivers the current approval", async () => {
        mocks.store.current.mockResolvedValueOnce({ state: "missing" }).mockResolvedValueOnce(paid);
        mocks.store.getProduct.mockResolvedValueOnce({ available: true, price: "4,99 €" });
        mocks.store.purchase.mockResolvedValueOnce({ state: "cancelled" }).mockResolvedValueOnce({ state: "pending", proof: "old" });
        expect(await status("workbook")).toEqual({ paid: false, available: true, price: "4,99 €" });
        expect(await buy("workbook")).toBe("cancelled");
        expect(await buy("workbook")).toBe("pending");
        expect(mocks.post).not.toHaveBeenCalled();
        mocks.post.mockResolvedValueOnce({ status: 200, data: book() });
        expect(await status("workbook")).toEqual({ paid: true });
        expect(mocks.post).toHaveBeenCalledWith(expect.objectContaining({
            url: `${api}/api/material/native`, disableRedirects: true, responseType: "json",
            data: { platform: "android", proof: "fresh", asset: "content" },
        }));
        expect(mocks.store.finish).toHaveBeenCalledExactlyOnceWith({ proof: "fresh" });
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("uses the immediate purchase proof, saves before finishing, and reopens without another store query", async () => {
        mocks.platform = "ios";
        const copy = book();
        mocks.store.purchase.mockResolvedValueOnce(paid);
        mocks.post.mockResolvedValueOnce({ status: 200, data: JSON.stringify(copy) });
        mocks.store.finish.mockImplementationOnce(() => {
            expect([...rows.values()]).toContainEqual(copy);
            return { ok: true };
        });
        expect(await buy("workbook")).toBe("purchased");
        expect([...rows.values()]).toEqual([copy]);
        offline();
        expect(await status("workbook")).toEqual({ paid: true });
        expect(await loadBook()).toEqual(copy);
        expect(mocks.store.current).not.toHaveBeenCalled();
        expect(mocks.post).toHaveBeenCalledTimes(1);
    });

    it("does not finish a denied, malformed or unsaved delivery", async () => {
        mocks.store.restore.mockResolvedValue(paid);
        const broken = book();
        broken.tests.A[4].correct = 4;
        mocks.post.mockResolvedValueOnce({ status: 403, data: book() }).mockResolvedValueOnce({ status: 200, data: broken })
            .mockResolvedValueOnce({ status: 200, data: { ...book(), receipt: "never store" } }).mockResolvedValueOnce({ status: 200, data: book() });
        await expect(restore()).rejects.toThrow();
        await expect(restore()).rejects.toThrow();
        await expect(restore()).rejects.toThrow();
        vi.stubGlobal("indexedDB", undefined);
        await expect(restore()).rejects.toThrow();
        expect(mocks.store.finish).not.toHaveBeenCalled();
        expect(rows.size).toBe(0);
    });

    it("retries interrupted finish with fresh proof, not the previously saved transaction", async () => {
        mocks.store.restore.mockResolvedValueOnce(paid);
        mocks.store.finish.mockResolvedValueOnce({ ok: false });
        mocks.post.mockResolvedValue({ status: 200, data: book() });
        await expect(restore()).rejects.toThrow();
        expect(JSON.stringify([...rows])).not.toContain(paid.proof);
        mocks.store.current.mockResolvedValueOnce({ state: "purchased", proof: "updated" });
        expect(await status("workbook")).toEqual({ paid: true });
        expect(mocks.store.finish).toHaveBeenLastCalledWith({ proof: "updated" });
        expect(mocks.post).toHaveBeenCalledTimes(2);
    });

    it("exports the native PDF offline, retains both copies through an outage and purges on confirmed missing", async () => {
        const base64 = btoa("%PDF-1");
        mocks.store.restore.mockResolvedValueOnce(paid).mockResolvedValueOnce({ state: "missing" });
        mocks.store.current.mockResolvedValueOnce(paid).mockResolvedValueOnce({ state: "unavailable" });
        mocks.post.mockResolvedValueOnce({ status: 200, data: book() }).mockResolvedValueOnce({ status: 200, data: `${base64}\n` });
        expect(await restore()).toBe("purchased");
        await savePdf("workbook");
        expect(mocks.post).toHaveBeenLastCalledWith(expect.objectContaining({
            responseType: "arraybuffer", data: { platform: "android", proof: "fresh", asset: "file" },
        }));
        const connection = offline();
        await savePdf("workbook");
        expect(mocks.store.savePdf).toHaveBeenCalledWith({ base64 });
        expect(mocks.post).toHaveBeenCalledTimes(2);
        connection.mockReturnValue(true);
        expect(await status("workbook")).toMatchObject({ paid: true });
        expect(rows.size).toBe(2);
        expect(await restore()).toBe("missing");
        expect(rows.size).toBe(0);
    });
});
