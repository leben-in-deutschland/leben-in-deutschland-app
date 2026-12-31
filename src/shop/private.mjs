import { readFile } from "node:fs/promises";
import { join } from "node:path";

// The Container Apps identity only needs Blob Data Reader on this private container.
export function blobReader(env) {
    const base = env.SHOP_BLOB_CONTAINER;
    if (!/^https:\/\/[a-z0-9]{3,24}\.blob\.core\.windows\.net\/[a-z0-9-]{3,63}$/.test(base)) {
        throw new Error("Expected a private Azure Blob container URL, without SAS or trailing slash");
    }
    return async filename => {
        const endpoint = new URL(env.IDENTITY_ENDPOINT);
        endpoint.searchParams.set("resource", "https://storage.azure.com/");
        endpoint.searchParams.set("api-version", "2019-08-01");
        const options = { signal: AbortSignal.timeout(15000), redirect: "error" };
        const identity = await fetch(endpoint, { ...options, headers: { "X-IDENTITY-HEADER": env.IDENTITY_HEADER } });
        if (!identity.ok) throw new Error("Identity unavailable");
        const token = (await identity.json()).access_token;
        if (!token) throw new Error("Identity unavailable");
        const reply = await fetch(`${base}/${filename}`, {
            ...options, headers: { Authorization: `Bearer ${token}`, "x-ms-version": "2023-11-03" },
        });
        if (!reply.ok) throw new Error("Blob unavailable");
        return Buffer.from(await reply.arrayBuffer());
    };
}

export function privateAssets(env) {
    const read = env.SHOP_PRIVATE_DIR && env.SHOP_MODE === "sandbox"
        ? filename => readFile(join(env.SHOP_PRIVATE_DIR, filename)) : blobReader(env);
    return async (offer, asset) => {
        if (asset === "file" && ["teacher", "workbook"].includes(offer)) {
            const pdf = await read(`${offer}.pdf`);
            if (pdf.toString("ascii", 0, 5) === "%PDF-") return pdf;
        }
        if (asset === "content" && offer === "workbook") {
            const bytes = await read("workbook.json");
            const book = JSON.parse(bytes);
            if (book?.version === 1 && book.days?.length === 7 && book.states?.length === 16 &&
                book.tests?.A?.length === 30 && book.tests?.B?.length === 30) return bytes;
        }
        throw new Error("Invalid private file");
    };
}
