import { expect, test } from "./fixtures";
import {
  API,
  TEST_DOCTOR_NAME,
  freshSharedDoctorToken,
  freshSharedToken,
  marketplaceOn,
  sharedDoctorId,
  sharedPatientToken,
  signIn,
} from "./platform-session";

/**
 * Payments say plainly whether money moves (roadmap BE-H5, src/payments/mode.ts).
 *
 * Which test runs depends on GET /api/platform/billing/config:
 * - sandbox (the default outside production): the shared patient books a visit
 *   with the shared doctor and the doctor accepts it, both through the API
 *   (accepting creates the invoice). In the browser the patient pays it through
 *   the "Test payment" dialog, which says no money moves, and the invoice shows
 *   as paid with a "Test payment" tag. A tip sent from the visit ends the same
 *   way. Neither ever counts as money: the patient's paid total and the
 *   doctor's earnings stay at zero.
 * - payments off (CI runs the API with NODE_ENV=production, where payments are
 *   disabled): Billing shows the honest "not available" note, the owed invoice
 *   has no enabled Pay button, and the visit offers no tip.
 * A real provider (Stripe or Razorpay keys, test or live) is not driven here.
 *
 * Nothing here can be cleaned up through the UI, so the data is kept small:
 * per run, one visit between the shared test accounts, its invoice, and (in
 * sandbox mode) one 50 rupee test tip with its invoice. A retry after the
 * invoice was paid books the same visit again, which adds one more invoice
 * and tip (see owedVisit).
 */

type Payments = { available?: boolean; provider?: string | null; testMode?: boolean; invoices?: boolean; tips?: boolean };
type Invoice = { id: string; shortId: string; type: string; amount: number; status: string; testPayment?: boolean; consultationId?: string | null; tipId?: string | null };

const NOT_AVAILABLE_NOTE = "Online payments are not available yet. Invoices stay open until they are paid.";

/** Same format as the billing screens: whole rupees, Indian digit grouping. */
const rupees = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 0 });

