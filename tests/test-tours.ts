/**
 * Integrity tests for the guided-tour definitions (frontend/lib/tour/tours.ts).
 * Run:  npx tsx tests/test-tours.ts
 *
 * Ensures every tour is well-formed so the overlay never crashes:
 *  - tour ids are unique and non-empty, each has ≥1 step,
 *  - every step has a target selector, title, body and a known mascot,
 *  - optional fields (placement/navigate) are valid when present.
 */
const toursMod = (await import("../frontend/lib/tour/tours.js")) as any;
const typesMod = (await import("../frontend/lib/tour/types.js")) as any;
const artMod = (await import("../frontend/lib/section-keys.js")) as any;
const ALL_TOURS = (toursMod.ALL_TOURS ?? toursMod.default?.ALL_TOURS) as any[];
const MASCOT_KINDS = (typesMod.MASCOT_KINDS ?? typesMod.default?.MASCOT_KINDS) as string[];
const SECTION_KEYS = (artMod.SECTION_KEYS ?? artMod.default?.SECTION_KEYS) as string[];

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const PLACEMENTS = ["auto", "top", "bottom", "left", "right"];

check(Array.isArray(ALL_TOURS) && ALL_TOURS.length >= 4, `ALL_TOURS has the tours (${ALL_TOURS?.length})`);
check(Array.isArray(MASCOT_KINDS) && MASCOT_KINDS.length === 5, `MASCOT_KINDS has 5 mascots`);
check(Array.isArray(SECTION_KEYS) && SECTION_KEYS.length >= 16, `SECTION_KEYS covers every section (${SECTION_KEYS?.length})`);
const SECTION_SET = new Set(SECTION_KEYS);
for (const k of ["disease-hub", "chat", "report", "doctors", "consult", "earnings", "dashboard", "board"]) {
  check(SECTION_SET.has(k), `section art exists for "${k}"`);
}

const ids = new Set<string>();
for (const tour of ALL_TOURS) {
  check(typeof tour.id === "string" && tour.id.length > 0, `tour id present`);
  check(!ids.has(tour.id), `tour id unique: ${tour.id}`);
  ids.add(tour.id);
  check(Array.isArray(tour.steps) && tour.steps.length >= 1, `${tour.id}: has ≥1 step (${tour.steps?.length})`);
  tour.steps.forEach((s: any, i: number) => {
    const tag = `${tour.id}[${i}]`;
    check(typeof s.target === "string" && s.target.trim().length > 0, `${tag}: target selector`);
    check(typeof s.title === "string" && s.title.length > 0, `${tag}: title`);
    check(typeof s.body === "string" && s.body.length > 0, `${tag}: body`);
    check(MASCOT_KINDS.includes(s.mascot), `${tag}: mascot "${s.mascot}" is known`);
    if (s.art !== undefined) check(SECTION_SET.has(s.art), `${tag}: art "${s.art}" is a known section`);
    if (s.placement !== undefined) check(PLACEMENTS.includes(s.placement), `${tag}: placement valid`);
    if (s.navigate !== undefined) check(typeof s.navigate === "string" && s.navigate.length > 0, `${tag}: navigate key`);
  });
}

console.log(failed === 0 ? "\n✓ all tour-definition checks passed" : `\n✗ ${failed} tour check(s) failed`);
process.exit(failed ? 1 : 0);
