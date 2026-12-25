"use client";

import { useEffect, useState } from "react";
import { HeartIcon } from "@/components/ui/icons";
import type { Translations } from "@/utils/i18n";
import { useAppLanguage } from "@/utils/user-store";

const amounts = { workbook: 499, teacher: 3900, small: 199, medium: 499, large: 999 };
type Offer = keyof typeof amounts;
const books = ["workbook", "teacher"] as const;
const tips = ["small", "medium", "large"] as const;
const card = "bg-content1 rounded-card border border-divider shadow-card p-4 sm:p-5";
const row = `${card} flex flex-wrap gap-3 items-center justify-between`;
const button = "min-h-11 rounded-xl px-4 py-2 font-semibold bg-[#f9eef0] text-pass hover:bg-[#f3dfe3] dark:bg-[#502632] dark:text-[#ffe4ea] dark:hover:bg-[#6c3545] disabled:opacity-60";

async function payment(action: "start" | "status", key: Offer) {
    const response = await fetch(`/api/material/${action}?offer=${key}`, {
        method: action === "start" ? "POST" : "GET",
        cache: "no-store",
    });
    if (!response.ok) throw new Error("Checkout unavailable");
    return response.json();
}

/** Only rendered by the opt-in sandbox server, never the static or native builds. */
export function MaterialSection({ t }: { t: Translations }) {
    const lang = useAppLanguage();
    const [answer, setAnswer] = useState<number>();
    const [busy, setBusy] = useState<Offer>();
    const [message, setMessage] = useState("");
    const [owned, setOwned] = useState<Offer[]>([]);
    const [attempt, setAttempt] = useState(0);
    const euro = (key: Offer) => new Intl.NumberFormat(lang, {
        style: "currency", currency: "EUR", minimumFractionDigits: key === "teacher" ? 0 : 2,
    }).format(amounts[key] / 100);

    useEffect(() => {
        let ignore = false;
        const result = new URLSearchParams(location.search).get("checkout");
        const tip = tips.find(key => key === result);
        const keys: Offer[] = tip ? [...books, tip] : [...books];
        async function restore() {
            try {
                const checks = await Promise.all(keys.map(key => payment("status", key)));
                if (ignore) return;
                const paid = keys.filter((_, index) => checks[index].paid);
                setOwned(paid);
                if (result === "cancel") setMessage("material_cancel");
                else if (keys.some(key => key === result)) {
                    setMessage(paid.some(key => key === result) ? (tip ? "material_thanks" : "material_ready") : "material_pending");
                } else setMessage("");
            } catch {
                if (!ignore) setMessage("material_error");
            }
        }
        void restore();
        return () => { ignore = true; };
    }, [attempt]);

    async function start(key: Offer) {
        setBusy(key);
        setMessage("");
        try {
            const result = await payment("start", key);
            if (result.paid) {
                setOwned(current => [...current, key]);
                setMessage("material_ready");
            } else if (new URL(result.url).origin === "https://checkout.stripe.com") {
                location.assign(result.url);
                return;
            } else setMessage("material_error");
        } catch {
            setMessage("material_error");
        }
        setBusy(undefined);
    }

    return (
        <section id="material" aria-labelledby="sample-title" className="mx-auto grid w-full max-w-2xl scroll-mt-24 gap-3">
            <div className={`${card} border-t-4 border-t-pass dark:border-t-primary sm:p-6`}>
                <p className="text-xs font-bold uppercase tracking-widest text-pass dark:text-[#ffb8c6]">{t.material_sample}</p>
                <h2 id="sample-title" className="my-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">{t.material_title}</h2>
                <div lang="de" className="grid gap-2">
                    <p className="mb-2">Wen wählen die Bürgerinnen und Bürger <mark className="rounded bg-[#ffe7aa] px-1 text-[#342516]">nicht direkt</mark>?</p>
                    {["Die Abgeordneten des Bundestags", "Die Bundespräsidentin oder den Bundespräsidenten"].map((text, index) => (
                        <button key={text} type="button" className={`${button} flex items-center gap-3 text-left`} aria-pressed={answer === index} onClick={() => setAnswer(index)}>
                            <span aria-hidden="true" className={`size-4 shrink-0 rounded-full border-current ${answer === index ? "border-[5px]" : "border-2"}`} />
                            {text}
                        </button>
                    ))}
                </div>
                <div aria-live="polite">{answer !== undefined && <p className="mt-3"><strong>{answer ? t.material_correct : t.material_wrong}</strong> {t.material_explain}</p>}</div>
            </div>
            <p className="text-sm text-default-600"><strong>{t.material_notice}</strong></p>
            <div role="status" className={message ? "font-semibold" : "hidden"}>
                {t[message]} {message === "material_pending" || message === "material_error" ? (
                    <button type="button" className="underline" onClick={() => setAttempt(count => count + 1)}>{t.material_check}</button>
                ) : null}
            </div>
            {books.map(key => (
                <div key={key} className={row}>
                    <div className="min-w-0 flex-1 basis-40">
                        <h3 className="font-display text-lg font-bold">{t[`material_${key}`]}</h3>
                        <p className="text-sm text-default-600">{t[`material_${key}_desc`]}</p>
                    </div>
                    {owned.includes(key) ? (
                        <a className={button} href={`/api/material/file?offer=${key}`} download>{t.material_download}<span className="sr-only">: {t[`material_${key}`]}</span></a>
                    ) : (
                        <button className={button} type="button" disabled={!!busy} onClick={() => start(key)}>
                            {busy === key ? t.material_wait : `PDF · ${euro(key)}`}
                        </button>
                    )}
                </div>
            ))}
            <div className={row}>
                <h3 className="flex items-center gap-2 font-bold text-pass dark:text-[#ffb8c6]"><HeartIcon className="size-5" />{t.material_tips}</h3>
                <div className="flex flex-wrap gap-2">
                    {tips.map(key => <button key={key} type="button" disabled={!!busy} onClick={() => start(key)} className={button}>
                        {busy === key ? t.material_wait : euro(key)}
                    </button>)}
                </div>
            </div>
            <p className="text-sm text-default-600">{t.material_privacy}</p>
        </section>
    );
}
