/**
 * The scan clarity gate, checked directly (src/report/ocr.ts and pdfText.ts):
 * - isValueLine: which OCR lines carry a lab value; header fields, lab, bill and
 *   sample numbers, dates, times and addresses do not;
 * - valueLinesOf and valueLineClarity on tesseract-shaped page data: the
 *   value lines' character-weighted confidence and the lines to check
 *   (lowConfidenceLines);
 * - checkScanClarity: a page mean below 75 is accepted when the value lines
 *   are clear, value lines read below 75 are refused, and a reading with no
 *   value line is refused on the report routes ("No lab values could be read")
 *   and judged by the page mean for the other callers;
 * - a PDF whose only text layer is a scanner app's stamp, read the way the
 *   report routes read (analyzeReportPdfBuffer, REPORT_ROUTE_EXTRACT): refused
 *   with OCR off, and with OCR on when no lab value is read, never analysed as
 *   an empty report; a real scan carrying the same stamp is still read. The
 *   other callers' default options keep their older answer.
 * Run: npx tsx tests/test-report-clarity-gate.ts   (a few seconds: two one-page OCR runs)
 */
import { UnprocessableInputError } from "../src/diseases/errors.js";
import { MIN_OCR_CONFIDENCE, MIN_VALUE_CONFIDENCE, isValueLine, valueLineClarity, valueLinesOf } from "../src/report/ocr.js";
import { checkScanClarity, extractTextFromPdfBuffer } from "../src/report/pdfText.js";
import { analyzeReportPdfBuffer } from "../src/report/reportJobs.js";
import { blankPdf, scanPdf } from "./helpers/pdfFixtures.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

/** What a call threw, or null when it returned. */
async function thrown(fn: () => unknown): Promise<(Error & { status?: number; code?: string }) | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e));
  }
}

const refusedWith = (e: Awaited<ReturnType<typeof thrown>>, re: RegExp) =>
  e instanceof UnprocessableInputError && e.status === 422 && e.code === "unprocessable_input" && re.test(e.message);

/** One OCR line as tesseract.js gives it in `blocks`: its text and words, each word at `confidence`. */
const ocrLine = (text: string, confidence: number) => ({
  text,
  words: text.split(/\s+/).filter(Boolean).map((w) => ({ text: w, confidence }))
});

/**
 * Add a scanner app's stamp ("Scanned with CamScanner", Helvetica 8 pt at the
 * page foot) to page object `page` as an incremental update, the way such apps
 * lay a short text layer over a page image. `resources` and `contents` are the
 * page's own; `next` is the first free object number.
 */
