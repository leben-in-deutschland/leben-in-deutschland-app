// Only fixed, one-time Managed Payments products. No tips, studies or client prices.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const version = "2026-12-16.endive";
const path = "/v1/checkout/sessions";
export const offers = {
    workbook: { product: "lid_deutsch_workbook_v1", cents: 499 },
    teacher: { product: "lid_deutsch_teacher_v1", cents: 3900 },
};

export async function sandboxRequest(method, endpoint, fields) {
    if (process.env.STRIPE_API_KEY || process.env.STRIPE_SECRET_KEY) throw new Error("Use only the sandbox profile");
    const args = [method.toLowerCase(), endpoint, "--project-name", "lid-test", "--color", "off", "--stripe-version", version];
    for (const [name, value] of Object.entries(fields)) args.push("-d", `${name}=${value}`);
    const { stdout } = await run("stripe", args, { timeout: 20000, maxBuffer: 2_000_000 });
    return JSON.parse(stdout);
}

export function liveRequest(key) {
    if (!/^(sk|rk)_live_[A-Za-z0-9]+$/.test(key)) throw new Error("Live Stripe key required");
    return async (method, endpoint, fields) => {
        const data = new URLSearchParams(fields);
        const reply = await fetch(`https://api.stripe.com${endpoint}${method === "GET" ? `?${data}` : ""}`, {
            method, headers: { Authorization: `Bearer ${key}`, "Stripe-Version": version },
            body: method === "POST" ? data : undefined,
            redirect: "error", signal: AbortSignal.timeout(12000),
        });
        if (!reply.ok) throw new Error("Stripe unavailable");
        return reply.json();
    };
}

function matches(session, offer, live) {
    const { product, cents } = offers[offer];
    const item = session.line_items?.data?.[0];
    return session.livemode === live && session.mode === "payment" && session.managed_payments?.enabled === true &&
        session.metadata?.lid_edition === offer && session.metadata?.lid_consent === "v1" &&
        session.currency === "eur" && session.amount_total === cents && session.line_items?.has_more === false &&
        session.line_items.data?.length === 1 && item?.quantity === 1 && item.price?.product === product &&
        item.price.type === "one_time" && item.price.tax_behavior === "inclusive" &&
        item.price.currency === "eur" && item.price.unit_amount === cents;
}

export function entitlement(session, offer, live) {
    const intent = session?.payment_intent;
    const charge = intent?.latest_charge;
    if (!session || !matches(session, offer, live) || session.status !== "complete" ||
        session.payment_status !== "paid" || intent?.status !== "succeeded" ||
        intent.currency !== "eur" || intent.amount_received !== offers[offer].cents ||
        charge?.paid !== true || charge.captured !== true) return { paid: false };
    if (charge.disputed === true || charge.refunded === true || charge.amount_refunded > 0) {
        return { paid: false, revoked: true };
    }
    if (charge.disputed !== false || charge.refunded !== false || charge.amount_refunded !== 0) return { paid: false };
    const receipt = charge.receipt_url;
    return /^https:\/\/pay\.stripe\.com\//.test(receipt) ? { paid: true, receipt } : { paid: true };
}

export function checkout({ live, origin, request }) {
    const valid = id => (live ? /^cs_live_[A-Za-z0-9]+$/ : /^cs_test_[A-Za-z0-9]+$/).test(id);

    async function read(id) {
        if (!valid(id)) return null;
        const session = await request("GET", `${path}/${id}`, {
            "expand[0]": "line_items", "expand[1]": "payment_intent.latest_charge",
        });
        if (session.id !== id || session.livemode !== live) throw new Error("Unexpected session");
        return session;
    }

    async function start(offer, previous) {
        const { product, cents } = offers[offer];
        const session = previous?.status === "open" && matches(previous, offer, live) ? previous :
            await request("POST", path, {
                mode: "payment", "managed_payments[enabled]": "true", "expand[0]": "line_items",
                "line_items[0][price_data][product]": product, "line_items[0][quantity]": "1",
                "line_items[0][price_data][currency]": "eur", "line_items[0][price_data][unit_amount]": String(cents),
                "line_items[0][price_data][tax_behavior]": "inclusive",
                "metadata[lid_edition]": offer, "metadata[lid_consent]": "v1",
                success_url: `${origin}/workbook?result=success&offer=${offer}`,
                cancel_url: `${origin}/workbook?result=cancel&offer=${offer}`,
            });
        if (!valid(session.id) || session.status !== "open" || !matches(session, offer, live) ||
            !/^https:\/\/checkout\.stripe\.com\//.test(session.url)) throw new Error("Invalid checkout");
        return session;
    }

    // After mailbox proof only. Page newest-first without putting email into
    // query strings, CLI arguments, or a second permanent customer database.
    async function restore(offer, email) {
        const fields = { status: "complete", limit: "50" };
        const belongs = session => session?.metadata?.lid_edition === offer &&
            session.customer_details?.email?.trim().toLowerCase() === email;
        for (;;) {
            const page = await request("GET", path, fields);
            for (const candidate of page.data) {
                if (!belongs(candidate)) continue;
                const session = await read(candidate.id);
                if (belongs(session) && entitlement(session, offer, live).paid) return session;
            }
            if (!page.has_more) return null;
            const cursor = page.data.at(-1)?.id;
            if (!valid(cursor) || cursor === fields.starting_after) throw new Error("Invalid cursor");
            fields.starting_after = cursor;
        }
    }

    return { read, start, restore };
}
