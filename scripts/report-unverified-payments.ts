/**
 * Read-only report: PAID tips and PAID invoices that no payment provider
 * confirmed (roadmap BE-H5).
 *
 * Uses the same rules as every screen (isTestTip and isTestInvoice in
 * src/payments/mode.ts) and splits the rows into two groups:
 *   sandbox test payments    paid in sandbox mode ("sandbox_" payment ids, or
 *                            the invoice of such a tip); no money moved
 *   legacy unconfirmed rows  from before Phase 3c: marked PAID by the retired
 *                            simulated checkout ("sim_" ids) or with no payment
 *                            id at all; no provider record shows money moved
 * Each row is listed by its id, type, amount, currency and date only: no
 * names, emails, notes or other personal data.
 *
 * It never writes. Every read runs inside one READ ONLY transaction, so the
 * database itself would refuse a write. --apply changes nothing: it says so and
 * exits 1, because relabelling or removing payment rows needs the owner's
 * explicit approval and is not this script's job. The database host is printed
 * before anything is read.
 *
 * Run:   USE_PRODUCTION_DB=0 node scripts/run-env-cmd.mjs npx tsx scripts/report-unverified-payments.ts
 * Flags: --all    list every row (by default the first 100 of each group)
 *        --apply  refused: prints that nothing is changed and exits 1
 */
import "./load-env-override.mjs";
import { PrismaClient, type Prisma } from "@prisma/client";
import { isSandboxPaymentId, isTestInvoice, isTestTip, LEGACY_SIMULATED_PREFIX } from "../src/payments/mode.js";