function withStamp(pdf: Buffer, page: number, resources: string, contents: string, next: number): Buffer {
  let out = pdf.toString("latin1");
  const previous = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(out)?.[1]);
  const font = next;
  const content = next + 1;
  const draw = "BT /Fs 8 Tf 1 0 0 1 420 18 Tm (Scanned with CamScanner) Tj ET";
  const objects: Array<[number, string]> = [
    [page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << ${resources} /Font << /Fs ${font} 0 R >> >> /Contents [${contents} ${content} 0 R] >>`],
    [font, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"],
    [content, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]
  ];
  if (!out.endsWith("\n")) out += "\n";
  const offsets: Array<[number, number]> = [];
  for (const [n, body] of objects) {
    offsets.push([n, Buffer.byteLength(out, "latin1")]);
    out += `${n} 0 obj\n${body}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out += "xref\n0 1\n0000000000 65535 f \n";
  for (const [n, offset] of offsets) out += `${n} 1\n${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${content + 1} /Root 1 0 R /Prev ${previous} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

console.log("isValueLine: lines that carry a lab value");
{
  const values = [
    "Hemoglobin 13.5 g/dL 13.0 - 17.0",
    "Platelet Count 250000 /cumm 150000 - 450000",
    "Total Leucocyte Count 7500 cells/cu.mm 4000 - 11000",
    "TSH 6.8 uIU/mL 0.4 - 4.0",
    "Progressive Motility (PR) 9% | >30%",
    "Vitamin B-12 450 pg/mL 200 - 900",
    "Cancer Antigen CA-125 35 U/mL 0 - 35",
    "Sex Hormone Binding Globulin 45 nmol/L 18 - 54"
  ];
  for (const line of values) check(isValueLine(line), `a value line: "${line}"`);
  const notValues = [
    "Age: 30 Years",
    "Age 32 Yrs",
    "Date: 24/06/2026",
    "Lab No 20260624113",
    "Lab No 4512",
    "Bill No: 778812",
    "Sample ID: S-20456",
    "Specimen No. 4521",
    "Printed on 24 Jun 2026 10:30",
    "Reported on June 24, 2026",
    "Plot 12, Sector 5, Noida 201301",
    "UHID 1234567",
    "Page 1 of 2",
    "CITY DIAGNOSTIC LABORATORY"
  ];
  for (const line of notValues) check(!isValueLine(line), `not a value line: "${line}"`);
}

console.log("\nvalue-line confidence and the lines to check");
{
  // One scanned page as tesseract.js reports it: a faint logo and a lab number
  // read badly, the results read well except one line.
  const page = {
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              ocrLine("CITY DIAGNOSTIC LABORATORY", 40),
              ocrLine("Age: 30 Years Sex: Male", 95),
              ocrLine("Lab No 4512", 30),
              ocrLine("Hemoglobin 13.5 g/dL 13.0 - 17.0", 92),
              ocrLine("TSH 6.8 uIU/mL 0.4 - 4.0", 60),
              ocrLine("Fasting Glucose 134 mg/dL 70 - 100", 90)
            ]
          }
        ]
      }
    ]
  };
  const lines = valueLinesOf(page);
  check(lines.map((l) => l.text).join(" | ") === "Hemoglobin 13.5 g/dL 13.0 - 17.0 | TSH 6.8 uIU/mL 0.4 - 4.0 | Fasting Glucose 134 mg/dL 70 - 100", `only the three result lines are value lines (${lines.length})`);
  const clarity = valueLineClarity(lines);
  // Characters per line: 27 at 92, 19 at 60, 28 at 90.
  const expected = (27 * 92 + 19 * 60 + 28 * 90) / (27 + 19 + 28);
  check(clarity.valueConfidence !== null && Math.abs(clarity.valueConfidence - expected) < 1e-9, `the value confidence is the character-weighted mean of the value lines (${clarity.valueConfidence?.toFixed(1)})`);
  check(clarity.valueLines === 3, "three value lines counted");
  check(clarity.lowConfidenceLines.join(" | ") === "TSH 6.8 uIU/mL 0.4 - 4.0", `the line read below ${MIN_VALUE_CONFIDENCE} is listed to check (${clarity.lowConfidenceLines.join(" | ")})`);
  const none = valueLineClarity(valueLinesOf({ blocks: [{ paragraphs: [{ lines: [ocrLine("Scanned with CamScanner", 91)] }] }] }));
  check(none.valueConfidence === null && none.valueLines === 0 && none.lowConfidenceLines.length === 0, "a page with no value line has no value confidence");
}

console.log("\ncheckScanClarity: the gate");
{
  const strict = true;
  check((await thrown(() => checkScanClarity({ meanConfidence: 70, valueConfidence: 83 }, strict))) === null, `a page mean of 70 (under ${MIN_OCR_CONFIDENCE}) is accepted when the value lines read at 83`);
  check((await thrown(() => checkScanClarity({ meanConfidence: 60, valueConfidence: MIN_VALUE_CONFIDENCE }, strict))) === null, `value lines exactly at ${MIN_VALUE_CONFIDENCE} are accepted`);
  const unclear = await thrown(() => checkScanClarity({ meanConfidence: 92, valueConfidence: 74.6 }, strict));
  check(refusedWith(unclear, /lines with lab values were read at 74 of 100/) && /Re-scan/.test(unclear?.message ?? ""), `value lines under ${MIN_VALUE_CONFIDENCE} are refused 422, even on a clear page, the score rounded down (${unclear?.message.slice(0, 70)})`);
  const noValues = await thrown(() => checkScanClarity({ meanConfidence: 95, valueConfidence: null }, strict));
  check(refusedWith(noValues, /^No lab values could be read from this scan\./), `the report routes refuse a reading with no value line (${noValues?.message.slice(0, 50)})`);
  const lenientLow = await thrown(() => checkScanClarity({ meanConfidence: 70, valueConfidence: null }, false));
  check(refusedWith(lenientLow, /OCR confidence 70 of 100/), "the other callers judge a reading with no value line by the page mean: 70 is refused");
  check((await thrown(() => checkScanClarity({ meanConfidence: 80, valueConfidence: null }, false))) === null, "and 80 is accepted");
}

console.log("\na scanner app's stamp is not a report");
{
  const stampOnly = withStamp(blankPdf(1), 3, "", "", 4);
  const stampedScan = withStamp(await scanPdf(1), 5, "/XObject << /Im0 3 0 R >>", "4 0 R", 6);
  const layer = await extractTextFromPdfBuffer(stampOnly);
  check(/Scanned with CamScanner/.test(layer.text) && layer.text.replace(/^-- \d+ of \d+ --$/gm, "").trim().length < 80, `the fixture's text layer is only the stamp ("${layer.text.replace(/\s+/g, " ").trim()}")`);

  process.env.OCR_ENABLED = "0";
  for (const [label, pdf] of [
    ["stamp only", stampOnly],
    ["a scan with a stamp", stampedScan]
  ] as Array<[string, Buffer]>) {
    const e = await thrown(() => analyzeReportPdfBuffer(pdf));
    check(refusedWith(e, /almost no text \(it looks like a scan\).*text reader is switched off/), `OCR off, ${label}: refused 422, not analysed (${e?.message.slice(0, 60)})`);
  }
  const blank = await thrown(() => analyzeReportPdfBuffer(blankPdf(1)));
  check(refusedWith(blank, /no text layer \(it looks like a scan\).*switched off/), "OCR off, no text layer at all: the older wording stays");
  const chat = await thrown(() => extractTextFromPdfBuffer(stampOnly));
  check(chat === null, "the other callers' default options keep their older answer (no refusal)");

  delete process.env.OCR_ENABLED; // on by default
  const started = Date.now();
  const stampRead = await thrown(() => analyzeReportPdfBuffer(stampOnly));
  if (stampRead && (stampRead as { status?: number }).status === 503) {
    check(false, `OCR could not run here (${stampRead.message}); see tests/test-report-ocr-path.ts for the likely causes`);
  } else {
    check(refusedWith(stampRead, /^No lab values could be read from this scan\./), `OCR on, stamp only: refused 422 (${stampRead?.message.slice(0, 50) ?? "analysed"})`);
    const { read, error } = await analyzeReportPdfBuffer(stampedScan).then(
      (answer) => ({ read: answer, error: null }),
      (e: unknown) => ({ read: null, error: e instanceof Error ? e : new Error(String(e)) })
    );
    check(error === null && Boolean(read?.input.ocr), `OCR on, a scan with a stamp is still read by OCR (${error?.message ?? `value confidence ${read?.input.ocr?.valueConfidence}`})`);
    check((read?.labCatalog.length ?? 0) >= 7, `and its lab rows are analysed (${read?.labCatalog.length ?? 0} rows)`);
  }
  console.log(`  (OCR runs took ${((Date.now() - started) / 1000).toFixed(1)} s)`);
}

console.log(failed ? `\n${failed} clarity gate check(s) failed` : "\nall clarity gate checks passed");
process.exit(failed ? 1 : 0);
