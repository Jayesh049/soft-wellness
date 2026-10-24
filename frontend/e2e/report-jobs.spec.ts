import { deflateSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { freshSharedToken } from "./platform-session";

/**
 * Report uploads with no size or page cap, read as background jobs: the
 * analyzer page sends the PDF itself to POST /api/report/jobs, shows "Reading
 * page N of M" while a scan is read, can cancel, refuses a scan it could not
 * read (never an empty all-clear), and the Next proxy passes a body over its
 * old 10 MB default in full.
 *
 * The PDFs are made here, by hand (the root tests/helpers/pdfFixtures.ts is an
 * ES module of the backend package and is not loaded by this runner). A scan
 * is a page of made-up results drawn on the browser's own canvas at 150 dpi,
 * deflated, and shown on every page of an image-only PDF. Scans need the
 * backend's OCR; the cap-free proxy check needs nothing else.
 */

const LAB_ROWS = [
  "Hemoglobin 10.8 g/dL 13.0 - 17.0",
  "Total Cholesterol 248 mg/dL 0 - 200",
  "LDL Cholesterol 168 mg/dL 0 - 100",
  "HDL Cholesterol 36 mg/dL 40 - 60",
  "Triglycerides 212 mg/dL 0 - 150",
  "Fasting Glucose 134 mg/dL 70 - 100",
  "Creatinine 1.0 mg/dL 0.7 - 1.3",
  "TSH 2.1 uIU/mL 0.4 - 4.0"
];
const HEADER = ["City Diagnostic Laboratory", "Age: 45 Years   Sex: Male", "", "Test Result Unit Reference Range"];

type PdfObject = string | Buffer;

function assemble(objects: PdfObject[]): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  let length = parts[0]!.length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(length);
    const chunk = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`, "latin1"),
      typeof body === "string" ? Buffer.from(body, "latin1") : body,
      Buffer.from("\nendobj\n", "latin1")
    ]);
    parts.push(chunk);
    length += chunk.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

function stream(dictionary: string, data: Buffer | string): Buffer {
  const bytes = typeof data === "string" ? Buffer.from(data, "latin1") : data;
  return Buffer.concat([Buffer.from(`<< ${dictionary} /Length ${bytes.length} >>\nstream\n`, "latin1"), bytes, Buffer.from("\nendstream", "latin1")]);
}

/** A searchable report of `pages` pages, the results on page 1; `padding` bytes ride in an unused object. */
function textPdf(pages: number, padding = 0): Buffer {
  const objects: PdfObject[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  objects.push(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  for (let p = 1; p <= pages; p++) {
    const lines = p === 1 ? [...HEADER, ...LAB_ROWS] : [HEADER[0]!, `Page ${p} of ${pages}`, "Interpretation notes continue on this page."];
    const content = `BT\n/F1 11 Tf\n${lines.map((l, i) => `1 0 0 1 54 ${740 - i * 16} Tm (${l}) Tj`).join("\n")}\nET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + (p - 1) * 2} 0 R >>`);
    objects.push(stream("", content));
  }
  if (padding) objects.push(stream("", Buffer.alloc(padding, 0x30)));
  return assemble(objects);
}

/** Pages with nothing on them: no text layer, nothing for OCR to read. */
function blankPdf(pages: number): Buffer {
  const objects: PdfObject[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  objects.push(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(" ")}] /Count ${pages} >>`);
  for (let i = 0; i < pages; i++) objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>");
  return assemble(objects);
}

