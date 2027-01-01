"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { AppLink } from "@/components/ui/app-link";
import { useAppLanguage, useHydrated } from "@/utils/user-store";
import { Study, type Workbook } from "@/components/workbook/study";
import { accent, card, field, heading, link, primary, secondary } from "@/components/workbook/study-ui";
import * as store from "@/services/workbook";

function Preview({ teacher, en }: { teacher: boolean; en: boolean }) {
    return (
        <details id={teacher ? "teacher-preview" : "preview"} className="scroll-mt-24">
            <summary className={`${link} cursor-pointer`}>{en ? "Preview pages" : "Leseprobe ansehen"}</summary>
            {(teacher ? ["overview"] : ["day", "exercise"]).map((name, i) => (
                <a key={name} href={`/workbook-samples/${name}.jpg`} target="_blank" rel="noopener noreferrer" className="mb-3 block">
                    <Image unoptimized src={`/workbook-samples/${name}.jpg`} alt={teacher ? "Kursübersicht" : `Tag 1 · ${i + 1}`} width={893} height={1263} className="mx-auto w-full max-w-lg border border-divider" />
                </a>
            ))}
        </details>
    );
}

function Product({ offer, app, en }: { offer: store.Offer; app: boolean; en: boolean }) {
    const teacher = offer === "teacher";
    const [info, setInfo] = useState<Awaited<ReturnType<typeof store.status>>>();
    const [book, setBook] = useState<Workbook>();
    const [busy, setBusy] = useState(true);
    const [accepted, setAccepted] = useState(false);
    const [email, setEmail] = useState("");
    const [code, setCode] = useState("");
    const [sent, setSent] = useState(false);
    const [message, setMessage] = useState("");
    const price = app ? info?.price : teacher ? (en ? "€39" : "39 €") : (en ? "€4.99" : "4,99 €");
    const retry = en ? "Please check your connection and try again. If you paid, restore your purchase instead of paying again." : "Bitte prüfe deine Verbindung und versuche es erneut. Schon bezahlt? Stelle den Kauf wieder her, statt erneut zu zahlen.";

    useEffect(() => {
        let active = true;
        const query = new URLSearchParams(location.search);
        const result = query.get("offer") === offer ? query.get("result") : null;
        if (result === "cancel") setMessage(en ? "Checkout cancelled." : "Bezahlung abgebrochen.");
        const preview = !teacher && location.hash === "#preview";
        const target = document.getElementById(preview ? "preview" : offer);
        if (preview && target instanceof HTMLDetailsElement) target.open = true;
        if (preview || result || location.hash === `#${offer}`) target?.scrollIntoView?.({ block: "start" });
        store.status(offer).then(value => {
            if (!active) return;
            setInfo(value);
            if (result === "success" && !value.paid) setMessage(en ? "Payment not yet confirmed. Check again shortly." : "Zahlung noch nicht bestätigt. Bitte gleich noch einmal prüfen.");
        }).catch(() => { if (active) setMessage(retry); }).finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
    }, [offer, teacher, en, retry]);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setMessage("");
        try { await action(); } catch { setMessage(retry); } finally { setBusy(false); }
    }
    async function refresh() {
        const value = await store.status(offer);
        setInfo(value);
        if (!value.paid) setMessage(en ? "No confirmed purchase yet." : "Noch kein bestätigter Kauf.");
    }
    async function purchase(restore = false) {
        const result = restore ? await store.restore() : await store.buy(offer);
        if (result === "purchased") await refresh();
        if (result === "pending") setMessage(en ? "Payment pending. Check again later." : "Zahlung ausstehend. Bitte später erneut prüfen.");
        if (result === "cancelled") setMessage(en ? "Purchase cancelled." : "Kauf abgebrochen.");
        if (result === "missing") setMessage(en ? "No purchase found in this store account." : "Kein Kauf in diesem Store-Konto gefunden.");
    }

    return (
        <section className={`${card} flex scroll-mt-24 flex-col gap-4`} aria-busy={busy} id={offer}>
            <div className="flex items-start gap-4 sm:gap-6">
                <Image unoptimized src={`/workbook-samples/${teacher ? "class" : "cover"}.jpg`} width={150} height={212} alt="" className="w-24 rounded shadow-card sm:w-36" />
                <div className="flex flex-col gap-2">
                    <h2 className={heading}>{teacher ? "Material für den Kurs" : "Deutsch für den Test"}</h2>
                    <p className="text-sm">{teacher ? (en ? "22 pages · 4 × 45 minutes in German. For one class." : "22 Seiten · 4 × 45 Minuten auf Deutsch. Lizenz für einen Kurs.") : (en ? "7 study days, 2 timed tests for your state, a mistake journal and an 81-page PDF. German with English explanations. Personal use." : "7 Lerntage, 2 Tests für dein Bundesland, Fehlerjournal und 81 Seiten als PDF. Deutsch mit englischen Erklärungen. Für dich persönlich.")}</p>
                    {!info?.paid && price && <p className={`${accent} font-semibold`}>{price} · {en ? "One-time purchase" : "Einmaliger Kauf"}</p>}
                </div>
            </div>
            <Preview teacher={teacher} en={en} />
            {info?.paid ? (
                <div className="flex flex-wrap items-center gap-3">
                    {!teacher && <button disabled={busy} className={primary} onClick={() => run(async () => setBook(await store.loadBook()))}>{en ? "Open workbook" : "Arbeitsheft öffnen"}</button>}
                    <button disabled={busy} className={secondary} onClick={() => run(() => store.savePdf(offer))}>{en ? "Save PDF" : "PDF speichern"}</button>
                    {!app && info.receipt && <a className={link} href={info.receipt} target="_blank" rel="noreferrer">{en ? "Receipt" : "Beleg"}</a>}
                </div>
            ) : (
                <>
                    {!app && <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-1 size-5 shrink-0 accent-pass" />
                        {en ? "I expressly agree to immediate delivery before the withdrawal period ends and acknowledge that I lose my right of withdrawal once delivery begins." : "Ich stimme ausdrücklich der sofortigen Ausführung vor Ablauf der Widerrufsfrist zu. Mir ist bekannt, dass ich mit Beginn der Ausführung mein Widerrufsrecht verliere."}
                    </label>}
                    <div className="flex flex-wrap gap-3">
                        {price && <button className={primary} disabled={busy || (!app && !accepted) || !info || info.available === false} onClick={() => run(() => purchase())}>{app ? (en ? "Buy" : "Kaufen") : (en ? "Continue to Stripe" : "Weiter zu Stripe")} · {price}</button>}
                        <button className={secondary} disabled={busy} onClick={() => run(app ? () => purchase(true) : refresh)}>{app ? (en ? "Restore purchase" : "Kauf wiederherstellen") : (en ? "Check payment" : "Zahlung prüfen")}</button>
                    </div>
                    {app && !busy && !price && <p>{en ? "Store unavailable right now." : "Der Store ist derzeit nicht verfügbar."}</p>}
                    {!app && <details>
                        <summary className={`${link} cursor-pointer`}>{en ? "Already bought this? Recover by email" : "Schon gekauft? Per E-Mail wiederherstellen"}</summary>
                        <form className="mt-2 space-y-3" onSubmit={event => {
                            event.preventDefault();
                            void run(async () => {
                                if (sent) {
                                    await store.verify(offer, email, code);
                                    await refresh();
                                } else {
                                    await store.recover(offer, email);
                                    setSent(true);
                                }
                            });
                        }}>
                            <label className="block">{en ? "Purchase email" : "E-Mail-Adresse beim Kauf"}<input type="email" autoComplete="email" required className={field} value={email} onChange={e => { setEmail(e.target.value); setCode(""); setSent(false); }} /></label>
                            {sent && <label className="block">{en ? "Enter the code sent to your email. It expires in 10 minutes." : "Gib den Code aus deiner E-Mail ein. Er ist 10 Minuten gültig."}<input required inputMode="numeric" autoComplete="one-time-code" className={field} value={code} onChange={e => setCode(e.target.value.trim())} /></label>}
                            <button disabled={busy} className={secondary}>{sent ? (en ? "Check code" : "Code prüfen") : (en ? "Send code" : "Code senden")}</button>
                            {sent && <button type="button" className={`${link} ml-3`} onClick={() => setSent(false)}>{en ? "Start over" : "Neu starten"}</button>}
                        </form>
                    </details>}
                </>
            )}
            <div role="status" className="text-sm empty:hidden">{busy ? (en ? "Please wait…" : "Bitte warten …") : message}</div>
            {book && info?.paid && <Study book={book} />}
        </section>
    );
}

