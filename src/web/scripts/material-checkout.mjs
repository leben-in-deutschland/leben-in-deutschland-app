// Local sandbox only. Neither this module nor the private files belong in the static export.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const run = promisify(execFile);
export const offers = {
    workbook: { product: 'lid_deutsch_workbook_v1', cents: 499, file: 'workbook.pdf' },
    teacher: { product: 'lid_deutsch_teacher_v1', cents: 3900, file: 'teacher.pdf' },
    small: { product: 'lid_tip_small_v1', cents: 199 },
    medium: { product: 'lid_tip_medium_v1', cents: 499 },
    large: { product: 'lid_tip_large_v1', cents: 999 },
};

// Use Stripe's sandbox CLI profile, not credentials supplied by the page or the shell.
async function stripe(method, path, ...args) {
    if (process.env.STRIPE_API_KEY) throw new Error('Remove the API key override; use the sandbox profile.');
    const { stdout } = await run('stripe', [method, `/v1/${path}`, '--project-name', 'lid-test', '--color', 'off', ...args], { timeout: 20000 });
    const object = JSON.parse(stdout);
    if (object.livemode !== false) throw new Error('Expected a sandbox object');
    return object;
}

export async function catalogue() {
    const prices = {};
    await Promise.all(Object.entries(offers).map(async ([key, offer]) => {
        const product = await stripe('get', `products/${offer.product}`, '-e', 'default_price');
        const price = product.default_price;
        if (!product.active || !price?.active || price.livemode !== false || price.product !== offer.product ||
            price.type !== 'one_time' || price.currency !== 'eur' || price.unit_amount !== offer.cents) {
            throw new Error(`Check sandbox product and price: ${key}`);
        }
        prices[key] = price.id;
    }));
    return prices;
}

export function paid(session, offer, priceId) {
    const items = session.line_items;
    const item = items?.data?.[0];
    const intent = session.payment_intent;
    const charge = intent?.latest_charge;
    return session.livemode === false && session.mode === 'payment' && session.status === 'complete' &&
        session.payment_status === 'paid' && session.currency === 'eur' && session.amount_total === offer.cents &&
        items?.has_more === false && items.data?.length === 1 && item?.quantity === 1 &&
        item.price?.id === priceId && item.price?.product === offer.product &&
        intent?.status === 'succeeded' && charge?.paid === true && charge.amount_refunded === 0 && charge.disputed === false;
}

async function pdf(directory, file) {
    const bytes = await readFile(join(directory, file));
    if (bytes.toString('ascii', 0, 5) !== '%PDF-') throw new Error('Missing PDF');
    return bytes;
}

// Returning from Checkout is not proof of payment. Set a per-edition HttpOnly
// cookie *before* leaving and re-check Stripe on every download, even after restart.
export function checkout({ origin, prices, directory, request = stripe }) {
    return async (req, res) => {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const reply = (code, data) => {
            res.writeHead(code, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(data));
        };
        const url = new URL(req.url, origin);
        const key = url.searchParams.get('offer');
        if (req.headers.host !== new URL(origin).host || url.origin !== origin || !Object.hasOwn(offers, key)) return reply(404, {});
        const offer = offers[key];
        const cookie = `lid-test-${key}=`;
        const id = req.headers.cookie?.split(/;\s*/).find(part => part.startsWith(cookie))?.slice(cookie.length);
        const action = url.pathname;
        const start = action === '/api/material/start' && req.method === 'POST' && req.headers.origin === origin;
        const download = action === '/api/material/file' && req.method === 'GET' && offer.file;
        const status = action === '/api/material/status' && req.method === 'GET';
        if (!start && !download && !status) return reply(403, {});
        try {
            let session;
            if (id && /^cs_test_[A-Za-z0-9]+$/.test(id)) {
                session = await request('get', `checkout/sessions/${id}`, '-e', 'line_items', '-e', 'payment_intent.latest_charge');
            }
            const verified = !!session && paid(session, offer, prices[key]);
            if (status) return reply(200, { paid: verified });
            if (download) {
                if (!verified) return reply(403, {});
                const bytes = await pdf(directory, offer.file);
                res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${offer.file}"` });
                return res.end(bytes);
            }
            if (offer.file) {
                if (verified) return reply(200, { paid: true });
                if (session?.status === 'complete' && session.payment_status !== 'paid') return reply(409, {});
                await pdf(directory, offer.file);
            }
            // Resume an open session after cancellation instead of replacing its recovery cookie.
            if (session?.status !== 'open' || session.line_items?.data?.[0]?.price?.id !== prices[key]) {
                const fields = [
                    'mode=payment', 'payment_method_types[]=card', `line_items[0][price]=${prices[key]}`, 'line_items[0][quantity]=1',
                    `success_url=${origin}/?checkout=${key}#material`, `cancel_url=${origin}/?checkout=cancel#material`,
                ];
                session = await request('post', 'checkout/sessions', '--confirm', ...fields.flatMap(field => ['-d', field]));
            }
            if (session.livemode !== false || session.amount_total !== offer.cents || session.currency !== 'eur' ||
                !/^cs_test_[A-Za-z0-9]+$/.test(session.id) || new URL(session.url).origin !== 'https://checkout.stripe.com') return reply(502, {});
            res.setHeader('Set-Cookie', `${cookie}${session.id}; Path=/api/material; HttpOnly; SameSite=Lax; Max-Age=2592000`);
            return reply(200, { url: session.url });
        } catch {
            // Stripe errors may contain transaction details. Never send or log them.
            return reply(503, {});
        }
    };
}
