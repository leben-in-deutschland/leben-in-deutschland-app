// Read-only verification on every delivery. Only the apps acknowledge/finish,
// after persisting the workbook. Never cache entitlements or log store proofs.
import crypto from "node:crypto";

const APP = "org.lebenindeutschland.app";
const PRODUCT = "workbook_v1";
const GOOGLE_AUTH = "https://oauth2.googleapis.com/token";
const GOOGLE_API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${APP}`;

async function request(url, options) {
    const response = await fetch(url, {
        ...options,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
    });
    if (response.status !== 200) throw new Error("Store verification unavailable");
    return response.json();
}

function jwt(alg, kid, claims, pem) {
    const key = crypto.createPrivateKey(pem);
    if (alg === "ES256" ? key.asymmetricKeyDetails?.namedCurve !== "prime256v1" : key.asymmetricKeyType !== "rsa") {
        throw new Error("Invalid signing key");
    }
    const iat = Math.floor(Date.now() / 1000);
    const encode = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
    const input = `${encode({ alg, kid, typ: "JWT" })}.${encode({ ...claims, iat, exp: iat + 300 })}`;
    const sig = crypto.sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
    return `${input}.${sig.toString("base64url")}`;
}

async function verifyPlay(token) {
    const env = process.env.WORKBOOK_PLAY_ENV;
    if (env !== "sandbox" && env !== "production") return false;
    if (!/^[A-Za-z0-9_-][A-Za-z0-9._~-]{0,2047}$/.test(token)) return false;

    const account = JSON.parse(Buffer.from(process.env.WORKBOOK_PLAY_SERVICE_ACCOUNT_BASE64, "base64"));
    if (account.type !== "service_account" || !account.client_email || !account.private_key) return false;
    const assertion = jwt("RS256", account.private_key_id, {
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/androidpublisher",
        aud: GOOGLE_AUTH,
    }, account.private_key);
    const auth = await request(GOOGLE_AUTH, {
        method: "POST",
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    });
    if (auth.token_type !== "Bearer" || typeof auth.access_token !== "string" || !auth.access_token) return false;

    // ProductPurchaseV2 binds the purchase to both this package and the single
    // product it returns. License-test payments share the production API.
    const purchase = await request(`${GOOGLE_API}/purchases/productsv2/tokens/${token}`, {
        headers: { Authorization: `Bearer ${auth.access_token}` },
    });
    const test = purchase.testPurchaseContext;
    if (env === "sandbox" ? test?.fopType !== "TEST" : test !== undefined) return false;
    const lines = purchase.productLineItem;
    if (!Array.isArray(lines) || lines.length !== 1 || lines[0].productId !== PRODUCT) return false;
    const offer = lines[0].productOfferDetails;
    return purchase.purchaseStateContext?.purchaseState === "PURCHASED"
        && ["ACKNOWLEDGEMENT_STATE_PENDING", "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"].includes(purchase.acknowledgementState)
        && offer?.consumptionState === "CONSUMPTION_STATE_YET_TO_BE_CONSUMED"
        && offer.quantity === 1 && offer.refundableQuantity === 1 && offer.rentOfferDetails === undefined;
}

function transaction(jws) {
    if (typeof jws !== "string" || jws.length > 16384) throw new Error("Invalid transaction");
    const parts = jws.split(".");
    if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) throw new Error("Invalid JWS");
    const [header, payload, signature] = parts;
    const parse = (part) => JSON.parse(Buffer.from(part, "base64url"));
    const { alg, x5c, crit, b64 } = parse(header);
    if (alg !== "ES256" || !Array.isArray(x5c) || !x5c[0] || crit !== undefined || b64 !== undefined) {
        throw new Error("Invalid transaction header");
    }
    return {
        claims: parse(payload), certificate: x5c[0],
        input: Buffer.from(`${header}.${payload}`), signature: Buffer.from(signature, "base64url"),
    };
}

function owned(claims, environment) {
    return typeof claims.transactionId === "string" && /^[1-9][0-9]{0,19}$/.test(claims.transactionId)
        && claims.bundleId === APP && claims.productId === PRODUCT && claims.environment === environment
        && claims.type === "Non-Consumable" && claims.inAppOwnershipType === "PURCHASED" && claims.quantity === 1
        && claims.revocationDate === undefined && claims.revocationReason === undefined
        && claims.revocationType === undefined && claims.revocationPercentage === undefined
        && claims.expiresDate === undefined && !claims.isUpgraded;
}

async function verifyApple(proof) {
    const env = process.env.WORKBOOK_APPLE_ENV;
    if (env !== "sandbox" && env !== "production") return false;
    const environment = env === "sandbox" ? "Sandbox" : "Production";
    const submitted = transaction(proof);
    if (!owned(submitted.claims, environment)) return false;

    const kid = process.env.WORKBOOK_APPLE_KEY_ID;
    const iss = process.env.WORKBOOK_APPLE_ISSUER_ID;
    if (!kid || !iss) return false;
    const token = jwt("ES256", kid, { iss, aud: "appstoreconnect-v1", bid: APP },
        Buffer.from(process.env.WORKBOOK_APPLE_KEY_BASE64, "base64"));
    const host = env === "sandbox" ? "api.storekit-sandbox.apple.com" : "api.storekit.apple.com";
    const url = `https://${host}/inApps/v1/transactions/${submitted.claims.transactionId}`;
    const info = await request(url, { headers: { Authorization: `Bearer ${token}` } });
    const current = transaction(info.signedTransactionInfo);
    if (!owned(current.claims, environment) || current.claims.transactionId !== submitted.claims.transactionId) return false;

    // StoreKit and the server API may sign the transaction at different times.
    // Trust ONLY the leaf delivered directly over authenticated HTTPS by Apple,
    // never a certificate from the client. A different signer fails closed.
    const { publicKey } = new crypto.X509Certificate(Buffer.from(current.certificate, "base64"));
    if (publicKey.asymmetricKeyDetails?.namedCurve !== "prime256v1") return false;
    const valid = ({ input, signature }) => crypto.verify("sha256", input,
        { key: publicKey, dsaEncoding: "ieee-p1363" }, signature);
    return valid(current) && valid(submitted);
}

export async function verifyNative(platform, proof) {
    try {
        if (typeof proof !== "string") return false;
        if (platform === "android") return await verifyPlay(proof);
        if (platform === "ios") return await verifyApple(proof);
    } catch {
        // Missing configuration, invalid proofs, timeouts and store errors all
        // deny delivery. Errors can contain credentials or the purchase URL.
    }
    return false;
}
