/**
 * Payments, against a real in-process server and the local dev database, with
 * Stripe and Razorpay replaced by a scripted fake (no network, no money):
 *   - roadmap test 16: with payments off (and in production without a live
 *     setup) every payment route answers 503 and nothing becomes paid
 *   - sandbox test payments: work outside production, are labelled as tests,
 *     cannot be completed by someone else or twice
 *   - roadmap test 15: a Razorpay payment settles only its own tip, at the
 *     billed amount, once
 *   - roadmap test 17: Stripe webhooks must be signed and fresh, are handled
 *     once per event id, and settle only paid sessions at the billed amount
 *   - the Razorpay webhook, Stripe session reuse, paid-only counts, fee bounds
 *     and the per-user payment rate limit
 *   - consultation invoices: created only when the doctor accepts, at the fee
 *     agreed at booking, one per request on a reused consultation; VOID when
 *     declined and never payable; an earlier visit's invoice survives a decline;
 *     only an ACTIVE consultation can be closed
 *   - a webhook that fails mid-way rolls back with its event row, so the
 *     provider's retry works; a second payment for a paid invoice is logged
 *   - a stored Stripe session: already paid, unreadable (502), unknown to Stripe
 *     (replaced), still settling (409), or expired and replaced
 *   - declining closes the invoice's Stripe page; a payment that reaches a VOID
 *     invoice is kept on it as a refund due
 *   - no sandbox or test payments on a production database (USE_PRODUCTION_DB=1/2)
 *   - Razorpay "authorized" is pending (202), only "captured" is paid
 *   - sandbox and pre-Phase 3c rows are labelled testPayment and never totalled
 *   - with the marketplace parked, signed provider webhooks still settle
 * Every account it creates is deleted at the end.
 * Run:  USE_PRODUCTION_DB=0 npx tsx tests/security/test-payments.ts
 *       (or node scripts/run-env-cmd.mjs npx tsx tests/security/test-payments.ts)
 */
import { createHmac } from "node:crypto";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

// Pick the database the way every command does (USE_PRODUCTION_DB=0 means the local one), so
// the suite also runs as plain `USE_PRODUCTION_DB=0 npx tsx tests/security/test-payments.ts`.
await import("../../scripts/load-env-override.mjs");

// Fixed, test-only configuration, set before the app modules read it.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "payments-test-secret-0123456789abcdef-0123456789";
process.env.FEATURE_MARKETPLACE = "1";
delete process.env.PLATFORM_JWT_SECRET;
delete process.env.TRUST_PROXY;
for (const k of [
  "PAYMENTS_MODE",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
]) {
  delete process.env[k];
}

const dbHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(dbHost)) {
  console.log(`✗ DATABASE_URL points at "${dbHost || "nothing"}"; this suite runs only against a local database.`);
  process.exit(1);
}
// The local prisma dev server takes about ten connections in all, and the dev API
// may already hold some: this process keeps to three.
process.env.DATABASE_URL = (process.env.DATABASE_URL ?? "").replace(/connection_limit=\d+/, "connection_limit=3");

// ---------------------------------------------------------------------------
// A scripted Stripe and Razorpay: every call is recorded, none leaves the machine.
// ---------------------------------------------------------------------------
type ProviderCall = { method: string; url: string; body: string };
const providerCalls: ProviderCall[] = [];
const rzpPayments = new Map<string, { id: string; order_id: string; amount: number; currency: string; status: string }>();
const stripeSessions = new Map<string, Record<string, unknown>>();
/** Session ids whose lookup fails (Stripe answers 500), to test an unknown session state. */
const failingLookups = new Set<string>();
/** PaymentIntent statuses, for sessions a delayed payment method completed. */
const paymentIntents = new Map<string, string>();
let orderSeq = 0;
let sessionSeq = 0;

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (!url.startsWith("https://api.stripe.com/") && !url.startsWith("https://api.razorpay.com/")) return realFetch(input, init);
  const method = (init?.method ?? "GET").toUpperCase();
  const body = typeof init?.body === "string" ? init.body : "";
  providerCalls.push({ method, url, body });
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  if (url === "https://api.razorpay.com/v1/orders" && method === "POST") {
    const req = JSON.parse(body) as { amount: number; currency: string };
    return json(200, { id: `order_test_${++orderSeq}`, amount: req.amount, currency: req.currency });
  }
  const rp = /^https:\/\/api\.razorpay\.com\/v1\/payments\/([^/?]+)$/.exec(url);
  if (rp) {
    const p = rzpPayments.get(decodeURIComponent(rp[1]!));
    return p ? json(200, p) : json(404, { error: { code: "BAD_REQUEST_ERROR" } });
  }
  if (url === "https://api.stripe.com/v1/checkout/sessions" && method === "POST") {
    const form = new URLSearchParams(body);
    const id = `cs_test_${++sessionSeq}`;
    const session = {
      id,
      url: `https://checkout.stripe.test/${id}`,
      status: "open",
      payment_status: "unpaid",
      amount_total: Number(form.get("line_items[0][price_data][unit_amount]")),
      currency: form.get("line_items[0][price_data][currency]"),
      metadata: { invoiceId: form.get("metadata[invoiceId]") ?? undefined, tipId: form.get("metadata[tipId]") ?? undefined },
    };
    stripeSessions.set(id, session);
    return json(200, session);
  }
  const ex = /^https:\/\/api\.stripe\.com\/v1\/checkout\/sessions\/([^/?]+)\/expire$/.exec(url);
  if (ex && method === "POST") {
    const s = stripeSessions.get(decodeURIComponent(ex[1]!));
    if (!s || s.status !== "open") return json(400, { error: { message: "Only an open session can be expired" } });
    s.status = "expired";
    return json(200, s);
  }
  const ss = /^https:\/\/api\.stripe\.com\/v1\/checkout\/sessions\/([^/?]+)$/.exec(url);
  if (ss) {
    const id = decodeURIComponent(ss[1]!);
    if (failingLookups.has(id)) return json(500, { error: { message: "Stripe is having a bad day" } });
    const s = stripeSessions.get(id);
    return s ? json(200, s) : json(404, { error: { code: "resource_missing", message: "No such checkout.session" } });
  }
  const pip = /^https:\/\/api\.stripe\.com\/v1\/payment_intents\/([^/?]+)$/.exec(url);
  if (pip) {
    const id = decodeURIComponent(pip[1]!);
    const status = paymentIntents.get(id);
    return status ? json(200, { id, status }) : json(404, { error: { code: "resource_missing", message: "No such payment_intent" } });
  }
  if (url === "https://api.stripe.com/v1/customers" && method === "POST") return json(200, { id: "cus_test_1" });
  return json(404, { error: "unscripted provider call" });
}) as typeof fetch;

const { createMcpServer } = await import("../../src/mcp/server.js");
const { startHttpTransport } = await import("../../src/mcp/httpServer.js");
const { prisma } = await import("../../src/lib/prisma.js");

