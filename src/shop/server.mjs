import { createServer } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { checkout, entitlement, liveRequest, offers, sandboxRequest } from "./stripe.mjs";
import { privateAssets } from "./private.mjs";
import { mailbox, recovery } from "./recovery.mjs";
import { verifyNative } from "./native.mjs";

const localOrigin = "http://127.0.0.1:3918";
const routes = {
    status: ["offer"], start: ["offer", "accepted"], recover: ["offer", "email"], verify: ["offer", "email", "code"],
    file: ["offer"], content: ["offer"], native: ["platform", "proof", "asset"],
};

async function payload(req, allowed) {
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") return;
    let size = 0;
    const parts = [];
    for await (const chunk of req) {
        size += chunk.length;
        if (size > 20480) return;
        parts.push(chunk);
    }
    try {
        const data = JSON.parse(Buffer.concat(parts));
        if (data && typeof data === "object" && !Array.isArray(data) && Object.keys(data).every(k => allowed.includes(k))) return data;
    } catch { /* No request bodies or provider errors in logs. */ }
}

// A session id in a checkout URL is not itself a delivery credential.
function cookieFor(offer, live, key) {
    const name = `${live ? "__Host-" : ""}lid-${offer}=`;
    const sign = value => createHmac("sha256", key).update(name + value).digest("base64url");
    return {
        issue(id) {
            const value = `${id}.${Date.now() + 2592000000}`;
            const flags = live ? "Secure; Path=/" : "Path=/api/material";
            return `${name}${value}.${sign(value)}; ${flags}; HttpOnly; SameSite=Lax; Max-Age=2592000`;
        },
        read(header) {
            const token = header?.split(/;\s*/).find(c => c.startsWith(name))?.slice(name.length);
            const [id, expires, mac, extra] = token?.split(".") ?? [];
            if (!mac || extra !== undefined || !(Number(expires) > Date.now())) return;
            const expected = Buffer.from(sign(`${id}.${expires}`));
            const received = Buffer.from(mac);
            if (expected.length === received.length && timingSafeEqual(expected, received)) return id;
        },
    };
}

export function configuration(env) {
    if (!env.SHOP_MODE || env.SHOP_MODE === "off") return {};
    if (env.SHOP_MODE === "native") return { assets: privateAssets(env) };
    const live = env.SHOP_MODE === "live";
    if (!live && env.SHOP_MODE !== "sandbox") throw new Error("Invalid shop mode");
    const origin = env.WEB_ORIGIN || localOrigin;
    const url = new URL(origin);
    if (url.origin !== origin || (live ? url.protocol !== "https:" : !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))) {
        throw new Error("Expected an explicit web origin");
    }
    if (live && !/^[0-9a-f]{64}$/i.test(env.SHOP_COOKIE_KEY)) throw new Error("Persistent cookie key required");
    return {
        live, origin, sales: !live || env.SHOP_LIVE_CHECKOUT === "owner-approved",
        key: live ? Buffer.from(env.SHOP_COOKIE_KEY, "hex") : randomBytes(32),
        request: live ? liveRequest(env.STRIPE_SECRET_KEY) : sandboxRequest,
        assets: privateAssets(env), send: mailbox(env),
    };
}

export function shop(config) {
    const { origin, live, key, sales, assets, verify = verifyNative } = config;
    const stripe = checkout(config);
    const codes = recovery(config.send);
    return createServer(async (req, res) => {
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Vary", "Origin");
        const reply = (status, data = {}) => {
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(data));
        };
        const deliver = async (offer, asset) => {
            if (asset === "content" && offer !== "workbook") return reply(403);
            const bytes = await assets(offer, asset);
            if (asset === "file") {
                res.setHeader("Content-Disposition", `attachment; filename="${offer}.pdf"`);
                res.setHeader("Content-Type", "application/pdf");
            } else {
                res.setHeader("Content-Type", "application/json");
            }
            res.end(bytes);
        };
        try {
            if (req.url === "/health" && req.method === "GET") return reply(200, { ok: true });
            const action = /^\/api\/material\/([a-z]+)$/.exec(req.url)?.[1];
            if (!Object.hasOwn(routes, action)) return reply(404);
            const native = action === "native";
            if (native ? req.headers.origin !== undefined : !origin || req.headers.origin !== origin) return reply(403);
            if (!native) {
                res.setHeader("Access-Control-Allow-Origin", origin);
                res.setHeader("Access-Control-Allow-Credentials", "true");
                res.setHeader("Access-Control-Allow-Headers", "Content-Type");
                res.setHeader("Access-Control-Allow-Methods", "POST");
                if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
            }
            if (req.method !== "POST") return reply(405);
            const body = await payload(req, routes[action]);
            if (!body) return reply(400);
            if (native) {
                const { platform, proof, asset } = body;
                if (!assets || !["ios", "android"].includes(platform) || !["file", "content"].includes(asset) ||
                    typeof proof !== "string" || !proof) return reply(400);
                if (!await verify(platform, proof)) return reply(403);
                return await deliver("workbook", asset);
            }

            const { offer } = body;
            if (typeof offer !== "string" || !Object.hasOwn(offers, offer)) return reply(400);
            const cookie = cookieFor(offer, live, key);
            if (action === "recover" || action === "verify") {
                const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
                if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return reply(400);
                if (action === "recover") return reply(await codes.issue(email, offer) ? 200 : 429);
                if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code) || !codes.consume(email, offer, body.code)) return reply(403);
                const restored = await stripe.restore(offer, email);
                if (!restored) return reply(403);
                res.setHeader("Set-Cookie", cookie.issue(restored.id));
                return reply(200, entitlement(restored, offer, live));
            }
            if (action === "start" && body.accepted !== true) return reply(400);
            const session = await stripe.read(cookie.read(req.headers.cookie));
            const status = entitlement(session, offer, live);
            if (action === "status") return reply(200, status);
            if (action === "start") {
                if (status.paid) return reply(200, { paid: true });
                if (!sales) return reply(403);
                if (session?.status === "complete" && !status.revoked) return reply(409);
                // Never sell a product with missing delivery files.
                await assets(offer, "file");
                if (offer === "workbook") await assets(offer, "content");
                const next = await stripe.start(offer, session);
                res.setHeader("Set-Cookie", cookie.issue(next.id));
                return reply(200, { url: next.url });
            }
            if (!status.paid) return reply(403);
            return await deliver(offer, action);
        } catch {
            // Provider details may contain private transaction or identity data.
            return reply(503);
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const config = configuration(process.env);
        const local = process.env.SHOP_MODE === "sandbox";
        shop(config).listen(Number(process.env.PORT || (local ? 3920 : 8080)), local ? "127.0.0.1" : "0.0.0.0");
    } catch {
        console.error("Invalid shop configuration; refusing to start.");
        process.exitCode = 1;
    }
}
