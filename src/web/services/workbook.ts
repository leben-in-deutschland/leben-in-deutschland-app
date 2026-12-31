import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import type { Workbook } from "@/components/workbook/study";

export type Offer = "workbook" | "teacher";
type Status = { paid: boolean; receipt?: string; price?: string; available?: boolean };
type Ownership = {
    state: "purchased" | "pending" | "missing" | "cancelled" | "unavailable" | "failed";
    proof?: string;
};
interface WorkbookStore {
    getProduct(): Promise<{ available: boolean; price?: string }>;
    purchase(): Promise<Ownership>;
    current(): Promise<Ownership>;
    restore(): Promise<Ownership>;
    finish(options: { proof: string }): Promise<{ ok: boolean }>;
    savePdf(options: { base64: string }): Promise<{ ok: boolean }>;
}

export const native = () => Capacitor.isNativePlatform();
const loopback = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

function endpoint(): string | null {
    if (typeof window === "undefined") return null;
    const sandbox = process.env.NEXT_PUBLIC_WORKBOOK_MODE === "sandbox" &&
        process.env.NODE_ENV === "development" && loopback(window.location.hostname);
    if (!sandbox && process.env.NEXT_PUBLIC_WORKBOOK_MODE !== "live") return null;
    try {
        const base = new URL(process.env.NEXT_PUBLIC_WORKBOOK_API || (sandbox ? window.location.origin : ""));
        if (base.username || base.password || base.search || base.hash || base.pathname !== "/") return null;
        if (sandbox ? !loopback(base.hostname) || !["http:", "https:"].includes(base.protocol) : base.protocol !== "https:") return null;
        return `${base.origin}/api/material`;
    } catch {
        return null;
    }
}

export function enabled(): boolean {
    return endpoint() !== null;
}

let plugin: WorkbookStore | undefined;
function store(): WorkbookStore {
    if (!enabled() || !native() || !["android", "ios"].includes(Capacitor.getPlatform()) || !Capacitor.isPluginAvailable("WorkbookStore")) {
        throw new Error("Workbook store unavailable");
    }
    return plugin ??= registerPlugin<WorkbookStore>("WorkbookStore");
}

// Only the two verified assets belong here. No cookies, proofs, receipts, email or
// study progress. Wait for transaction completion, not just the put request.
type Asset = "content" | "file";
const revision = { workbook: 0, teacher: 0 };
const key = (offer: Offer, asset: Asset | "unfinished") => `${process.env.NEXT_PUBLIC_WORKBOOK_MODE}:${Capacitor.getPlatform()}:${offer}:${asset}`;

function cache<T>(mode: IDBTransactionMode, action: (assets: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open("lid:workbook:private", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("assets");
        open.onerror = open.onblocked = () => reject(new Error("Private storage unavailable"));
        open.onsuccess = () => {
            const db = open.result;
            try {
                const tx = db.transaction("assets", mode);
                const request = action(tx.objectStore("assets"));
                tx.oncomplete = () => resolve(request.result);
                tx.onabort = () => reject(new Error("Private storage failed"));
            } catch (error) {
                reject(error);
            } finally {
                db.close();
            }
        };
    });
}

function cached(offer: Offer, asset: Asset): Promise<unknown> {
    return cache("readonly", assets => assets.get(key(offer, asset))).catch(() => undefined);
}

async function hasCopy(offer: Offer): Promise<boolean> {
    const exists = (asset: Asset) => cache("readonly", assets => assets.count(key(offer, asset))).catch(() => 0);
    return !!((offer === "workbook" && await exists("content")) || await exists("file"));
}

async function forget(offer: Offer) {
    revision[offer]++;
    await cache("readwrite", assets => {
        assets.delete(key(offer, "content"));
        assets.delete(key(offer, "unfinished"));
        return assets.delete(key(offer, "file"));
    }).catch(() => undefined);
}