async function api<T = Record<string, unknown>>(path: string, token: string | null, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(`${API}/api/platform${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token ?? ""}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

async function paymentsStatus(): Promise<Payments> {
  const config = await api<{ payments?: Payments }>("/billing/config", await freshSharedToken());
  expect(config.status, "GET /billing/config").toBe(200);
  return config.body.payments ?? {};
}

/** The patient's owed invoice for this visit, if there is one. */
async function owedInvoice(patient: string | null, consultId: string): Promise<Invoice | undefined> {
  const invoices = await api<{ invoices?: Invoice[] }>("/billing/invoices", patient);
  expect(invoices.status, "GET /billing/invoices").toBe(200);
  return invoices.body.invoices?.find(
    (i) => i.consultationId === consultId && i.type === "CONSULTATION" && (i.status === "DUE" || i.status === "OVERDUE"),
  );
}

/**
 * The shared patient books a visit with the shared doctor, and the doctor
 * accepts it; returns the visit and the owed invoice that accepting created.
 *
 * The two accounts share one visit (booking again returns the same one), so a
 * retry finds it already accepted. Its invoice is reused while it is still
 * owed. When an earlier attempt already paid it, the visit is closed and booked
 * again, and the doctor's new acceptance creates a new owed invoice, so a retry
 * pays from the start instead of failing on the earlier attempt's paid invoice.
 */
async function owedVisit(): Promise<{ consultId: string; invoice: Invoice }> {
  const doctorId = sharedDoctorId();
  expect(doctorId, "global setup registers the shared doctor while the marketplace is on").toBeTruthy();
  const patient = await freshSharedToken();
  const book = async (scheduledAt?: string) => {
    const booked = await api<{ consultation?: { id: string; status: string } }>("/consultations/book", patient, { doctorId, scheduledAt });
    expect(booked.status, "POST /consultations/book").toBe(200);
    return booked.body.consultation!;
  };

  let consult = await book();
  let invoice = consult.status === "ACTIVE" ? await owedInvoice(patient, consult.id) : undefined;
  if (consult.status === "ACTIVE" && !invoice) {
    const closed = await api(`/consultations/${consult.id}/close`, patient, {});
    expect(closed.status, "POST /consultations/:id/close").toBe(200);
    consult = { ...consult, status: "CLOSED" };
  }
  // Booking a closed or declined visit again, with a time, makes it a new request.
  if (consult.status === "CLOSED" || consult.status === "REJECTED") {
    consult = await book(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString());
  }
  if (consult.status === "REQUESTED") {
    const accepted = await api(`/consultations/${consult.id}/respond`, await freshSharedDoctorToken(), { decision: "ACCEPT" });
    expect(accepted.status, "POST /consultations/:id/respond").toBe(200);
  }
  invoice ??= await owedInvoice(patient, consult.id);
  expect(invoice, "the accepted visit has an owed invoice").toBeTruthy();
  return { consultId: consult.id, invoice: invoice! };
}

type Tip = { id: string; amount: number; status: string; testPayment?: boolean };

/** The shared patient's tips, newest first. */
async function patientTips(): Promise<Tip[]> {
  const res = await api<{ tips?: Tip[] }>("/billing/tips", await freshSharedToken());
  expect(res.status, "GET /billing/tips").toBe(200);
  return res.body.tips ?? [];
}

test.describe("payment honesty", () => {
  test.beforeEach(async () => {
    test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
    test.skip(!sharedPatientToken(), "Backend API not available for the shared test patient");
  });

  test("sandbox: paying an invoice and sending a tip are test payments, labelled as such", async ({ page }) => {
    test.setTimeout(180_000);
    const payments = await paymentsStatus();
    test.skip(payments.provider !== "sandbox", `payments here are ${payments.available ? `taken by ${payments.provider}` : "off"}, not sandbox`);
    expect(payments.testMode, "sandbox payments are test payments").toBe(true);

    const visit = await owedVisit();
    const fee = visit.invoice.amount;
    await signIn(page);

    // Billing: the invoice is owed, and the page says up front that no money moves.
    await page.goto("/platform/billing");
    await expect(page.getByRole("heading", { level: 1, name: /billing/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Test payments: no money moves.").first()).toBeVisible({ timeout: 30_000 });
    const invoice = page.getByRole("article", { name: visit.invoice.shortId });
    await expect(invoice).toBeVisible({ timeout: 30_000 });
    await expect(invoice.locator(".pt-tag", { hasText: /^Due$/ })).toBeVisible();

    // Pay opens the Test payment dialog, the stand-in for a provider's page.
    await invoice.getByRole("button", { name: `Pay ${rupees(fee)}`, exact: true }).click();
    const payDialog = page.getByRole("dialog", { name: "Test payment" });
    await expect(payDialog).toBeVisible();
    await expect(payDialog).toContainText("no money moves");
    await payDialog.getByRole("button", { name: `Complete test payment of ${rupees(fee)}` }).click();
    await expect(page.getByText("Test payment recorded. No money moved.")).toBeVisible();
    await expect(payDialog).toHaveCount(0);

    // Paid, tagged as a test, and not counted as money paid this month.
    await expect(invoice.locator(".pt-tag", { hasText: /^Paid$/ })).toBeVisible({ timeout: 30_000 });
    await expect(invoice.locator(".pt-tag", { hasText: /^Test payment$/ })).toBeVisible();
    await expect(invoice.getByRole("button", { name: /^pay /i })).toHaveCount(0);
    const paidFigure = page.locator("dl div").filter({ has: page.locator("dt", { hasText: /^Paid in / }) });
    await expect(paidFigure.locator("dd").first()).toHaveText(rupees(0));

    const patient = await freshSharedToken();
    const paid = (await api<{ invoices?: Invoice[] }>("/billing/invoices", patient)).body.invoices?.find((i) => i.id === visit.invoice.id);
    expect(paid?.status).toBe("PAID");
    expect(paid?.testPayment, "the paid invoice is labelled a test payment").toBe(true);
    const afterInvoice = await api<{ summary?: { total: number; testTotal: number } }>("/billing/summary", patient);
    expect(afterInvoice.body.summary?.total, "a test payment is not money paid").toBe(0);
    expect(afterInvoice.body.summary?.testTotal ?? 0).toBeGreaterThanOrEqual(fee);

    // A tip from the visit: the same dialog, the same label.
    const tipsBefore = (await patientTips()).length;
    await page.goto(`/platform/appointments/${visit.consultId}`);
    await page.getByRole("button", { name: "Send a tip" }).click({ timeout: 30_000 });
    const tipDialog = page.getByRole("dialog", { name: "Send a tip" });
    await expect(tipDialog).toBeVisible();
    await expect(tipDialog).toContainText("Test payment: no money moves.");
    await tipDialog.getByRole("button", { name: `Send ${rupees(50)}` }).click();
    const tipPay = page.getByRole("dialog", { name: "Test payment" });
    await expect(tipPay).toBeVisible();
    await expect(tipPay).toContainText(`Tip for ${TEST_DOCTOR_NAME}`);
    await expect(tipPay).toContainText("no money moves");
    await tipPay.getByRole("button", { name: `Complete test payment of ${rupees(50)}` }).click();
    await expect(page.getByText(`Test tip of ${rupees(50)} recorded. No money moved.`)).toBeVisible();
    await expect(tipPay).toHaveCount(0);

    // Billing lists the tip as paid and as a test. Only the open tip is shown in full, and the newest one opens first.
    await page.goto("/platform/billing");
    await expect(page.getByRole("heading", { level: 1, name: /billing/i })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /^Tips/ }).click();
    const tip = page.getByRole("article", { name: TEST_DOCTOR_NAME });
    await expect(tip).toBeVisible({ timeout: 30_000 });
    await expect(tip).toContainText(rupees(50));
    await expect(tip.locator(".pt-tag", { hasText: /^Paid$/ })).toBeVisible();
    await expect(tip.locator(".pt-tag", { hasText: /^Test payment$/ })).toBeVisible();

    const tips = await patientTips();
    expect(tips.length, "this tip is listed as a new one").toBe(tipsBefore + 1);
    expect(tips[0]?.amount).toBe(50);
    expect(tips.every((t) => t.testPayment === true), "every tip in this run is a test payment").toBe(true);
    const afterTip = await api<{ summary?: { total: number } }>("/billing/summary", await freshSharedToken());
    expect(afterTip.body.summary?.total, "a test tip is not money paid").toBe(0);
    // The doctor's earnings count money a provider confirmed; the test tip is counted apart.
    const earnings = await api<{ total: number; count: number; testCount: number; testTotal: number }>("/earnings", await freshSharedDoctorToken());
    expect(earnings.status, "GET /earnings").toBe(200);
    expect(earnings.body.total, "a test tip is not earned money").toBe(0);
    expect(earnings.body.count).toBe(0);
    expect(earnings.body.testCount).toBeGreaterThanOrEqual(1);
    expect(earnings.body.testTotal).toBeGreaterThanOrEqual(50);
  });

  test("payments off: Billing says so, offers no enabled Pay button, and the visit offers no tip", async ({ page }) => {
    test.setTimeout(120_000);
    const payments = await paymentsStatus();
    test.skip(Boolean(payments.available), `this server takes payments (${payments.provider}); this check runs where payments are off`);

    const visit = await owedVisit();
    await signIn(page);
    // Nordic Morning (the default theme), whose visit list names the "View details" link used below.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("aa-platform-theme", "nordic");
      } catch {
        /* ignore */
      }
    });

    await page.goto("/platform/billing");
    await expect(page.getByRole("heading", { level: 1, name: /billing/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(NOT_AVAILABLE_NOTE).first()).toBeVisible({ timeout: 30_000 });
    const invoice = page.getByRole("article", { name: visit.invoice.shortId });
    await expect(invoice).toBeVisible({ timeout: 30_000 });
    await expect(invoice.locator(".pt-tag", { hasText: /^Due$/ })).toBeVisible();
    // The owed invoice keeps its amount on a Pay button, but nothing on the page can start a payment.
    await expect(invoice.getByRole("button", { name: /^pay /i })).toBeDisabled();
    await expect(page.getByRole("button", { name: /^pay\b/i, disabled: false })).toHaveCount(0);
    await expect(page.getByText(/no money moves/i)).toHaveCount(0);

    // Open the visit from inside the app, not with page.goto. A reload starts the payments status
    // over as "not known yet", which offers no tip either, so a check made before GET /billing/config
    // answered would pass whatever the server said. The note above needs that answer, and moving
    // between sections keeps it, so the check below reads what the server said.
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("button", { name: "Appointments", exact: true }).click();
    // The link's name is "View details" plus a screen-reader-only ", visit with <doctor>".
    await page.getByRole("button", { name: new RegExp(`^View details ?, visit with ${TEST_DOCTOR_NAME}$`) }).first().click({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`/platform/appointments/${visit.consultId}$`), { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Share latest report" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Send a tip" })).toHaveCount(0);
  });
});
