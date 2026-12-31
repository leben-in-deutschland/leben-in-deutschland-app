import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WorkbookPage from "@/app/workbook/page";
import { WorkbookSample } from "@/components/workbook/sample";
import * as store from "@/services/workbook";

vi.mock("@/utils/user-store", () => ({ useAppLanguage: () => "en", useHydrated: () => true }));
vi.mock("@/components/ui/app-link", () => ({ AppLink: "a" }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/services/workbook", () => ({
    enabled: vi.fn(), native: vi.fn(), status: vi.fn(), buy: vi.fn(), restore: vi.fn(),
}));
let root: Root;
const page = document.createElement("div");
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    document.body.append(page);
    root = createRoot(page);
    vi.mocked(store.enabled).mockReturnValue(true);
    vi.mocked(store.native).mockReturnValue(false);
    vi.mocked(store.status).mockResolvedValue({ paid: false });
});
afterEach(() => {
    act(() => root.unmount());
    page.remove();
    vi.resetAllMocks();
    history.replaceState(null, "", "/");
});

it("leaves free practice free of offers and requests while disabled", async () => {
    vi.mocked(store.enabled).mockReturnValue(false);
    await act(async () => root.render(<><WorkbookSample /><WorkbookPage /></>));
    expect(page.querySelector("#workbook-sample")).toBeNull();
    expect(page.querySelector("button")).toBeNull();
    expect(store.status).not.toHaveBeenCalled();
});

it("lets unpaid learners try either sentence before the offer, without contacting the store", async () => {
    await act(async () => root.render(<WorkbookSample />));
    expect(page.querySelector("a")).toBeNull();
    expect(page.textContent).not.toContain("€");
    const choices = page.querySelectorAll<HTMLInputElement>("input[type=radio]");
    await act(async () => choices[1].click());
    expect(page.textContent).toMatch(/Not quite.*you don’t have to vote.*€4.99/);
    await act(async () => choices[0].click());
    expect(page.textContent).toMatch(/Correct!.*you don’t have to vote.*€4.99/);
    expect(page.querySelector("a")?.getAttribute("href")).toBe("/workbook#preview");
    expect(store.status).not.toHaveBeenCalled();
    expect(store.buy).not.toHaveBeenCalled();
});

it("can reveal the free explanation directly without displaying a web price in the app", async () => {
    vi.mocked(store.native).mockReturnValue(true);
    await act(async () => root.render(<WorkbookSample />));
    await act(async () => page.querySelector("button")!.click());
    expect(page.textContent).toMatch(/you don’t have to vote.*Open workbook/);
    expect(page.textContent).not.toContain("€");
    expect(store.status).not.toHaveBeenCalled();
});

it("does not trust the success query, and requires separate delivery consent for each web edition", async () => {
    history.replaceState(null, "", "/workbook?result=success&offer=teacher");
    await act(async () => root.render(<WorkbookPage />));
    expect(page.textContent).toContain("not yet confirmed");
    expect(page.textContent).not.toContain("Save PDF");
    const learner = page.querySelector<HTMLButtonElement>("#workbook button")!;
    const teacher = page.querySelector<HTMLButtonElement>("#teacher button")!;
    expect(learner.disabled && teacher.disabled).toBe(true);
    await act(async () => page.querySelector<HTMLInputElement>("#teacher input")!.click());
    expect(learner.disabled).toBe(true);
    expect(teacher.disabled).toBe(false);
    vi.mocked(store.buy).mockResolvedValue("cancelled");
    await act(async () => teacher.click());
    expect(store.buy).toHaveBeenCalledWith("teacher");
    expect(page.textContent).toContain("cancelled");
});

it("offers only the native price and restore, without web checkout, email or a teacher offer", async () => {
    vi.mocked(store.native).mockReturnValue(true);
    vi.mocked(store.status).mockResolvedValue({ paid: false, price: "£4.99" });
    await act(async () => root.render(<><WorkbookSample /><WorkbookPage /></>));
    expect(page.textContent).toContain("Buy · £4.99");
    expect(page.textContent).not.toMatch(/Stripe|€|email/);
    expect(page.querySelector("#teacher")).toBeNull();
    vi.mocked(store.restore).mockResolvedValue("purchased");
    vi.mocked(store.status).mockResolvedValue({ paid: true });
    const restore = [...page.querySelectorAll("button")].find(btn => btn.textContent.includes("Restore"))!;
    await act(async () => restore.click());
    expect(store.buy).not.toHaveBeenCalled();
    expect(page.textContent).toContain("Save PDF");
});