const args = process.argv.slice(2);
if (args.includes("--apply")) {
  console.log(
    "--apply: nothing is changed. This report is read-only. Relabelling or removing payment rows needs the owner's explicit approval, and this script never does it."
  );
  process.exit(1);
}
const unknown = args.filter((a) => a !== "--all");
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(" ")}. Options: --all (list every row), --apply (refused).`);
  process.exit(1);
}
const LIST_LIMIT = args.includes("--all") ? Infinity : 100;
const PAGE = 500;

type Group = "sandbox" | "legacy";
type Row = { id: string; type?: string; amount: number; currency: string; createdAt: Date; reason: string };

function hostOf(url: string | undefined): string {
  try {
    return new URL(url ?? "").hostname || "(none)";
  } catch {
    return "(not a URL)";
  }
}

/** This report needs one connection; the local prisma dev server wedges when many pile up. */
function oneConnection(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set("connection_limit", "1");
    return u.toString();
  } catch {
    return url;
  }
}

/** Every PAID tip, in pages, with only the fields the rules read. */
async function paidTips(tx: Prisma.TransactionClient) {
  const rows = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await tx.platformTip.findMany({
      where: { status: "PAID" },
      select: { id: true, amount: true, currency: true, status: true, gatewayPaymentId: true, createdAt: true },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    rows.push(...page);
    if (page.length < PAGE) return rows;
    cursor = page[page.length - 1]!.id;
  }
}

/** Every PAID invoice with its tip's status and payment id, in pages. */
async function paidInvoices(tx: Prisma.TransactionClient) {
  const rows = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await tx.platformInvoice.findMany({
      where: { status: "PAID" },
      select: {
        id: true,
        type: true,
        amount: true,
        currency: true,
        status: true,
        stripeSessionId: true,
        stripePaymentIntentId: true,
        tipId: true,
        createdAt: true,
        tip: { select: { status: true, gatewayPaymentId: true } },
      },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    rows.push(...page);
    if (page.length < PAGE) return rows;
    cursor = page[page.length - 1]!.id;
  }
}

type PaidInvoice = Awaited<ReturnType<typeof paidInvoices>>[number];

/** Which group an unconfirmed invoice belongs to, and why; null when a provider confirmed it. */
function invoiceGroup(inv: PaidInvoice): { group: Group; reason: string } | null {
  if (!isTestInvoice(inv, inv.tip)) return null;
  if (isSandboxPaymentId(inv.stripePaymentIntentId)) return { group: "sandbox", reason: "sandbox test payment" };
  if (inv.tip && isSandboxPaymentId(inv.tip.gatewayPaymentId)) return { group: "sandbox", reason: "invoice of a sandbox test tip" };
  if (inv.stripeSessionId?.startsWith(LEGACY_SIMULATED_PREFIX) || inv.stripePaymentIntentId?.startsWith(LEGACY_SIMULATED_PREFIX)) {
    return { group: "legacy", reason: "retired simulated checkout" };
  }
  if (inv.tip) return { group: "legacy", reason: "invoice of a tip with no payment id" };
  return { group: "legacy", reason: "no payment id" };
}

function totals(rows: Row[]): string {
  const byCurrency = new Map<string, number>();
  for (const r of rows) byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + r.amount);
  return [...byCurrency].map(([currency, sum]) => `${sum.toLocaleString("en-IN")} ${currency}`).join(" + ") || "0";
}

function printGroup(title: string, note: string, rows: Row[]): void {
  console.log(`  ${title}: ${rows.length}${rows.length ? `, ${totals(rows)}` : ""}`);
  if (!rows.length) return;
  console.log(`    (${note})`);
  const sorted = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const r of sorted.slice(0, LIST_LIMIT)) {
    const type = r.type ? `  ${r.type.padEnd(12)}` : "";
    console.log(`    ${r.id}${type}  ${String(r.amount).padStart(7)} ${r.currency}  ${r.createdAt.toISOString()}  ${r.reason}`);
  }
  if (sorted.length > LIST_LIMIT) console.log(`    ... and ${sorted.length - LIST_LIMIT} more (--all lists every row)`);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  console.log(`Database host: ${hostOf(url)} (read only)`);
  if (!url) {
    console.error("DATABASE_URL is not set, so there is nothing to read.");
    process.exitCode = 1;
    return;
  }

  const prisma = new PrismaClient({ datasources: { db: { url: oneConnection(url) } }, log: ["error"] });
  try {
    const { tips, invoices } = await prisma.$transaction(
      async (tx) => {
        // Must be the first statement of the transaction: from here on the database refuses any write.
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return { tips: await paidTips(tx), invoices: await paidInvoices(tx) };
      },
      { maxWait: 30_000, timeout: 300_000 }
    );

    const tipRows: Record<Group, Row[]> = { sandbox: [], legacy: [] };
    for (const t of tips) {
      if (!isTestTip(t)) continue;
      const sandbox = isSandboxPaymentId(t.gatewayPaymentId);
      tipRows[sandbox ? "sandbox" : "legacy"].push({
        id: t.id,
        amount: t.amount,
        currency: t.currency,
        createdAt: t.createdAt,
        reason: sandbox ? "sandbox test payment" : "no payment id",
      });
    }

    const invoiceRows: Record<Group, Row[]> = { sandbox: [], legacy: [] };
    for (const inv of invoices) {
      const g = invoiceGroup(inv);
      if (!g) continue;
      invoiceRows[g.group].push({ id: inv.id, type: inv.type, amount: inv.amount, currency: inv.currency, createdAt: inv.createdAt, reason: g.reason });
    }

    const SANDBOX_NOTE = "sandbox mode: no money moved";
    const LEGACY_NOTE = "before Phase 3c: no provider record shows that money moved";
    console.log("");
    console.log(`PAID tips: ${tips.length} checked, ${tipRows.sandbox.length + tipRows.legacy.length} not confirmed by a provider`);
    printGroup("Sandbox test payments", SANDBOX_NOTE, tipRows.sandbox);
    printGroup("Legacy unconfirmed rows", LEGACY_NOTE, tipRows.legacy);
    console.log("");
    console.log(`PAID invoices: ${invoices.length} checked, ${invoiceRows.sandbox.length + invoiceRows.legacy.length} not confirmed by a provider`);
    printGroup("Sandbox test payments", SANDBOX_NOTE, invoiceRows.sandbox);
    printGroup("Legacy unconfirmed rows", LEGACY_NOTE, invoiceRows.legacy);
    console.log("");
    console.log("Nothing was changed.");
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
}

main().catch((e) => {
  console.error(`Report failed: ${(e as Error)?.message ?? String(e)}`);
  process.exitCode = 1;
});