/** An image-only scan of `pages` pages: the results drawn once at 150 dpi on the page's canvas, in grey. */
async function scanPdf(page: Page, pages: number): Promise<Buffer> {
  const width = 1275;
  const height = 1650;
  const grayBase64 = await page.evaluate(
    ({ lines, width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#000000";
      ctx.font = "26px Arial, Helvetica, sans-serif";
      lines.forEach((line, i) => ctx.fillText(line, 110, 140 + i * 44));
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const gray = new Uint8Array(width * height);
      for (let p = 0, q = 0; q < gray.length; p += 4, q++) gray[q] = Math.round(0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!);
      let binary = "";
      for (let i = 0; i < gray.length; i += 0x8000) binary += String.fromCharCode(...gray.subarray(i, i + 0x8000));
      return btoa(binary);
    },
    { lines: [...HEADER, ...LAB_ROWS], width, height }
  );
  const objects: PdfObject[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  objects.push(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${5 + i} 0 R`).join(" ")}] /Count ${pages} >>`);
  objects.push(
    stream(
      `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,
      deflateSync(Buffer.from(grayBase64, "base64"))
    )
  );
  objects.push(stream("", "q 612 0 0 792 0 0 cm /Im0 Do Q"));
  for (let i = 0; i < pages; i++) objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 3 0 R >> >> /Contents 4 0 R >>");
  return assemble(objects);
}

/**
 * The file input is in the server HTML, so a file can be set before the page
 * has hydrated, and that change is never seen. Retried until the page shows
 * the file it took (its name stays on the file card, error or not).
 */
async function upload(page: Page, name: string, buffer: Buffer) {
  await expect(async () => {
    await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "application/pdf", buffer });
    await expect(page.locator(".ds-file__name").filter({ hasText: name })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test.describe("report uploads as background jobs", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/report");
    await page.evaluate(() => {
      sessionStorage.removeItem("report_active_job");
      sessionStorage.removeItem("report_organ_session");
    });
  });

  test("a 150-page text PDF is read in full and opens the results", async ({ page }) => {
    await upload(page, "long-150.pdf", textPdf(150));
    await expect(page.getByText("Ready to analyze")).toBeVisible();
    await page.getByRole("button", { name: "Analyze report" }).click();
    await page.waitForURL(/\/report\/results\//, { timeout: 60_000 });
    const pages = await page.evaluate(() => JSON.parse(sessionStorage.getItem("report_organ_session") ?? "{}")?.analysisResult?.extracted?.pages);
    expect(pages).toBe(150);
  });

  test("a scan shows the page being read, then its results", async ({ page }) => {
    test.setTimeout(180_000);
    await upload(page, "scan-4.pdf", await scanPdf(page, 4));
    await page.getByRole("button", { name: "Analyze report" }).click();
    await expect(page.getByText(/Reading page \d of 4 \(scanned\)/).first()).toBeVisible({ timeout: 60_000 });
    // A clean scan opens the results; a line read less clearly asks to be checked first.
    const checkHeading = page.getByRole("heading", { name: "Check these lines against your paper report" });
    await Promise.race([page.waitForURL(/\/report\/results\//, { timeout: 150_000 }), checkHeading.waitFor({ timeout: 150_000 })]);
    const ocr = await page.evaluate(() => JSON.parse(sessionStorage.getItem("report_organ_session") ?? "{}")?.analysisResult?.input?.ocr);
    expect(ocr?.pagesRead).toBe(4);
  });

  test("a long scan can be cancelled while it is read", async ({ page }) => {
    test.setTimeout(120_000);
    await upload(page, "scan-12.pdf", await scanPdf(page, 12));
    await page.getByRole("button", { name: "Analyze report" }).click();
    await expect(page.getByText(/Reading page \d+ of 12 \(scanned\)/).first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("Cancelled. Nothing was saved.")).toBeVisible();
    await expect(page).toHaveURL(/\/report$/);
    expect(await page.evaluate(() => sessionStorage.getItem("report_active_job"))).toBeNull();
  });

  test("a scan with nothing readable is refused, never shown as an all-clear", async ({ page }) => {
    test.setTimeout(120_000);
    await upload(page, "blank-scan.pdf", blankPdf(2));
    await page.getByRole("button", { name: "Analyze report" }).click();
    await expect(page.getByText("We couldn’t analyze this report")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/No text could be read from this scan|text reader is switched off|cannot be read on the server/)).toBeVisible();
    await expect(page).toHaveURL(/\/report$/);
    expect(await page.evaluate(() => sessionStorage.getItem("report_organ_session"))).toBeNull();
  });

  test("a file that is not a PDF is refused in the browser", async ({ page }) => {
    await upload(page, "notes.pdf", Buffer.from("these are notes, not a PDF"));
    // One plain message (it read "This file is not a PDF. Choose the lab report as a PDF file.").
    await expect(page.getByText("Only PDF files can be uploaded.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Analyze report" })).toBeDisabled();
  });

  test("an empty file is called empty, not a non-PDF", async ({ page }) => {
    await upload(page, "empty.pdf", Buffer.alloc(0));
    await expect(page.getByText("This file is empty. Choose your lab report PDF.")).toBeVisible();
    await expect(page.getByText("Only PDF files can be uploaded.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Analyze report" })).toBeDisabled();
  });
});

test.describe("report routes through the frontend proxy", () => {
  test("an 11 MB PDF reaches the job route in full", async ({ request }) => {
    test.setTimeout(120_000);
    const pdf = textPdf(1, 11 * 1024 * 1024);
    const started = await request.post("/api/report/jobs", { headers: { "Content-Type": "application/pdf" }, data: pdf });
    expect(started.status()).toBe(202);
    const { jobId } = (await started.json()) as { jobId: string };
    let view: { state: string; result?: { extracted: { pages?: number } }; error?: { message: string } } = { state: "queued" };
    for (let i = 0; i < 120 && !["done", "failed", "cancelled"].includes(view.state); i++) {
      await new Promise((r) => setTimeout(r, 500));
      view = (await (await request.get(`/api/report/jobs/${jobId}`)).json()) as typeof view;
    }
    expect(view.error?.message ?? "").toBe("");
    expect(view.state).toBe("done");
    expect(view.result?.extracted.pages).toBe(1);
  });

  test("the JSON route keeps its 10 MB cap and points to the job route", async ({ request }) => {
    const res = await request.post("/api/report/analyze", { data: { pdfBase64: "A".repeat(11 * 1024 * 1024) } });
    expect(res.status()).toBe(413);
    expect(((await res.json()) as { error: string }).error).toContain("POST /api/report/jobs");
  });

  test("someone else's job is not found", async ({ request }) => {
    const started = await request.post("/api/report/jobs", { headers: { "Content-Type": "application/pdf" }, data: textPdf(1) });
    const { jobId } = (await started.json()) as { jobId: string };
    expect((await request.get(`/api/report/jobs/${jobId}`)).status()).toBe(200);
    expect((await request.get("/api/report/jobs/00000000-0000-4000-8000-000000000000")).status()).toBe(404);
    // The signed-in test patient is another owner than this anonymous caller, from the same address.
    const token = await freshSharedToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    const peek = await request.get(`/api/report/jobs/${jobId}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(peek.status()).toBe(404);
  });
});