async function persist(offer: Offer, asset: Asset, data: Workbook | string | ArrayBuffer, version: number) {
    // A refund/missing ownership can arrive while an earlier download is in flight.
    if (version !== revision[offer]) throw new Error("Ownership changed");
    await cache("readwrite", assets => {
        if (native() && asset === "content") assets.put(true, key(offer, "unfinished"));
        return assets.put(data, key(offer, asset));
    }).catch(error => {
        // Do not acknowledge a new native purchase without a durable workbook.
        // A browser with storage disabled can still open/export the online copy.
        if (native() && asset === "content") throw error;
    });
    if (version !== revision[offer]) throw new Error("Ownership changed");
}

const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const lines = (items: unknown, size?: number) => Array.isArray(items) && items.length > 0 &&
    (size === undefined || items.length === size) && items.every(text);
function paper(items: unknown, size: number) {
    return Array.isArray(items) && items.length === size && items.every(q => q && Object.keys(q).length === 5 &&
        text(q.prompt) && lines(q.options, 4) && Number.isInteger(q.correct) && q.correct >= 0 && q.correct < 4 && text(q.de) && text(q.en));
}

// Validate the private, non-executable document before caching it or finishing a purchase.
function isBook(value: unknown): value is Workbook {
    const b = value as Partial<Workbook> | null;
    return b?.version === 1 && Object.keys(b).length === 4 && Array.isArray(b.days) && b.days.length === 7 &&
        b.days.every(d => d && Object.keys(d).length === 4 && text(d.title) && lines(d.lesson) && lines(d.exercises, 6) && lines(d.answers, 6)) &&
        !!b.tests && Object.keys(b.tests).length === 2 && paper(b.tests.A, 30) && paper(b.tests.B, 30) &&
        Array.isArray(b.states) && b.states.length === 16 && b.states.every(s => s && Object.keys(s).length === 4 &&
            text(s.code) && text(s.name) && paper(s.A, 3) && paper(s.B, 3)) && new Set(b.states.map(s => s.code)).size === 16;
}

async function web(action: "start" | "status" | "recover" | "verify" | Asset, offer: Offer, fields = {}, timeout = 30000) {
    const base = endpoint();
    if (!base || native()) throw new Error("Browser checkout unavailable");
    const response = await fetch(`${base}/${action}`, {
        method: "POST", credentials: "include", redirect: "error", cache: "no-store", referrerPolicy: "origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offer, ...fields }),
        signal: AbortSignal.timeout(timeout),
    });
    if (response.status !== 200 && !(action === "start" && response.status === 409)) throw new Error("Material unavailable");
    return response;
}

async function download(proof: string, asset: Asset): Promise<unknown> {
    const response = await CapacitorHttp.post({
        url: `${endpoint()}/native`, data: { platform: Capacitor.getPlatform(), proof, asset },
        headers: { "Content-Type": "application/json" }, responseType: asset === "file" ? "arraybuffer" : "json",
        connectTimeout: 10000, readTimeout: 30000, disableRedirects: true,
    });
    if (response.status !== 200) throw new Error("Material unavailable");
    return response.data;
}

async function proofOf(result: Ownership): Promise<string> {
    if (result.state === "missing" && navigator.onLine) await forget("workbook");
    if (result.state !== "purchased" || !text(result.proof)) throw new Error("Purchase not verified");
    return result.proof;
}

async function deliverBook(ownership?: Ownership): Promise<Workbook> {
    const version = revision.workbook;
    const proof = ownership && await proofOf(ownership);
    const raw = proof ? await download(proof, "content") : await (await web("content", "workbook")).json();
    const book: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!isBook(book)) throw new Error("Invalid workbook");
    await persist("workbook", "content", book, version);
    if (proof) {
        if (!(await store().finish({ proof })).ok) throw new Error("Purchase not confirmed");
        await cache("readwrite", assets => assets.delete(key("workbook", "unfinished")));
    }
    return book;
}

async function nativeStatus(copy: boolean): Promise<Status> {
    if (!navigator.onLine && copy) return { paid: true };
    const shop = store();
    const current = await shop.current();
    if (current.state === "missing" && navigator.onLine) await forget("workbook");
    if (current.state === "purchased") {
        // Covers approval while closed and a crash between durable storage and
        // finish. Never reuse the previous proof; retry verification with this one.
        const unfinished = copy && await cache("readonly", assets => assets.get(key("workbook", "unfinished")));
        if (!copy || unfinished) await deliverBook(current);
        return { paid: true };
    }
    if (current.state !== "missing") return { paid: copy, available: false };
    const product = await shop.getProduct();
    return product.available && text(product.price)
        ? { paid: false, available: true, price: product.price }
        : { paid: false, available: false };
}

