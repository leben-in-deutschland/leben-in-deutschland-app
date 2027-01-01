import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function mailbox(env) {
    if (env.SHOP_MODE === "sandbox") {
        const dir = env.SHOP_MAILBOX_DIR;
        if (!dir) throw new Error("Private sandbox mailbox required");
        return async (email, offer, code) => {
            await mkdir(dir, { recursive: true, mode: 0o700 });
            const info = await lstat(dir);
            if (!info.isDirectory() || info.mode & 0o077) throw new Error("Private mailbox required");
            await writeFile(join(dir, `${randomUUID()}.json`), JSON.stringify({ email, offer, code }), {
                mode: 0o600, flag: "wx",
            });
        };
    }
    if (!env.RESEND_API_KEY || !env.SHOP_MAIL_FROM) throw new Error("Transactional mailbox required");
    return async (email, offer, code) => {
        const reply = await fetch("https://api.resend.com/emails", {
            method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                from: env.SHOP_MAIL_FROM, to: [email], subject: "Deutsch für den Test – dein Zugangscode",
                text: `Dein Code für „Deutsch für den Test“ (${offer === "teacher" ? "Klassenlizenz" : "Einzelausgabe"}) ist ${code}. ` +
                    "Er gilt zehn Minuten. Teile ihn mit niemandem. Wenn du ihn nicht angefordert hast, ignoriere diese Nachricht.",
            }),
            redirect: "error", signal: AbortSignal.timeout(10000),
        });
        if (!reply.ok) throw new Error("Mail unavailable");
    };
}

// Issued before looking up a buyer. A send never discloses whether a purchase exists.
// One process/replica: a restart invalidates challenges, never purchases.
export function recovery(send, now = Date.now) {
    const challenges = new Map();
    async function issue(email, offer) {
        const time = now();
        for (const [address, value] of challenges) {
            if (time >= value.expires) challenges.delete(address);
        }
        const previous = challenges.get(email);
        if ((!previous && challenges.size >= 100) || previous?.next > time) return false;
        const code = String(randomInt(100000, 1000000));
        const challenge = { code, offer, attempts: 5, expires: time + 600000, next: time + 60000 };
        challenges.set(email, challenge);
        const forget = () => {
            if (challenges.get(email) === challenge) challenges.delete(email);
        };
        setTimeout(forget, challenge.expires - time).unref();
        try {
            await send(email, offer, code);
        } catch (error) {
            forget();
            throw error;
        }
        return true;
    }

    function consume(email, offer, code) {
        const entry = challenges.get(email);
        if (!entry || entry.offer !== offer || entry.expires <= now() || entry.attempts < 1) return false;
        entry.attempts--;
        if (!timingSafeEqual(Buffer.from(entry.code), Buffer.from(code))) return false;
        entry.attempts = 0;
        entry.code = null;
        return true;
    }
    return { issue, consume };
}