// Importing the app loads .env again (scripts/load-env-override.mjs), which can bring back
// real payment keys: clear them once more; each section below sets exactly what it needs.
for (const k of ["PAYMENTS_MODE", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) {
  delete process.env[k];
}
process.env.FEATURE_MARKETPLACE = "1";

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;

type Reply = { status: number; body: Record<string, any> };

async function call(path: string, opts: { method?: string; body?: unknown; bearer?: string; raw?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.body !== undefined || opts.raw !== undefined) headers["Content-Type"] = "application/json";
  if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
  const res = await fetch(`${base}/api/platform${path}`, {
    method: opts.method ?? (opts.body !== undefined || opts.raw !== undefined ? "POST" : "GET"),
    headers,
    body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  let body: Record<string, any> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, any>) : {};
  } catch {
    /* not JSON */
  }
  return { status: res.status, body };
}

const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
let seq = 0;

async function account(role: "PATIENT" | "DOCTOR", tag: string): Promise<{ id: string; token: string }> {
  const email = `pay_${stamp}_${tag}_${seq++}@example.test`;
  const r = await call("/auth/register", {
    body: { email, password: "StrongPass!123", name: `Pay ${tag}`, role, specialty: "General Physician" },
    headers: { "X-Auth-Mode": "bearer" },
  });
  if (r.status !== 201 || !r.body.token) throw new Error(`register ${tag}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: String(r.body.userId), token: String(r.body.token) };
}

const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

async function dueInvoice(patientId: string, amount = 750): Promise<string> {
  const inv = await prisma.platformInvoice.create({
    data: { patientId, type: "CONSULTATION", description: "Consultation (payments test)", amount, currency: "INR", status: "DUE" },
  });
  return inv.id;
}

const invoiceStatus = async (id: string) => (await prisma.platformInvoice.findUniqueOrThrow({ where: { id } })).status;
const tipStatus = async (id: string) => (await prisma.platformTip.findUniqueOrThrow({ where: { id } })).status;
const eventIds: string[] = [];

/**
 * The next interactive transaction fails part-way, as a database hiccup mid-webhook would:
 * inside it, one model method throws (after the event row was written), on its call number
 * skip + 1. calls lists the model methods the transaction ran, the failing one last.
 * undo restores the client (for safety; the patch removes itself on first use).
 */
function failInNextTransaction(model: string, method: string, skip = 0): { undo: () => void; calls: string[] } {
  // The client behind the exported proxy (src/lib/prisma.ts keeps it on globalThis).
  const client = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
  const original = client.$transaction as (arg: unknown, opts?: unknown) => Promise<unknown>;
  const calls: string[] = [];
  let restored = false;
  const undo = () => {
    if (restored) return;
    restored = true;
    delete client.$transaction;
    if (client.$transaction !== original) client.$transaction = original;
  };
  client.$transaction = (arg: unknown, opts?: unknown) => {
    undo();
    if (typeof arg !== "function") return original.call(client, arg, opts);
    const run = arg as (tx: unknown) => Promise<unknown>;
    return original.call(
      client,
      (tx: Record<string, unknown>) => {
        const delegate = tx[model] as Record<string | symbol, unknown>;
        let seen = 0;
        const failing = new Proxy(delegate, {
          get: (t, p) => {
            const value = Reflect.get(t, p);
            if (typeof value !== "function" || typeof p !== "string") return value;
            return async (...args: unknown[]) => {
              calls.push(p);
              if (p === method && seen++ === skip) throw new Error("forced failure (payments test)");
              return (value as (...a: unknown[]) => unknown).apply(t, args);
            };
          },
        });
        return run(new Proxy(tx, { get: (t, p) => (p === model ? failing : Reflect.get(t, p)) }));
      },
      opts
    );
  };
  return { undo, calls };
}

/** Runs fn and returns what it wrote with console.error (the server runs in this process). */
async function errorsLoggedBy<T>(fn: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => {
    lines.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(" "));
  };
  try {
    return { result: await fn(), logged: lines.join("\n") };
  } finally {
    console.error = original;
  }
}

const eventRows = (provider: string, eventId: string) => prisma.paymentEvent.count({ where: { provider, eventId } });

/** Notifications are written after the answer is sent: wait briefly for the newest one of a type. */
async function latestNotification(userId: string, type: string): Promise<{ title: string; body: string | null } | null> {
  for (let i = 0; i < 20; i++) {
    const n = await prisma.notification.findFirst({ where: { userId, type }, orderBy: { createdAt: "desc" } });
    if (n) return n;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

try {
  const doctor = await account("DOCTOR", "doctor");
  const patient = await account("PATIENT", "patient");
  const stranger = await account("PATIENT", "stranger");

  console.log("setup: consultation invoices");
  {
    const fee = await call("/profile", { method: "PUT", body: { fee: 750 }, bearer: doctor.token });
    check(fee.status === 200, "a doctor can set a whole-rupee fee");
    const booked = await call("/consultations/book", { body: { doctorId: doctor.id }, bearer: patient.token });
    check(booked.status === 200 || booked.status === 201, `booking a consultation works (${booked.status})`);
    const consultId = String(booked.body.consultation?.id);
    const stored = await prisma.consultation.findUnique({ where: { id: consultId }, select: { feeInr: true } });
    check(stored?.feeInr === 750, `the booking stores the agreed fee on the consultation (${stored?.feeInr})`);
    const listed = await call("/billing/invoices", { bearer: patient.token });
    check(
      booked.body.invoice === null && !(listed.body.invoices ?? []).some((i: { consultationId: string }) => i.consultationId === consultId),
      "a request the doctor has not accepted is not invoiced"
    );

    await call("/profile", { method: "PUT", body: { fee: 900 }, bearer: doctor.token });
    const accepted = await call(`/consultations/${consultId}/respond`, { body: { decision: "ACCEPT" }, bearer: doctor.token });
    check(accepted.status === 200, "the doctor accepts");
    const right = await prisma.platformInvoice.findMany({ where: { consultationId: consultId } });
    check(right.length === 1 && right[0]!.status === "DUE" && right[0]!.amount === 750, `accepting creates the invoice straight away, at the fee agreed at booking (₹${right[0]?.amount}, not the new ₹900)`);
    const firstVisit = right[0]!;

    // The per-patient lock: an accepted visit with no invoice yet, and four billing reads at once.
    const lockDoctor = await account("DOCTOR", "lock");
    const unbilled = await prisma.consultation.create({ data: { user1Id: patient.id, user2Id: lockDoctor.id, status: "ACTIVE", requestedById: patient.id, feeInr: 650 } });
    await Promise.all([
      call("/billing/invoices", { bearer: patient.token }),
      call("/billing/summary", { bearer: patient.token }),
      call("/billing/invoices", { bearer: patient.token }),
      call("/billing/summary", { bearer: patient.token }),
    ]);
    const raced = await prisma.platformInvoice.count({ where: { consultationId: unbilled.id } });
    check(raced === 1, `four billing reads at once, while the invoice is still missing, create it exactly once (${raced})`);
    check((await prisma.platformInvoice.count({ where: { consultationId: consultId } })) === 1, "billing reads add nothing for a visit already invoiced");

    // The same consultation row is reused: closed, booked again and declined, the first visit's invoice stays owed.
    const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();
    const closeAccepted = await call(`/consultations/${consultId}/close`, { method: "POST", bearer: patient.token });
    check(closeAccepted.status === 200 && closeAccepted.body.consultation?.status === "CLOSED", "an accepted (ACTIVE) consultation can be closed");
    const rebooked = await call("/consultations/book", { body: { doctorId: doctor.id, scheduledAt: tomorrow() }, bearer: patient.token });
    check(rebooked.body.consultation?.id === consultId && rebooked.body.consultation?.status === "REQUESTED", "booking again reopens the same consultation as a new request");
    const closeWaiting = await call(`/consultations/${consultId}/close`, { method: "POST", bearer: doctor.token });
    check(closeWaiting.status === 409 && closeWaiting.body.code === "not_active", "a request the doctor has not accepted cannot be closed (it would read as a finished visit)");
    const declinedAgain = await call(`/consultations/${consultId}/respond`, { body: { decision: "REJECT" }, bearer: doctor.token });
    check(
      declinedAgain.status === 200 && (await invoiceStatus(firstVisit.id)) === "DUE",
      "declining the new request leaves the earlier visit's unpaid invoice owed (not VOID)"
    );
    const closeDeclined = await call(`/consultations/${consultId}/close`, { method: "POST", bearer: patient.token });
    check(closeDeclined.status === 409, "a declined request cannot be closed either");
    const unbilledAfterDecline = await call("/billing/invoices", { bearer: patient.token });
    check(
      (unbilledAfterDecline.body.invoices as Array<{ consultationId: string }>).filter((i) => i.consultationId === consultId).length === 1,
      "the declined request adds no invoice"
    );
    await call("/consultations/book", { body: { doctorId: doctor.id, scheduledAt: tomorrow() }, bearer: patient.token });
    const startedAt = Date.now();
    await call(`/consultations/${consultId}/respond`, { body: { decision: "ACCEPT" }, bearer: doctor.token });
    const visits = await prisma.platformInvoice.findMany({ where: { consultationId: consultId }, orderBy: { createdAt: "asc" } });
    check(
      visits.map((i) => `${i.status}:${i.amount}`).join(",") === "DUE:750,DUE:900",
      `a second accepted visit on the same consultation gets its own invoice at its own fee (${visits.map((i) => `${i.status}:${i.amount}`).join(",")})`
    );
    check(Boolean(visits[1]) && visits[1]!.createdAt.getTime() >= startedAt - 5_000, "the new invoice is dated when the doctor accepted, not when the consultation was first opened");

    // Declined: an invoice made at booking by the old code (simulated here) is voided and never owed.
    const patient2 = await account("PATIENT", "declined");
    const req2 = await call("/consultations/book", { body: { doctorId: doctor.id }, bearer: patient2.token });
    const consult2 = String(req2.body.consultation?.id);
    const oldInvoice = await prisma.platformInvoice.create({
      data: { patientId: patient2.id, type: "CONSULTATION", description: "Consultation (booked before invoices waited for the doctor)", amount: 750, currency: "INR", status: "DUE", consultationId: consult2 },
    });
    const rejected = await call(`/consultations/${consult2}/respond`, { body: { decision: "REJECT" }, bearer: doctor.token });
    check(rejected.status === 200 && (await invoiceStatus(oldInvoice.id)) === "VOID", "declining voids the consultation's unpaid invoice");
    const sum2 = await call("/billing/summary", { bearer: patient2.token });
    const list2 = (await call("/billing/invoices", { bearer: patient2.token })).body.invoices as Array<{ id: string; status: string; consultationId: string }>;
    check(sum2.body.summary?.amountDue === 0 && sum2.body.summary?.total === 0 && sum2.body.summary?.allUpToDate === true, "a VOID invoice is neither due nor paid in the summary");
    check(list2.length === 1 && list2[0]!.id === oldInvoice.id && list2[0]!.status === "VOID", "the VOID invoice is listed as VOID and no new one is created for the declined request");
    const payVoid = await call("/billing/checkout", { body: { invoiceId: oldInvoice.id }, bearer: patient2.token });
    check(payVoid.status === 400 && payVoid.body.code === "invoice_void", "a VOID invoice cannot be paid (sandbox checkout refuses it)");
    const again = await call("/consultations/book", { body: { doctorId: doctor.id, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() }, bearer: patient2.token });
    await call(`/consultations/${consult2}/respond`, { body: { decision: "ACCEPT" }, bearer: doctor.token });
    const after2 = await prisma.platformInvoice.findMany({ where: { consultationId: consult2 }, orderBy: { status: "asc" } });
    check(
      again.status === 200 && after2.map((i) => `${i.status}:${i.amount}`).join(",") === "DUE:900,VOID:750",
      `booking again after a decline and being accepted is owed at today's fee (${after2.map((i) => `${i.status}:${i.amount}`).join(",")})`
    );

    // Only consultations the patient asked for are billed; older rows without a stored fee use the doctor's current one.
    const doctor2 = await account("DOCTOR", "doctor2");
    await call("/profile", { method: "PUT", body: { fee: 600 }, bearer: doctor2.token });
    const patient3 = await account("PATIENT", "legacyfee");
    const doctorOpened = await prisma.consultation.create({ data: { user1Id: doctor.id, user2Id: patient3.id, status: "ACTIVE", requestedById: doctor.id } });
    const olderRow = await prisma.consultation.create({ data: { user1Id: patient3.id, user2Id: doctor2.id, status: "ACTIVE", requestedById: patient3.id } });
    const list3 = (await call("/billing/invoices", { bearer: patient3.token })).body.invoices as Array<{ consultationId: string; amount: number }>;
    check(!list3.some((i) => i.consultationId === doctorOpened.id), "a consultation a doctor opened is not billed to the patient");
    check(list3.some((i) => i.consultationId === olderRow.id && i.amount === 600), "an older consultation without a stored fee is billed at the doctor's current fee");
  }

  console.log("\npayments off (roadmap test 16)");
  {
    const invoiceId = await dueInvoice(patient.id);
    const before = providerCalls.length;
    const routes: Array<[string, unknown]> = [
      ["/billing/checkout", { invoiceId }],
      ["/billing/verify", { sessionId: "cs_test_000000" }],
      ["/billing/portal", {}],
      ["/billing/sandbox/complete", { sessionId: "sbx_000000" }],
      ["/tips/order", { receiverId: doctor.id, amount: 100 }],
      ["/tips/verify", { tipId: "x", razorpay_order_id: "o", razorpay_payment_id: "p", razorpay_signature: "s" }],
      ["/tips/sandbox/complete", { tipId: "x", orderId: "sbx_0" }],
    ];
    const runAll = async (label: string) => {
      const statuses: string[] = [];
      for (const [path, body] of routes) {
        const r = await call(path, { body, bearer: patient.token });
        statuses.push(`${path}=${r.status}${r.body.code === "payments_unavailable" ? "" : `/${r.body.code}`}`);
        if (!(r.status === 503 && r.body.code === "payments_unavailable")) {
          check(false, `${label}: ${path} answers 503 payments_unavailable (got ${r.status} ${r.body.code})`);
          return;
        }
      }
      check(true, `${label}: every payment route answers 503 payments_unavailable`);
    };

    process.env.PAYMENTS_MODE = "disabled";
    process.env.STRIPE_SECRET_KEY = "sk_test_payments_suite";
    process.env.RAZORPAY_KEY_ID = "rzp_test_payments_suite";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_payments_suite";
    await runAll("PAYMENTS_MODE=disabled, even with keys present");

    process.env.NODE_ENV = "production";
    delete process.env.PAYMENTS_MODE;
    await runAll("production with keys but no PAYMENTS_MODE");
    process.env.PAYMENTS_MODE = "sandbox";
    await runAll("production asking for sandbox");
    process.env.PAYMENTS_MODE = "test";
    await runAll("production asking for test mode");
    process.env.NODE_ENV = "test";

    // A development process on a production database: test money never touches real patient data.
    const dbChoice = process.env.USE_PRODUCTION_DB;
    process.env.USE_PRODUCTION_DB = "1";
    process.env.PAYMENTS_MODE = "sandbox";
    await runAll("USE_PRODUCTION_DB=1 asking for sandbox");
    process.env.PAYMENTS_MODE = "test";
    await runAll("USE_PRODUCTION_DB=1 asking for test mode");
    delete process.env.PAYMENTS_MODE;
    await runAll("USE_PRODUCTION_DB=1 with no PAYMENTS_MODE (no sandbox default there)");
    const cfgProdDb = await call("/billing/config", { bearer: patient.token });
    check(cfgProdDb.body.payments?.provider === null && cfgProdDb.body.payments?.available === false, "billing config says payments are off on a production database");
    process.env.USE_PRODUCTION_DB = "2";
    process.env.PAYMENTS_MODE = "sandbox";
    await runAll("USE_PRODUCTION_DB=2 asking for sandbox");
    if (dbChoice === undefined) delete process.env.USE_PRODUCTION_DB;
    else process.env.USE_PRODUCTION_DB = dbChoice;

    check(providerCalls.length === before, "no call reached Stripe or Razorpay");
    check((await invoiceStatus(invoiceId)) === "DUE", "the invoice is still DUE");
    const paidTips = await prisma.platformTip.count({ where: { giverId: patient.id, status: "PAID" } });
    check(paidTips === 0, "no tip became PAID");
    for (const k of ["PAYMENTS_MODE", "STRIPE_SECRET_KEY", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"]) delete process.env[k];
  }

  console.log("\nsandbox test payments (default outside production)");
  {
    const cfg = await call("/billing/config", { bearer: patient.token });
    check(cfg.body.payments?.provider === "sandbox" && cfg.body.payments?.testMode === true && cfg.body.payments?.invoices === true, "billing config says: sandbox, test mode, invoices payable");
    const before = providerCalls.length;

    const invoiceId = await dueInvoice(patient.id, 900);
    const started = await call("/billing/checkout", { body: { invoiceId }, bearer: patient.token });
    check(started.status === 200 && started.body.sandbox === true && /^sbx_/.test(String(started.body.sessionId)) && started.body.amount === 900, "checkout opens a sandbox session for the invoice amount");
    check((await invoiceStatus(invoiceId)) === "DUE", "starting a test payment changes nothing yet");
    const sessionId = String(started.body.sessionId);
    const theirs = await call("/billing/sandbox/complete", { body: { sessionId }, bearer: stranger.token });
    check(theirs.status === 404, "someone else cannot complete it");
    const done = await call("/billing/sandbox/complete", { body: { sessionId }, bearer: patient.token });
    check(done.status === 200 && done.body.testPayment === true && (await invoiceStatus(invoiceId)) === "PAID", "the owner completes it and the invoice is PAID");
    const again = await call("/billing/sandbox/complete", { body: { sessionId }, bearer: patient.token });
    check(again.status === 409, "it cannot be completed twice");
    const listed = (await call("/billing/invoices", { bearer: patient.token })).body.invoices.find((i: { id: string }) => i.id === invoiceId);
    check(listed?.testPayment === true, "the invoice is labelled as a test payment");

    const order = await call("/tips/order", { body: { receiverId: doctor.id, amount: 150 }, bearer: patient.token });
    check(order.status === 200 && order.body.sandbox === true && /^sbx_/.test(String(order.body.orderId)), "a tip opens a sandbox order");
    const wrong = await call("/tips/sandbox/complete", { body: { tipId: order.body.tipId, orderId: "sbx_other" }, bearer: patient.token });
    check(wrong.status === 400 && wrong.body.code === "order_mismatch", "another order id is refused");
    const notMine = await call("/tips/sandbox/complete", { body: { tipId: order.body.tipId, orderId: order.body.orderId }, bearer: stranger.token });
    check(notMine.status === 404, "someone else cannot complete the tip");
    const tipDone = await call("/tips/sandbox/complete", { body: { tipId: order.body.tipId, orderId: order.body.orderId }, bearer: patient.token });
    check(tipDone.status === 200 && (await tipStatus(String(order.body.tipId))) === "PAID", "the giver completes the test tip");
    const tipAgain = await call("/tips/sandbox/complete", { body: { tipId: order.body.tipId, orderId: order.body.orderId }, bearer: patient.token });
    check(tipAgain.status === 409, "a test tip cannot be completed twice");
    const received = (await call("/tips/received", { bearer: doctor.token })).body.tips.find((t: { id: string }) => t.id === order.body.tipId);
    check(received?.testPayment === true, "the doctor sees it labelled as a test payment");
    const note = await latestNotification(doctor.id, "tip");
    check(Boolean(note && /^Test tip/.test(note.title) && /no money moved/.test(note.body ?? "")), `the doctor's notification says it is a test tip and no money moved (${note?.title} / ${note?.body})`);
    const tipInvoice = (await call("/billing/invoices", { bearer: patient.token })).body.invoices.find((i: { tipId: string | null }) => i.tipId === order.body.tipId);
    check(tipInvoice?.type === "TIP" && tipInvoice.testPayment === true, "the tip's billing row is labelled as a test payment too");
    const giverProfile = (await call("/profile", { bearer: patient.token })).body.stats;
    check(
      giverProfile?.tipsGivenCount === 0 && giverProfile?.tipsGivenTestCount === 1,
      `the profile counts the test tip apart, as the dashboard does (tipsGivenCount ${giverProfile?.tipsGivenCount}, tipsGivenTestCount ${giverProfile?.tipsGivenTestCount})`
    );
    const receiverTips = (await call("/profile", { bearer: doctor.token })).body.user?.tipsReceived as Array<{ id: string; status: string; testPayment: boolean }> | undefined;
    check(
      Boolean(receiverTips?.some((t) => t.id === order.body.tipId && t.testPayment === true)) && Boolean(receiverTips?.every((t) => t.status === "PAID")),
      "the doctor's profile lists only paid tips, the test tip labelled testPayment"
    );
    const summary = (await call("/billing/summary", { bearer: patient.token })).body.summary;
    check(summary?.total === 0 && summary?.testTotal === 1050, `test payments are not totalled as money paid (total ${summary?.total}, testTotal ${summary?.testTotal})`);
    check(providerCalls.length === before, "sandbox never calls a provider");
  }

  console.log("\ntip validation");
  {
    const bad = async (body: unknown, label: string) => {
      const r = await call("/tips/order", { body, bearer: stranger.token });
      check(r.status === 400, `${label} is refused (${r.status})`);
    };
    await bad({ receiverId: doctor.id, amount: 5001 }, "a tip above ₹5,000");
    await bad({ receiverId: doctor.id, amount: 1.5 }, "a fractional tip");
    await bad({ receiverId: doctor.id, amount: 0 }, "a zero tip");
    await bad({ receiverId: doctor.id, amount: "100" }, "an amount sent as text");
    const self = await call("/tips/order", { body: { receiverId: doctor.id, amount: 100 }, bearer: doctor.token });
    check(self.status === 400 && /yourself/i.test(String(self.body.error)), "a doctor cannot tip themself (the self-tip rule, not the role rule)");
    await bad({ receiverId: patient.id, amount: 100 }, "a tip to a patient");
  }

  console.log("\nRazorpay (roadmap test 15)");
  {
    process.env.PAYMENTS_MODE = "test";
    process.env.RAZORPAY_KEY_ID = "rzp_test_payments_suite";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_payments_suite";
    const secret = process.env.RAZORPAY_KEY_SECRET;
    const giver = await account("PATIENT", "rzp");
    const a = await call("/tips/order", { body: { receiverId: doctor.id, amount: 100 }, bearer: giver.token });
    const b = await call("/tips/order", { body: { receiverId: doctor.id, amount: 200 }, bearer: giver.token });
    check(a.status === 200 && Boolean(a.body.orderId) && Boolean(a.body.keyId) && !a.body.sandbox, "a tip creates a Razorpay order");
    const orderA = String(a.body.orderId);
    const tipA = String(a.body.tipId);
    const tipB = String(b.body.tipId);
    rzpPayments.set("pay_a", { id: "pay_a", order_id: orderA, amount: 10000, currency: "INR", status: "captured" });
    rzpPayments.set("pay_low", { id: "pay_low", order_id: orderA, amount: 100, currency: "INR", status: "captured" });

    const crossed = await call("/tips/verify", {
      body: { tipId: tipB, razorpay_order_id: orderA, razorpay_payment_id: "pay_a", razorpay_signature: hmac(secret, `${orderA}|pay_a`) },
      bearer: giver.token,
    });
    check(crossed.status === 400 && crossed.body.code === "order_mismatch", "a valid ₹100 payment cannot settle the ₹200 tip (order mismatch)");
    const badSig = await call("/tips/verify", {
      body: { tipId: tipA, razorpay_order_id: orderA, razorpay_payment_id: "pay_a", razorpay_signature: "0".repeat(64) },
      bearer: giver.token,
    });
    check(badSig.status === 400 && badSig.body.code === "bad_signature", "a forged signature is refused");
    const low = await call("/tips/verify", {
      body: { tipId: tipA, razorpay_order_id: orderA, razorpay_payment_id: "pay_low", razorpay_signature: hmac(secret, `${orderA}|pay_low`) },
      bearer: giver.token,
    });
    check(low.status === 400 && low.body.code === "amount_mismatch" && (await tipStatus(tipA)) === "CREATED", "a payment for a different amount is refused and the tip stays unpaid");
    const notMine = await call("/tips/verify", {
      body: { tipId: tipA, razorpay_order_id: orderA, razorpay_payment_id: "pay_a", razorpay_signature: hmac(secret, `${orderA}|pay_a`) },
      bearer: stranger.token,
    });
    check(notMine.status === 404, "someone else's tip is not found");
    const ok = await call("/tips/verify", {
      body: { tipId: tipA, razorpay_order_id: orderA, razorpay_payment_id: "pay_a", razorpay_signature: hmac(secret, `${orderA}|pay_a`) },
      bearer: giver.token,
    });
    check(ok.status === 200 && (await tipStatus(tipA)) === "PAID", "the matching payment settles the tip");
    const twice = await call("/tips/verify", {
      body: { tipId: tipA, razorpay_order_id: orderA, razorpay_payment_id: "pay_a", razorpay_signature: hmac(secret, `${orderA}|pay_a`) },
      bearer: giver.token,
    });
    check(twice.status === 409, "the same payment cannot settle it again");

    console.log("\nRazorpay webhook");
    const c = await call("/tips/order", { body: { receiverId: doctor.id, amount: 300 }, bearer: giver.token });
    const orderC = String(c.body.orderId);
    const tipC = String(c.body.tipId);
    const event = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_c", order_id: orderC, amount: 30000, currency: "INR", status: "captured" } } } });
    const evId = `evt_rzp_${stamp}`;
    eventIds.push(evId);
    const noSecret = await call("/billing/razorpay-webhook", { raw: event, headers: { "X-Razorpay-Event-Id": evId, "X-Razorpay-Signature": "x" } });
    check(noSecret.status === 503, "without a webhook secret the webhook refuses (503)");
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_webhook_payments_suite";
    const forged = await call("/billing/razorpay-webhook", { raw: event, headers: { "X-Razorpay-Event-Id": evId, "X-Razorpay-Signature": "0".repeat(64) } });
    check(forged.status === 400 && (await tipStatus(tipC)) === "CREATED", "a forged webhook is refused");
    const sig = hmac(process.env.RAZORPAY_WEBHOOK_SECRET, event);
    const good = await call("/billing/razorpay-webhook", { raw: event, headers: { "X-Razorpay-Event-Id": evId, "X-Razorpay-Signature": sig } });
    check(good.status === 200 && (await tipStatus(tipC)) === "PAID", "a signed payment.captured settles the tip");
    await prisma.platformTip.update({ where: { id: tipC }, data: { status: "CREATED" } });
    const replay = await call("/billing/razorpay-webhook", { raw: event, headers: { "X-Razorpay-Event-Id": evId, "X-Razorpay-Signature": sig } });
    check(replay.status === 200 && replay.body.duplicate === true && (await tipStatus(tipC)) === "CREATED", "a replayed event id is ignored");

    console.log("\npaid-only counts");
    check((await tipStatus(tipB)) === "CREATED", "the unpaid ₹200 tip exists");
    const received = (await call("/tips/received", { bearer: doctor.token })).body.tips as Array<{ id: string }>;
    check(!received.some((t) => t.id === tipB || t.id === tipC), "a doctor's received tips list only paid tips");
    const given = (await call("/billing/tips", { bearer: giver.token })).body.tips as Array<{ id: string }>;
    check(given.length === 1 && given[0]!.id === tipA, "a patient's billing lists only paid tips");
    const profile = await call("/profile", { bearer: giver.token });
    check(profile.body.stats?.tipsGivenCount === 1, `the profile counts paid tips only (${profile.body.stats?.tipsGivenCount})`);
    const doctorProfile = (await call("/profile", { bearer: doctor.token })).body.user?.tipsReceived as Array<{ id: string }> | undefined;
    check(Boolean(doctorProfile) && !doctorProfile!.some((t) => t.id === tipB), "a doctor's profile does not list a tip that was started but never paid");

    console.log("\nRazorpay: only a captured payment is paid");
    const hookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET);
    // A giver of its own: the first one has spent most of its per-minute payment budget.
    const giver2 = await account("PATIENT", "rzp2");
    const verify = (tipId: string, orderId: string, paymentId: string) =>
      call("/tips/verify", {
        body: { tipId, razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: hmac(secret, `${orderId}|${paymentId}`) },
        bearer: giver2.token,
      });
    const d = await call("/tips/order", { body: { receiverId: doctor.id, amount: 120 }, bearer: giver2.token });
    const orderD = String(d.body.orderId);
    const tipD = String(d.body.tipId);
    rzpPayments.set("pay_auth", { id: "pay_auth", order_id: orderD, amount: 12000, currency: "INR", status: "authorized" });
    const authorized = await verify(tipD, orderD, "pay_auth");
    check(
      authorized.status === 202 && authorized.body.ok === true && authorized.body.pending === true && authorized.body.status === "CREATED" && (await tipStatus(tipD)) === "CREATED",
      `an authorized (not yet captured) payment answers 202 pending and the tip stays CREATED (${authorized.status})`
    );
    const e = await call("/tips/order", { body: { receiverId: doctor.id, amount: 130 }, bearer: giver2.token });
    rzpPayments.set("pay_failed", { id: "pay_failed", order_id: String(e.body.orderId), amount: 13000, currency: "INR", status: "failed" });
    const failedPay = await verify(String(e.body.tipId), String(e.body.orderId), "pay_failed");
    check(failedPay.status === 400 && failedPay.body.code === "payment_not_completed" && (await tipStatus(String(e.body.tipId))) === "CREATED", "a failed payment is refused and the tip stays unpaid");
    const capturedEvent = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_auth", order_id: orderD, amount: 12000, currency: "INR", status: "captured" } } } });
    const capId = `evt_rzp_cap_${stamp}`;
    eventIds.push(capId);
    const captured = await call("/billing/razorpay-webhook", {
      raw: capturedEvent,
      headers: { "X-Razorpay-Event-Id": capId, "X-Razorpay-Signature": hmac(hookSecret, capturedEvent) },
    });
    check(captured.status === 200 && (await tipStatus(tipD)) === "PAID", "the payment.captured webhook settles the authorized tip later");

    console.log("\nRazorpay webhook: a processing failure is retried");
    const f = await call("/tips/order", { body: { receiverId: doctor.id, amount: 140 }, bearer: giver2.token });
    const tipF = String(f.body.tipId);
    const fEvent = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_f", order_id: String(f.body.orderId), amount: 14000, currency: "INR", status: "captured" } } } });
    const fId = `evt_rzp_fail_${stamp}`;
    eventIds.push(fId);
    const fHeaders = { "X-Razorpay-Event-Id": fId, "X-Razorpay-Signature": hmac(hookSecret, fEvent) };
    // The read after the tip was marked paid fails: the event row and the tip change roll back together.
    const forced = failInNextTransaction("platformTip", "findUnique");
    const broken = await call("/billing/razorpay-webhook", { raw: fEvent, headers: fHeaders });
    forced.undo();
    check(forced.calls.join(",") === "findFirst,updateMany,findUnique", `the forced failure came after the tip was marked paid (${forced.calls.join(",")})`);
    check(
      broken.status === 500 && broken.body.code === "webhook_processing_failed" && (await tipStatus(tipF)) === "CREATED" && (await eventRows("razorpay", fId)) === 0,
      "a failure part-way answers 500 and rolls back the tip change and the event row together"
    );
    const retried = await call("/billing/razorpay-webhook", { raw: fEvent, headers: fHeaders });
    check(retried.status === 200 && retried.body.duplicate !== true && (await tipStatus(tipF)) === "PAID", "Razorpay's retry of the same event is then processed");
    for (const k of ["PAYMENTS_MODE", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) delete process.env[k];
  }

  console.log("\nStripe webhook (roadmap test 17)");
  {
    const invoiceId = await dueInvoice(patient.id, 750);
    const secret = "whsec_payments_suite";
    const now = () => Math.floor(Date.now() / 1000);
    const event = (id: string, obj: Record<string, unknown>) =>
      JSON.stringify({ id, type: "checkout.session.completed", data: { object: { id: "cs_test_hook", ...obj } } });
    const signed = (raw: string, ts = now(), key = secret) => `t=${ts},v1=${hmac(key, `${ts}.${raw}`)}`;
    const send = (raw: string, sig: string) => call("/billing/webhook", { raw, headers: { "Stripe-Signature": sig } });
    const paidObj = { payment_status: "paid", amount_total: 75000, currency: "inr", metadata: { invoiceId } };

    const e1 = `evt_${stamp}_1`;
    eventIds.push(e1, `evt_${stamp}_2`, `evt_${stamp}_3`, `evt_${stamp}_4`);
    const raw1 = event(e1, paidObj);
    const noSecret = await send(raw1, signed(raw1));
    check(noSecret.status === 503 && (await invoiceStatus(invoiceId)) === "DUE", "without STRIPE_WEBHOOK_SECRET nothing is accepted (503)");
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const stale = await send(raw1, signed(raw1, now() - 600));
    check(stale.status === 400 && stale.body.code === "webhook_stale" && (await invoiceStatus(invoiceId)) === "DUE", "a signature older than five minutes is refused");
    const forged = await send(raw1, signed(raw1, now(), "whsec_someone_else"));
    check(forged.status === 400 && (await invoiceStatus(invoiceId)) === "DUE", "a signature with another secret is refused");
    const unsignedish = await send(raw1, "");
    check(unsignedish.status === 400, "an unsigned event is refused");

    const rawUnpaid = event(`evt_${stamp}_2`, { ...paidObj, payment_status: "unpaid" });
    await send(rawUnpaid, signed(rawUnpaid));
    check((await invoiceStatus(invoiceId)) === "DUE", "a completed but unpaid session does not mark the invoice paid");
    const rawShort = event(`evt_${stamp}_3`, { ...paidObj, amount_total: 100 });
    await send(rawShort, signed(rawShort));
    check((await invoiceStatus(invoiceId)) === "DUE", "a session for a different amount does not mark it paid");

    const good = await send(raw1, signed(raw1));
    check(good.status === 200 && (await invoiceStatus(invoiceId)) === "PAID", "a signed, fresh, paid session at the billed amount marks it paid");
    await prisma.platformInvoice.update({ where: { id: invoiceId }, data: { status: "DUE" } });
    const replay = await send(raw1, signed(raw1));
    check(replay.status === 200 && replay.body.duplicate === true && (await invoiceStatus(invoiceId)) === "DUE", "the same event id again is ignored");
    const rotation = `t=${now()},v1=${"0".repeat(64)},v1=${hmac(secret, `${now()}.${event(`evt_${stamp}_4`, paidObj)}`)}`;
    const rotated = await send(event(`evt_${stamp}_4`, paidObj), rotation);
    check(rotated.status === 200, "during a secret rotation any matching v1 signature is accepted");

    console.log("\nStripe webhook: a processing failure is retried");
    {
      // A Stripe tip at the session's amount: the read after it was marked paid fails, so the
      // event row and the tip change roll back together.
      const failTip = await prisma.platformTip.create({ data: { giverId: patient.id, receiverId: doctor.id, amount: 750, currency: "INR", status: "CREATED" } });
      const failId = `evt_${stamp}_fail`;
      eventIds.push(failId);
      const rawFail = event(failId, { ...paidObj, payment_intent: "pi_test_fail", metadata: { tipId: failTip.id } });
      const forced = failInNextTransaction("platformTip", "findUnique", 1);
      const broken = await send(rawFail, signed(rawFail));
      forced.undo();
      check(forced.calls.join(",") === "findUnique,updateMany,findUnique", `the forced failure came after the tip was marked paid (${forced.calls.join(",")})`);
      check(
        broken.status === 500 && broken.body.code === "webhook_processing_failed" && (await tipStatus(failTip.id)) === "CREATED" && (await eventRows("stripe", failId)) === 0,
        "a failure part-way answers 500 and rolls back the tip change and the event row together"
      );
      const retried = await send(rawFail, signed(rawFail));
      check(retried.status === 200 && retried.body.duplicate !== true && (await tipStatus(failTip.id)) === "PAID", "Stripe's retry of the same event is then processed");
    }

    console.log("\nStripe webhook: a second payment for a paid invoice is reported");
    {
      const twiceInvoice = await dueInvoice(patient.id, 750);
      const firstId = `evt_${stamp}_twice1`;
      const secondId = `evt_${stamp}_twice2`;
      eventIds.push(firstId, secondId);
      const rawFirst = JSON.stringify({ id: firstId, type: "checkout.session.completed", data: { object: { id: "cs_test_first", payment_intent: "pi_first", ...paidObj, metadata: { invoiceId: twiceInvoice } } } });
      const rawSecond = JSON.stringify({ id: secondId, type: "checkout.session.completed", data: { object: { id: "cs_test_second", payment_intent: "pi_second", ...paidObj, metadata: { invoiceId: twiceInvoice } } } });
      await send(rawFirst, signed(rawFirst));
      const { result, logged } = await errorsLoggedBy(() => send(rawSecond, signed(rawSecond)));
      const kept = await prisma.platformInvoice.findUniqueOrThrow({ where: { id: twiceInvoice } });
      check(
        result.status === 200 && kept.status === "PAID" && kept.stripePaymentIntentId === "pi_first" && /already paid/.test(logged) && logged.includes("pi_second"),
        "a second paid session for the same invoice keeps the first payment and logs the second for a refund"
      );
    }

    console.log("\nStripe webhook: a VOID invoice is never paid");
    {
      const voided = await prisma.platformInvoice.create({
        data: { patientId: patient.id, type: "CONSULTATION", description: "Declined consultation (payments test)", amount: 750, currency: "INR", status: "VOID" },
      });
      const voidId = `evt_${stamp}_void`;
      eventIds.push(voidId);
      const rawVoid = event(voidId, { ...paidObj, payment_intent: "pi_test_void_paid", metadata: { invoiceId: voided.id } });
      const totalBefore = (await call("/billing/summary", { bearer: patient.token })).body.summary?.total;
      const hook = await send(rawVoid, signed(rawVoid));
      check(hook.status === 200 && (await invoiceStatus(voided.id)) === "VOID", "a paid session for a VOID invoice leaves it VOID");
      const row = ((await call("/billing/invoices", { bearer: patient.token })).body.invoices as Array<{ id: string; refundDue: boolean; status: string }>).find((i) => i.id === voided.id);
      const totalAfter = (await call("/billing/summary", { bearer: patient.token })).body.summary?.total;
      check(
        row?.status === "VOID" && row.refundDue === true && (await prisma.platformInvoice.findUniqueOrThrow({ where: { id: voided.id } })).stripePaymentIntentId === "pi_test_void_paid",
        "the payment is kept on the VOID invoice and its billing row says refundDue"
      );
      check(typeof totalBefore === "number" && totalAfter === totalBefore, `a refund-due payment is not counted as paid (total ${totalBefore} then ${totalAfter})`);
    }

    console.log("\nmarketplace parked: browser payment routes are gone, provider callbacks still settle");
    {
      const parkedInvoice = await dueInvoice(patient.id, 750);
      process.env.FEATURE_MARKETPLACE = "0";
      try {
        const checkout = await call("/billing/checkout", { body: { invoiceId: parkedInvoice }, bearer: patient.token });
        const tip = await call("/tips/order", { body: { receiverId: doctor.id, amount: 100 }, bearer: patient.token });
        check(checkout.status === 404 && tip.status === 404, `browser payment routes answer 404 while parked (${checkout.status}, ${tip.status})`);
        const parkedId = `evt_${stamp}_parked`;
        eventIds.push(parkedId);
        const rawParked = event(parkedId, { ...paidObj, metadata: { invoiceId: parkedInvoice } });
        const hook = await send(rawParked, signed(rawParked));
        check(hook.status === 200 && (await invoiceStatus(parkedInvoice)) === "PAID", "a correctly signed Stripe webhook still settles the invoice");
        const rzp = await call("/billing/razorpay-webhook", { raw: "{}", headers: { "X-Razorpay-Event-Id": "evt_none", "X-Razorpay-Signature": "x" } });
        check(rzp.status !== 404, `the Razorpay webhook is still mounted while parked (${rzp.status})`);
      } finally {
        process.env.FEATURE_MARKETPLACE = "1";
      }
    }
    delete process.env.STRIPE_WEBHOOK_SECRET;
  }

  console.log("\nStripe checkout and verify");
  {
    process.env.PAYMENTS_MODE = "test";
    process.env.STRIPE_SECRET_KEY = "sk_test_payments_suite";
    // A patient of its own: the earlier sections spent most of the shared patient's per-minute payment budget.
    const payer = await account("PATIENT", "stripe");
    const invoiceId = await dueInvoice(payer.id, 750);
    const before = providerCalls.filter((c) => c.method === "POST" && c.url.endsWith("/checkout/sessions")).length;
    const first = await call("/billing/checkout", { body: { invoiceId }, bearer: payer.token });
    const second = await call("/billing/checkout", { body: { invoiceId }, bearer: payer.token });
    const created = providerCalls.filter((c) => c.method === "POST" && c.url.endsWith("/checkout/sessions")).length - before;
    check(first.status === 200 && String(first.body.url).startsWith("https://checkout.stripe.test/"), "checkout returns Stripe's page");
    check(second.body.sessionId === first.body.sessionId && created === 1, "a second click reuses the open session (no second charge)");
    const sessionId = String(first.body.sessionId);
    stripeSessions.set(sessionId, { ...stripeSessions.get(sessionId)!, payment_status: "paid", amount_total: 100 });
    const mismatch = await call("/billing/verify", { body: { sessionId }, bearer: payer.token });
    check(mismatch.status === 400 && mismatch.body.code === "amount_mismatch" && (await invoiceStatus(invoiceId)) === "DUE", "verify refuses a session for a different amount");
    stripeSessions.set(sessionId, { ...stripeSessions.get(sessionId)!, amount_total: 75000 });
    const verified = await call("/billing/verify", { body: { sessionId }, bearer: payer.token });
    check(verified.status === 200 && (await invoiceStatus(invoiceId)) === "PAID", `verify marks it paid when Stripe says paid at the billed amount (${verified.status} ${verified.body.code ?? ""})`);

    console.log("\nStripe checkout with a stored session");
    const sessionCreates = () => providerCalls.filter((c) => c.method === "POST" && c.url === "https://api.stripe.com/v1/checkout/sessions").length;
    const checkout = (invoice: string, token: string) => call("/billing/checkout", { body: { invoiceId: invoice }, bearer: token });

    // Paid already (the webhook and the redirect have not landed yet): no second session.
    const payer2 = await account("PATIENT", "stripe2");
    const paidInv = await dueInvoice(payer2.id, 750);
    const opened = await checkout(paidInv, payer2.token);
    const paidSession = String(opened.body.sessionId);
    stripeSessions.set(paidSession, { ...stripeSessions.get(paidSession)!, status: "complete", payment_status: "paid", payment_intent: "pi_test_paid" });
    const beforePaid = sessionCreates();
    const already = await checkout(paidInv, payer2.token);
    check(
      already.status === 200 && already.body.alreadyPaid === true && !already.body.url && sessionCreates() === beforePaid && (await invoiceStatus(paidInv)) === "PAID",
      "a stored session that is complete and paid marks the invoice paid and answers alreadyPaid (no new session)"
    );

    // Unknown state: the stored session cannot be read, so no second session is opened.
    const unknownInv = await dueInvoice(payer2.id, 500);
    const firstTry = await checkout(unknownInv, payer2.token);
    failingLookups.add(String(firstTry.body.sessionId));
    const beforeUnknown = sessionCreates();
    const unknown = await checkout(unknownInv, payer2.token);
    failingLookups.clear();
    check(unknown.status === 502 && sessionCreates() === beforeUnknown && (await invoiceStatus(unknownInv)) === "DUE", "when the stored session cannot be read the answer is 502 and no second session is created");

    // Gone: Stripe has no such session under the current keys (404), a definite answer, so a new one is opened.
    const goneInv = await dueInvoice(payer2.id, 650);
    await prisma.platformInvoice.update({ where: { id: goneInv }, data: { stripeSessionId: `cs_test_from_other_keys_${stamp}` } });
    const beforeGone = sessionCreates();
    const gone = await checkout(goneInv, payer2.token);
    check(
      gone.status === 200 && sessionCreates() === beforeGone + 1 && String(gone.body.sessionId).startsWith("cs_test_") && stripeSessions.get(String(gone.body.sessionId))?.amount_total === 65000,
      `a stored session Stripe does not know (404) is replaced by a new one, not answered 502 forever (${gone.status})`
    );

    // Still settling: a delayed method completed the session but the money has not arrived.
    const payer4 = await account("PATIENT", "stripe4");
    const pendingInv = await dueInvoice(payer4.id, 700);
    const pendingSession = String((await checkout(pendingInv, payer4.token)).body.sessionId);
    stripeSessions.set(pendingSession, { ...stripeSessions.get(pendingSession)!, status: "complete", payment_status: "unpaid", payment_intent: "pi_test_processing" });
    paymentIntents.set("pi_test_processing", "processing");
    const beforePending = sessionCreates();
    const pending = await checkout(pendingInv, payer4.token);
    check(
      pending.status === 409 && pending.body.code === "payment_pending" && sessionCreates() === beforePending && (await invoiceStatus(pendingInv)) === "DUE",
      "while a delayed payment is still processing, checkout answers 409 payment_pending and opens no second session"
    );
    paymentIntents.set("pi_test_processing", "requires_payment_method");
    const retry = await checkout(pendingInv, payer4.token);
    check(retry.status === 200 && sessionCreates() === beforePending + 1 && retry.body.sessionId !== pendingSession, "once that payment failed, the patient can pay again with a new session");

    // Open but not reusable: expired first, then replaced.
    const payer3 = await account("PATIENT", "stripe3");
    const changedInv = await dueInvoice(payer3.id, 750);
    const s1 = String((await checkout(changedInv, payer3.token)).body.sessionId);
    await prisma.platformInvoice.update({ where: { id: changedInv }, data: { amount: 800 } });
    const r2 = await checkout(changedInv, payer3.token);
    const s2 = String(r2.body.sessionId);
    const expired = (id: string) => providerCalls.filter((c) => c.method === "POST" && c.url === `https://api.stripe.com/v1/checkout/sessions/${id}/expire`).length;
    check(
      r2.status === 200 && s2 !== s1 && expired(s1) === 1 && stripeSessions.get(s1)?.status === "expired" && stripeSessions.get(s2)?.amount_total === 80000,
      "an open session for an old amount is expired before a new one is created at the new amount"
    );
    stripeSessions.set(s2, { ...stripeSessions.get(s2)!, expires_at: Math.floor(Date.now() / 1000) + 60 });
    const r3 = await checkout(changedInv, payer3.token);
    check(r3.status === 200 && String(r3.body.sessionId) !== s2 && stripeSessions.get(s2)?.status === "expired", "an open session about to expire is expired and replaced");

    // VOID: never payable, whichever way the payment arrives.
    const voidInv = await prisma.platformInvoice.create({
      data: { patientId: payer3.id, type: "CONSULTATION", description: "Declined consultation (payments test)", amount: 750, currency: "INR", status: "VOID" },
    });
    const voidCheckout = await checkout(voidInv.id, payer3.token);
    check(voidCheckout.status === 400 && voidCheckout.body.code === "invoice_void", "Stripe checkout refuses a VOID invoice");
    stripeSessions.set("cs_test_void_paid", { id: "cs_test_void_paid", url: null, status: "complete", payment_status: "paid", amount_total: 75000, currency: "inr", metadata: { invoiceId: voidInv.id } });
    const voidVerify = await call("/billing/verify", { body: { sessionId: "cs_test_void_paid" }, bearer: payer3.token });
    check(voidVerify.status === 409 && voidVerify.body.code === "invoice_void" && (await invoiceStatus(voidInv.id)) === "VOID", "verify refuses a paid session for a VOID invoice");
    const voidRow = ((await call("/billing/invoices", { bearer: payer3.token })).body.invoices as Array<{ id: string; refundDue: boolean }>).find((i) => i.id === voidInv.id);
    check(voidVerify.body.refundDue === true && voidRow?.refundDue === true, "verify keeps that payment on the VOID invoice as a refund due");

    console.log("\ndeclining closes the Stripe page of the request's invoice");
    {
      // Invoices made for a request before the doctor answered (older rows did this at booking).
      const doctorD = await account("DOCTOR", "decliner");
      await call("/profile", { method: "PUT", body: { fee: 750 }, bearer: doctorD.token });
      const requestWithPage = async (tag: string, session: Record<string, unknown>) => {
        const p = await account("PATIENT", tag);
        const booked = await call("/consultations/book", { body: { doctorId: doctorD.id }, bearer: p.token });
        const consultationId = String(booked.body.consultation?.id);
        const sessionId = `cs_test_${tag}_${stamp}`;
        const inv = await prisma.platformInvoice.create({
          data: { patientId: p.id, type: "CONSULTATION", description: "Consultation (payments test)", amount: 750, currency: "INR", status: "DUE", consultationId, stripeSessionId: sessionId },
        });
        stripeSessions.set(sessionId, { id: sessionId, url: `https://checkout.stripe.test/${sessionId}`, amount_total: 75000, currency: "inr", metadata: { invoiceId: inv.id }, ...session });
        return { consultationId, invoiceId: inv.id, sessionId };
      };
      const open = await requestWithPage("declopen", { status: "open", payment_status: "unpaid" });
      const declinedOpen = await call(`/consultations/${open.consultationId}/respond`, { body: { decision: "REJECT" }, bearer: doctorD.token });
      check(
        declinedOpen.status === 200 && (await invoiceStatus(open.invoiceId)) === "VOID" && stripeSessions.get(open.sessionId)?.status === "expired",
        "the open Checkout page is expired and the invoice voided, so nobody can pay for the declined request"
      );
      const paid = await requestWithPage("declpaid", { status: "complete", payment_status: "paid", payment_intent: "pi_test_paid_before_decline" });
      const declinedPaid = await call(`/consultations/${paid.consultationId}/respond`, { body: { decision: "REJECT" }, bearer: doctorD.token });
      check(
        declinedPaid.status === 200 && (await invoiceStatus(paid.invoiceId)) === "PAID",
        "an invoice already paid through its page is recorded as PAID, not voided (money moved for it)"
      );
    }
    for (const k of ["PAYMENTS_MODE", "STRIPE_SECRET_KEY"]) delete process.env[k];
  }

  console.log("\ntest and legacy payments are labelled and never totalled as money");
  {
    // Rows from before Phase 3c: an invoice the old checkout marked PAID with a sim_ id, and a
    // tip marked PAID with no payment id. No provider confirmed either.
    const doctor3 = await account("DOCTOR", "earner");
    const giver3 = await account("PATIENT", "legacy");
    const tip = (amount: number, gatewayPaymentId: string | null, status = "PAID") =>
      prisma.platformTip.create({ data: { giverId: giver3.id, receiverId: doctor3.id, amount, currency: "INR", status, gatewayPaymentId } });
    const legacyTip = await tip(40, null);
    const sandboxTip = await tip(60, "sandbox_payments_suite");
    const realTip = await tip(100, "pay_real_payments_suite");
    await tip(500, null, "CREATED");
    const invoice = (amount: number, ids: { stripeSessionId?: string; stripePaymentIntentId?: string }) =>
      prisma.platformInvoice.create({ data: { patientId: giver3.id, type: "CONSULTATION", description: "Consultation (payments test)", amount, currency: "INR", status: "PAID", ...ids } });
    const simPi = await invoice(300, { stripePaymentIntentId: "sim_1700000000000" });
    const simSession = await invoice(200, { stripeSessionId: "sim_session_payments_suite" });
    // The old invoice sync wrote a closed consultation as PAID with no payment at all.
    const noPayment = await invoice(150, {});
    const realInv = await invoice(250, { stripeSessionId: "cs_test_real", stripePaymentIntentId: "pi_test_real" });

    const earnings = (await call("/earnings", { bearer: doctor3.token })).body;
    check(
      earnings.total === 100 && earnings.thisMonth === 100 && earnings.count === 1 && earnings.avg === 100 && earnings.testCount === 2 && earnings.testTotal === 100,
      `earnings count real tips only and report tests apart (total ${earnings.total}, count ${earnings.count}, testCount ${earnings.testCount}, testTotal ${earnings.testTotal})`
    );
    check(
      (earnings.tips as Array<{ amount: number; testPayment: boolean }>).filter((t) => t.testPayment).map((t) => t.amount).sort().join(",") === "40,60",
      "the sandbox and legacy tips are labelled in the earnings list"
    );
    const received = (await call("/tips/received", { bearer: doctor3.token })).body;
    const flag = (rows: Array<{ id: string; testPayment: boolean }>, id: string) => rows.find((r) => r.id === id)?.testPayment;
    check(received.total === 100 && received.testTotal === 100, `received tips total real money only (total ${received.total}, testTotal ${received.testTotal})`);
    check(flag(received.tips, legacyTip.id) === true && flag(received.tips, sandboxTip.id) === true && flag(received.tips, realTip.id) === false, "received tips label the legacy and sandbox rows as test payments");
    const dash = (await call("/dashboard", { bearer: doctor3.token })).body.stats;
    check(dash?.tipsReceivedTotal === 100 && dash?.tipsReceivedCount === 1, `the dashboard totals real tips only (${dash?.tipsReceivedTotal}, ${dash?.tipsReceivedCount})`);
    const given = (await call("/billing/tips", { bearer: giver3.token })).body.tips;
    check(flag(given, legacyTip.id) === true && flag(given, sandboxTip.id) === true && flag(given, realTip.id) === false, "the giver's tip list labels them the same way");

    const invoices = (await call("/billing/invoices", { bearer: giver3.token })).body.invoices as Array<{ id: string; tipId: string | null; testPayment: boolean }>;
    const byTip = (id: string) => invoices.find((i) => i.tipId === id)?.testPayment;
    check(flag(invoices, simPi.id) === true && flag(invoices, simSession.id) === true && flag(invoices, realInv.id) === false, "invoices paid by the old sim_ checkout are labelled as test payments");
    check(flag(invoices, noPayment.id) === true, "an invoice marked PAID with no payment id at all (the old invoice sync) is labelled as a test payment");
    check(byTip(legacyTip.id) === true && byTip(sandboxTip.id) === true && byTip(realTip.id) === false, "tip billing rows take their label from the tip (a tip invoice has no payment id of its own)");
    const summary = (await call("/billing/summary", { bearer: giver3.token })).body.summary;
    check(
      summary?.total === 350 && summary?.breakdown?.CONSULTATION === 250 && summary?.breakdown?.TIP === 100 && summary?.testTotal === 750,
      `the billing summary totals confirmed payments only (total ${summary?.total}, testTotal ${summary?.testTotal})`
    );
  }

  console.log("\ndoctor fee bounds");
  {
    for (const fee of [-1, 1.5, 100_001, "500"]) {
      const r = await call("/profile", { method: "PUT", body: { fee }, bearer: doctor.token });
      check(r.status === 400, `fee ${JSON.stringify(fee)} is refused`);
    }
    const free = await call("/profile", { method: "PUT", body: { fee: 0 }, bearer: doctor.token });
    check(free.status === 200, "a free consultation (fee 0) is allowed");
  }

  console.log("\npayment rate limit");
  {
    const busy = await account("PATIENT", "limit");
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await call("/tips/order", { body: { receiverId: doctor.id, amount: 10 }, bearer: busy.token })).status);
    check(statuses.slice(0, 10).every((s) => s === 200) && statuses[10] === 429, `the eleventh payment request in a minute is 429 (${statuses.join(",")})`);
  }
} catch (e) {
  failed++;
  console.log(`  FAIL  unexpected error: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  const removed = await prisma.platformUser.deleteMany({ where: { email: { startsWith: `pay_${stamp}_` } } }).catch(() => ({ count: -1 }));
  await prisma.paymentEvent.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
  console.log(`\n(cleaned up ${removed.count} test accounts)`);
  await running.close();
  await prisma.$disconnect();
}

console.log(failed === 0 ? "\n✓ payment checks passed" : `\n✗ ${failed} payment check(s) failed`);
process.exit(failed ? 1 : 0);