export default function WorkbookPage() {
    const en = useAppLanguage() === "en";
    const hydrated = useHydrated();
    const platform = !hydrated ? null : !store.enabled() ? "off" : store.native() ? "app" : "web";
    const app = platform === "app";
    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-12">
            <AppLink href={app ? "/dashboard" : "/"} className={link}>← {en ? "Free practice" : "Kostenlos üben"}</AppLink>
            {platform === "off" && <p>{en ? "The workbook is not available yet." : "Das Arbeitsheft ist noch nicht verfügbar."}</p>}
            {(app || platform === "web") && <>
                <h1 className="font-display text-3xl font-bold">{en ? "German for the test" : "Deutsch für die Prüfung"}</h1>
                {process.env.NEXT_PUBLIC_WORKBOOK_MODE === "sandbox" && <strong role="status">{en ? "Test mode · No real payment" : "Testmodus · Keine echte Zahlung"}</strong>}
                <p>{en ? "Optional, independent material. All official questions stay free. Purchases restore on the original platform." : "Freiwilliges, unabhängiges Material. Alle amtlichen Fragen bleiben kostenlos. Käufe lassen sich auf derselben Plattform wiederherstellen."}</p>
                <details className="text-sm">
                    <summary className={`cursor-pointer ${link}`}>{en ? "Access, licence and privacy" : "Zugang, Lizenz und Datenschutz"}</summary>
                    <p>{en ? "No learner account. Progress and saved material stay on this device. On shared devices, use your own profile. Purchase verification requires a connection." : "Kein Lernkonto. Lernstand und gespeichertes Material bleiben auf diesem Gerät. Nutze auf geteilten Geräten dein eigenes Profil. Für die Kaufprüfung brauchst du Internet."}</p>
                    <p>{app ? (en ? "Your store processes payment. The delivery service checks your store purchase proof, not your answers. Restore with the same store account." : "Dein Store verarbeitet die Zahlung. Der Lieferdienst prüft den Kaufnachweis, nicht deine Antworten. Nutze für die Wiederherstellung dasselbe Store-Konto.") : (en ? "Stripe handles checkout and receipts. We use a purchase cookie and your checkout email to verify access and recover purchases. Digital content is delivered immediately. No redistribution or resale." : "Stripe wickelt Kauf und Beleg ab. Wir nutzen ein Kauf-Cookie und deine Kauf-E-Mail für die Freischaltung und Wiederherstellung. Digitale Inhalte werden sofort bereitgestellt. Keine Weitergabe außerhalb der Lizenz, kein Weiterverkauf.")}</p>
                    {!app && <>
                        <p>{en ? "One payment, including applicable tax. The personal edition is for one learner. The class licence allows copies only for participants in one course. Save the PDF on your device. A PDF reader with form support is needed to save learner answers." : "Einmaliger Preis inklusive anfallender Steuern. Das Arbeitsheft ist für eine Person bestimmt. Das Kursmaterial darfst du nur für die Teilnehmenden eines Kurses kopieren. Speichere das PDF auf deinem Gerät. Zum Speichern der Antworten im Heft brauchst du einen PDF-Reader mit Formularfunktion."}</p>
                        <p>{en ? "For digital delivery, the usual 14-day right to withdraw expires when delivery starts with your express consent and acknowledgement. Your statutory rights for faulty content remain. For payment or withdrawal, contact the seller shown at checkout. Material or access questions: " : "Bei digitalen Inhalten erlischt das 14-tägige Widerrufsrecht mit Beginn der Ausführung nach deiner ausdrücklichen Zustimmung und Bestätigung. Gesetzliche Mängelrechte bleiben bestehen. Für Zahlung oder Widerruf wende dich an den beim Kauf angegebenen Verkäufer. Fragen zu Material und Zugang: "}<a className={link} href="mailto:hello@lamplitlabs.com">hello@lamplitlabs.com</a></p>
                    </>}
                    <AppLink className={link} href="/privacy-policy">{en ? "Privacy" : "Datenschutz"}</AppLink>
                </details>
                <Product offer="workbook" app={app} en={en} />
                {!app && <Product offer="teacher" app={false} en={en} />}
            </>}
        </div>
    );
}