export async function status(offer: Offer): Promise<Status> {
    if (!enabled() || (native() && offer === "teacher")) return { paid: false, available: false };
    const copy = await hasCopy(offer);
    if (native()) {
        try {
            return await nativeStatus(copy);
        } catch (error) {
            if (copy) return { paid: await hasCopy(offer), available: false };
            throw error;
        }
    }
    if (copy && !navigator.onLine) return { paid: true };
    try {
        const info = await (await web("status", offer, {}, copy ? 3000 : 15000)).json();
        if (info.revoked === true) {
            await forget(offer);
            return { paid: false };
        }
        if (typeof info.paid !== "boolean") throw new Error("Invalid payment status");
        if (info.paid === true && text(info.receipt) && info.receipt.startsWith("https://pay.stripe.com/")) {
            return { paid: true, receipt: info.receipt };
        }
        return { paid: info.paid === true || copy };
    } catch (error) {
        if (copy) return { paid: true };
        throw error;
    }
}

export async function buy(offer: Offer): Promise<"purchased" | "pending" | "cancelled" | "redirect"> {
    if (native()) {
        if (offer !== "workbook") throw new Error("Not available in this store");
        const result = await store().purchase();
        if (result.state === "pending" || result.state === "cancelled") return result.state;
        await deliverBook(result);
        return "purchased";
    }
    const response = await web("start", offer, { accepted: true });
    if (response.status === 409) return "pending";
    const result = await response.json();
    if (result.paid === true) return "purchased";
    if (!text(result.url) || !result.url.startsWith("https://checkout.stripe.com/")) throw new Error("Invalid checkout");
    window.location.assign(result.url);
    return "redirect";
}

export async function restore(): Promise<"purchased" | "pending" | "missing"> {
    const result = await store().restore();
    if (result.state === "pending") return "pending";
    if (result.state === "missing") {
        if (navigator.onLine) await forget("workbook");
        return "missing";
    }
    await deliverBook(result);
    return "purchased";
}

export async function recover(offer: Offer, email: string): Promise<void> {
    await web("recover", offer, { email });
}

export async function verify(offer: Offer, email: string, code: string): Promise<void> {
    const result = await (await web("verify", offer, { email, code })).json();
    if (result.paid !== true) throw new Error("Verification failed");
}

export async function loadBook(): Promise<Workbook> {
    const book = await cached("workbook", "content");
    if (isBook(book)) return book;
    return deliverBook(native() ? await store().current() : undefined);
}

const maxPdf = 32 * 1024 * 1024;
function pdfBytes(data: unknown): data is ArrayBuffer {
    return data instanceof ArrayBuffer && data.byteLength >= 5 && data.byteLength <= maxPdf &&
        String.fromCharCode(...new Uint8Array(data, 0, 5)) === "%PDF-";
}

export async function savePdf(offer: Offer): Promise<void> {
    const version = revision[offer];
    const copy = await cached(offer, "file");
    if (native()) {
        if (offer !== "workbook") throw new Error("Not available in this store");
        const shop = store();
        // The native HTTP bridges encode arraybuffer responses as base64. Android wraps lines.
        const raw = copy ?? await download(await proofOf(await shop.current()), "file");
        const base64 = typeof raw === "string" ? raw.replace(/\s/g, "") : "";
        if (base64.length > 4 * Math.ceil(maxPdf / 3) || !atob(base64.slice(0, 8)).startsWith("%PDF-")) throw new Error("Invalid PDF");
        if (!copy) await persist(offer, "file", base64, version);
        if (!(await shop.savePdf({ base64 })).ok) throw new Error("PDF not saved");
        return;
    }
    const bytes = copy ?? await (await web("file", offer)).arrayBuffer();
    if (!pdfBytes(bytes)) throw new Error("Invalid PDF");
    if (!copy) await persist(offer, "file", bytes, version);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `${offer}.pdf`;
        link.click();
    } finally {
        URL.revokeObjectURL(url);
    }
}
