/**
 * The doctor marketplace, against a real in-process server and the local dev
 * database, with DigiLocker replaced by a scripted fake (no network):
 *   - FEATURE_MARKETPLACE=0 parks it: its routes answer 404 with or without a
 *     session, doctor sign-up answers 403, the signed payment webhooks stay
 *     mounted and /api/health reports marketplace false
 *   - unset (the default) it is on: its routes answer 401 without a session and
 *     work with one, doctor sign-up works, /api/health reports marketplace true
 *   - every marketplace rate limit answers 429 with Retry-After past its limit
 *     (small limits through the RATE_*_PER_MINUTE overrides) and is kept per user:
 *     another user on the same address still gets through; posts, comments and
 *     replies share one budget, the public image files fall back to the address
 *   - consultation messages share one limit across REST and the socket (the
 *     socket is driven over Engine.IO long-polling by hand, no client library)
 *   - /care-team/google-photo answers 204 with no body when there is no photo
 *   - DigiLocker (finding BE-42): start sets an httpOnly, SameSite=Lax bind
 *     cookie scoped to the callback path (Secure when the session cookies are);
 *     the callback refuses a sign-in without it, with a wrong or another
 *     doctor's one, after ten minutes, or a second time, and accepts the right one
 *   - boot warnings (never a refusal to start) for a DIGILOCKER_REDIRECT_URI that is
 *     not a URL or that the bind cookie cannot reach, and for RATE_*_PER_MINUTE
 *     values that are not whole numbers above 0
 * Every account it creates is deleted at the end.
 * Run:  USE_PRODUCTION_DB=0 npx tsx tests/security/test-marketplace.ts
 *       (or node scripts/run-env-cmd.mjs npx tsx tests/security/test-marketplace.ts)
 */

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

// Pick the database the way every command does (USE_PRODUCTION_DB=0 means the local one), so
// the suite also runs as plain `USE_PRODUCTION_DB=0 npx tsx tests/security/test-marketplace.ts`.
await import("../../scripts/load-env-override.mjs");

// Fixed, test-only configuration, set before the app modules read it.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "marketplace-test-secret-0123456789abcdef-0123456";
delete process.env.PLATFORM_JWT_SECRET;
delete process.env.TRUST_PROXY;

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

const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

// ---------------------------------------------------------------------------
// A scripted DigiLocker: every call is recorded, none leaves the machine.
// ---------------------------------------------------------------------------
const digilockerHosts = new Set(["api.digitallocker.gov.in"]);
const digilockerCalls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (!parsed || !digilockerHosts.has(parsed.hostname)) return realFetch(input, init);
  digilockerCalls.push(url);
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  if (parsed.pathname.endsWith("/token")) return json(200, { access_token: `dl_access_${stamp}` });
  if (parsed.pathname.endsWith("/api/user")) return json(200, { sub: `dl_user_${stamp}` });
  if (parsed.pathname.endsWith("/api/issued")) return json(200, { items: [{ name: "MBBS Degree", uri: `in.gov.test.degree-${stamp}` }] });
  return json(404, { error: "unscripted DigiLocker call" });
}) as typeof fetch;

const { createMcpServer } = await import("../../src/mcp/server.js");
const { startHttpTransport } = await import("../../src/mcp/httpServer.js");
const { prisma } = await import("../../src/lib/prisma.js");
const { checkEnv } = await import("../../src/config/env.js");
const { dayKeyLocal } = await import("../../src/care/careTipsDaily.js");

// Importing the app loads .env again (scripts/load-env-override.mjs): set every value
// this suite depends on once more. No payment provider, no Google key (photos answer
// 204 and nothing reaches Google), default cookie flags, marketplace on by default.
for (const k of [
  "PAYMENTS_MODE",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "GOOGLE_MAPS_API_KEY",
  "GOOGLE_PLACES_API_KEY",
  "SESSION_COOKIE_SECURE",
  "SESSION_COOKIE_SAMESITE",
  "PLATFORM_ADMIN_EMAILS",
  "FEATURE_MARKETPLACE",
]) {
  delete process.env[k];
}
for (const k of Object.keys(process.env)) if (/^RATE_[A-Z_]+_PER_MINUTE$/.test(k)) delete process.env[k];
process.env.DIGILOCKER_CLIENT_ID = "dl-test-client";
process.env.DIGILOCKER_CLIENT_SECRET = "dl-test-secret";
process.env.DIGILOCKER_REDIRECT_URI = "http://localhost:3001/api/platform/doctors/digilocker/callback";
// src/api/digilocker.ts read these when it was imported; whatever they named is the fake's too.
for (const u of [process.env.DIGILOCKER_TOKEN_URL, process.env.DIGILOCKER_BASE_URL, process.env.DIGILOCKER_AUTH_URL]) {
  try {
    if (u?.trim()) digilockerHosts.add(new URL(u.trim()).hostname);
  } catch {
    /* not a URL: the module fell back to the official hosts */
  }
}

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;

type Reply = { status: number; body: Record<string, any>; text: string; headers: Headers };

/** A platform route (or a full /api path), with an optional Bearer token, cookie and JSON body. */
async function call(
  path: string,
  opts: { method?: string; body?: unknown; raw?: string; bearer?: string; cookie?: string; headers?: Record<string, string> } = {}
): Promise<Reply> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.body !== undefined || opts.raw !== undefined) headers["Content-Type"] = "application/json";
  if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
  if (opts.cookie) headers.Cookie = opts.cookie;
  const res = await fetch(`${base}${path.startsWith("/api/") ? path : `/api/platform${path}`}`, {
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
  return { status: res.status, body, text, headers: res.headers };
}

let seq = 0;
const EMAIL_PREFIX = `mkt_${stamp}_`;

async function register(role: "PATIENT" | "DOCTOR", tag: string): Promise<Reply> {
  return call("/auth/register", {
    body: { email: `${EMAIL_PREFIX}${tag}_${seq++}@example.test`, password: "StrongPass!123", name: `Market ${tag}`, role, specialty: "General Physician" },
    headers: { "X-Auth-Mode": "bearer" },
  });
}

async function account(role: "PATIENT" | "DOCTOR", tag: string): Promise<{ id: string; token: string }> {
  const r = await register(role, tag);
  if (r.status !== 201 || !r.body.token) throw new Error(`register ${tag}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: String(r.body.userId), token: String(r.body.token) };
}

/** Marketplace routes as [method, path]; the last two are open without a session. */
const MARKETPLACE_ROUTES: Array<[string, string]> = [
  ["GET", "/doctors"],
  ["GET", "/doctors/verification-status"],
  ["GET", "/doctors/digilocker/start"],
  ["GET", "/care-team/organs"],
  ["GET", "/care-team/search-intent?q=kidney"],
  ["GET", "/care-team/match"],
  ["GET", "/care-team/google-photo?name=Test%20Hospital&city=Pune"],
  ["GET", "/board-leaves/daily"],
  ["GET", "/patients"],
  ["GET", "/posts"],
  ["POST", "/posts"],
  ["POST", "/posts/none/reply"],
  ["GET", "/tips/received"],
  ["POST", "/tips/order"],
  ["GET", "/desk-props/daily"],
  ["GET", "/billing/scene"],
  ["GET", "/billing/invoices"],
  ["GET", "/consultations"],
  ["POST", "/consultations/book"],
  ["POST", "/consultations/none/message"],
  ["GET", "/earnings"],
  ["POST", "/ratings/doctor"],
  ["GET", "/doctors/digilocker/callback?code=x&state=y"],
  ["GET", "/desk-props/file/2026-10-01/pen.png"],
];
const SESSION_ROUTES = MARKETPLACE_ROUTES.slice(0, -2);

async function statusesOf(routes: Array<[string, string]>, bearer?: string): Promise<string[]> {
  const out: string[] = [];
  for (const [method, path] of routes) {
    const r = await call(path, { method, bearer, ...(method === "POST" ? { body: {} } : {}) });
    out.push(`${method} ${path.split("?")[0]} ${r.status}`);
  }
  return out;
}
const withStatus = (list: string[], status: number) => list.filter((s) => !s.endsWith(` ${status}`));

/** n requests in a row; the last must be 429 with a sane Retry-After, the ones before it one of `ok`. */
async function expectLimited(label: string, ok: number[], sends: Array<() => Promise<Reply>>): Promise<void> {
  const replies: Reply[] = [];
  for (const send of sends) replies.push(await send());
  const statuses = replies.map((r) => r.status);
  const last = replies[replies.length - 1]!;
  const retryAfter = Number(last.headers.get("retry-after"));
  check(
    statuses.slice(0, -1).every((s) => ok.includes(s)) &&
      last.status === 429 &&
      last.body.code === "rate_limited" &&
      Number.isInteger(retryAfter) &&
      retryAfter >= 1 &&
      retryAfter <= 60,
    `${label}: ${statuses.join(",")}, Retry-After ${last.headers.get("retry-after")}`
  );
}
const times = <T>(n: number, fn: () => T): T[] => Array.from({ length: n }, fn);

/** Engine.IO v4 long-polling by hand: open, Socket.IO CONNECT with a ticket, events with acks. */
async function openSocket(token: string) {
  const ticket = String((await call("/auth/socket-ticket", { bearer: token })).body.ticket);
  const eio = (q: string) => `${base}/socket.io/?EIO=4&transport=polling${q}&t=${Date.now()}${Math.random()}`;
  const open = await (await fetch(eio(""))).text();
  const sid = (JSON.parse(open.slice(open.indexOf("{"))) as { sid: string }).sid;
  const post = async (payload: string) =>
    (await fetch(eio(`&sid=${sid}`), { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: payload })).text();
  await post(`40${JSON.stringify({ token: ticket })}`);
  const connected = (await (await fetch(eio(`&sid=${sid}`))).text()).includes("40{");
  let ackSeq = 0;
  /** Emit with an ack id and wait for that ack (packets are separated by U+001E; "2" is a ping). */
  async function emit(event: string, data: unknown): Promise<Record<string, any>> {
    const id = ++ackSeq;
    await post(`42${id}${JSON.stringify([event, data])}`);
    for (let i = 0; i < 10; i++) {
      const text = await (await fetch(eio(`&sid=${sid}`))).text();
      for (const packet of text.split("\u001e")) {
        if (packet === "2") {
          await post("3");
          continue;
        }
        const m = /^43(\d+)(\[[\s\S]*\])$/.exec(packet);
        if (m && Number(m[1]) === id) return (JSON.parse(m[2]!) as Array<Record<string, any>>)[0] ?? {};
      }
    }
    throw new Error(`no ack for ${event}`);
  }
  return { connected, emit, close: () => post("1") };
}

/** The bind cookie from a start answer: its value and attributes. */
function bindCookieOf(r: Reply): { value: string; attrs: string[] } | null {
  const line = r.headers.getSetCookie().find((c) => c.startsWith("sw_dl_bind="));
  if (!line) return null;
  const [pair, ...attrs] = line.split(";").map((s) => s.trim());
  return { value: pair!.slice("sw_dl_bind=".length), attrs };
}
const clearsBindCookie = (r: Reply) =>
  r.headers.getSetCookie().some((c) => c.startsWith("sw_dl_bind=;") && /Max-Age=0/.test(c) && c.includes("Path=/api/platform/doctors/digilocker/callback"));

async function digilockerStart(token: string): Promise<{ state: string; bind: string }> {
  const r = await call("/doctors/digilocker/start", { bearer: token });
  const bind = bindCookieOf(r);
  if (r.status !== 200 || !r.body.state || !bind) throw new Error(`digilocker start: ${r.status} ${JSON.stringify(r.body)}`);
  return { state: String(r.body.state), bind: bind.value };
}
const digilockerCallback = (state: string, cookie?: string) =>
  call(`/doctors/digilocker/callback?code=dl-code-${stamp}&state=${encodeURIComponent(state)}`, cookie ? { cookie } : {});

const boardLeafDay = dayKeyLocal();
const boardLeafExisted = Boolean(await prisma.dailyBoardLeaf.findUnique({ where: { dayKey: boardLeafDay } }).catch(() => null));

try {
  // Accounts for the switch sections, made while the marketplace is on.
  const patient = await account("PATIENT", "p");
  const doctor = await account("DOCTOR", "d");

  console.log("marketplace parked (FEATURE_MARKETPLACE=0)");
  process.env.FEATURE_MARKETPLACE = "0";
  try {
    const anon = await statusesOf(MARKETPLACE_ROUTES);
    check(withStatus(anon, 404).length === 0, `every marketplace route answers 404 without a session${withStatus(anon, 404).length ? ` (${withStatus(anon, 404).join("; ")})` : ""}`);
    const signed = await statusesOf(MARKETPLACE_ROUTES, patient.token);
    check(withStatus(signed, 404).length === 0, `every marketplace route answers 404 with a session${withStatus(signed, 404).length ? ` (${withStatus(signed, 404).join("; ")})` : ""}`);
    const docSignup = await register("DOCTOR", "parked");
    check(docSignup.status === 403 && docSignup.body.code === "MARKETPLACE_DISABLED", `doctor sign-up answers 403 MARKETPLACE_DISABLED (${docSignup.status} ${docSignup.body.code})`);
    const patientSignup = await register("PATIENT", "parked");
    check(patientSignup.status === 201, `patient sign-up still works (${patientSignup.status})`);
    const stripe = await call("/billing/webhook", { raw: "{}" });
    const razorpay = await call("/billing/razorpay-webhook", { raw: "{}" });
    check(stripe.status !== 404 && razorpay.status !== 404, `both signed payment webhooks stay mounted (Stripe ${stripe.status}, Razorpay ${razorpay.status})`);
    const health = await call("/api/health");
    check(health.status === 200 && health.body.features?.marketplace === false, `/api/health reports marketplace false (${JSON.stringify(health.body.features)})`);
  } finally {
    delete process.env.FEATURE_MARKETPLACE;
  }

  console.log("\nmarketplace on (FEATURE_MARKETPLACE unset)");
  {
    const anon = await statusesOf(SESSION_ROUTES);
    check(withStatus(anon, 401).length === 0, `every session route answers 401 without a session${withStatus(anon, 401).length ? ` (${withStatus(anon, 401).join("; ")})` : ""}`);
    const patientViews = await statusesOf(
      [["GET", "/doctors"], ["GET", "/care-team/organs"], ["GET", "/posts"], ["GET", "/consultations"], ["GET", "/billing/invoices"]],
      patient.token
    );
    check(withStatus(patientViews, 200).length === 0, `a patient's marketplace pages answer 200 (${patientViews.join("; ")})`);
    const doctorViews = await statusesOf(
      [["GET", "/patients"], ["GET", "/earnings"], ["GET", "/tips/received"], ["GET", "/doctors/verification-status"]],
      doctor.token
    );
    check(withStatus(doctorViews, 200).length === 0, `a doctor's marketplace pages answer 200 (${doctorViews.join("; ")})`);
    const docSignup = await register("DOCTOR", "open");
    check(docSignup.status === 201 && Boolean(docSignup.body.token) && docSignup.body.user?.role === "DOCTOR", `doctor sign-up works (${docSignup.status})`);
    const health = await call("/api/health");
    check(health.status === 200 && health.body.features?.marketplace === true, `/api/health reports marketplace true (${JSON.stringify(health.body.features)})`);
  }

  console.log("\ncare team match on a phone (default limit)");
  {
    // CareTeamView asks for a new match on every location fix, about one a second on a
    // phone with high accuracy. A minute of fixes plus a few taps must stay under the
    // default. No condition is sent, so each answer returns before any hospital lookup.
    const walker = await account("PATIENT", "walk");
    const statuses: number[] = [];
    for (let i = 0; i < 70; i++) {
      const r = await call(`/care-team/match?coverage=nearby&lat=${(18.52 + i * 0.00001).toFixed(5)}&lng=73.85670&radiusKm=25`, { bearer: walker.token });
      statuses.push(r.status);
    }
    const refused = statuses.filter((s) => s !== 200);
    check(refused.length === 0, `70 matches in a row, one per location fix, all answer 200 (${refused.length ? statuses.join(",") : "none refused"})`);
  }

  console.log("\nhospital photo with no photo");
  {
    const r = await call("/care-team/google-photo?name=Test%20Hospital&city=Pune", { bearer: patient.token });
    check(r.status === 204 && r.text === "" && !r.headers.get("content-type"), `answers 204 with no body (${r.status}, ${JSON.stringify(r.text.slice(0, 40))})`);
  }

  console.log("\nmarketplace rate limits (small limits through RATE_*_PER_MINUTE)");
  const SMALL: Record<string, string> = {
    RATE_CARE_SEARCH_PER_MINUTE: "2",
    RATE_CARE_MATCH_PER_MINUTE: "2",
    RATE_CARE_PHOTO_PER_MINUTE: "2",
    RATE_DESK_PROPS_PER_MINUTE: "2",
    RATE_BOARD_LEAVES_PER_MINUTE: "2",
    RATE_BILLING_SCENE_PER_MINUTE: "2",
    RATE_BOARD_WRITES_PER_MINUTE: "3",
    RATE_BOARD_LIKES_PER_MINUTE: "2",
    RATE_CONSULT_BOOK_PER_MINUTE: "2",
    RATE_RATINGS_PER_MINUTE: "2",
    RATE_CONSULT_MESSAGES_PER_MINUTE: "4",
  };
  Object.assign(process.env, SMALL);
  {
    // Fresh accounts: the sections above already spent some of the shared ones' budgets.
    const lp = await account("PATIENT", "limit");
    const ld = await account("DOCTOR", "limit");
    // A second patient and doctor on the same address: once lp or ld is over a limit,
    // they must still get through, so the budgets are per user and not per address.
    const lp2 = await account("PATIENT", "limit2");
    const ld2 = await account("DOCTOR", "limit2");
    const as = (token: string, path: string, opts: Parameters<typeof call>[1] = {}) => () => call(path, { bearer: token, ...opts });
    const anon = (path: string) => () => call(path);
    /** After another user ran out, this user's request on the same route still gets its normal answer. */
    async function ownBudget(label: string, ok: number[], send: () => Promise<Reply>): Promise<void> {
      const r = await send();
      check(ok.includes(r.status), `${label}: another user on the same address still gets through (${r.status})`);
    }

    await expectLimited("care search: third request in a minute is 429", [200], times(3, () => as(lp.token, "/care-team/search-intent")));
    await ownBudget("care search", [200], as(lp2.token, "/care-team/search-intent"));
    await expectLimited("care match: third request in a minute is 429", [200], times(3, () => as(lp.token, "/care-team/match")));
    await ownBudget("care match", [200], as(lp2.token, "/care-team/match"));
    await expectLimited(
      "hospital photos: third request in a minute is 429",
      [204],
      times(3, () => as(lp.token, "/care-team/google-photo?name=Test%20Hospital&city=Pune"))
    );
    await ownBudget("hospital photos", [204], as(lp2.token, "/care-team/google-photo?name=Test%20Hospital&city=Pune"));
    await expectLimited("desk prop files, anonymous: limited per address", [404], times(3, () => anon("/desk-props/file/not-a-day/pen.png")));
    await expectLimited("desk props, signed in: files and the day's scene share the user's budget", [404], [
      as(lp.token, "/desk-props/file/not-a-day/pen.png"),
      as(lp.token, "/desk-props/file/not-a-day/plant.png"),
      as(lp.token, "/desk-props/daily"),
    ]);
    await ownBudget("desk props", [404], as(lp2.token, "/desk-props/file/not-a-day/pen.png"));
    await expectLimited("board leaves: third request in a minute is 429", [200], times(3, () => as(lp.token, "/board-leaves/daily")));
    await ownBudget("board leaves", [200], as(lp2.token, "/board-leaves/daily"));
    await expectLimited("billing scene: third request in a minute is 429", [403], times(3, () => as(ld.token, "/billing/scene")));
    await ownBudget("billing scene", [403], as(ld2.token, "/billing/scene"));
    await expectLimited("billing scene files, anonymous: limited per address", [404], times(3, () => anon("/billing/scene/file/not-a-day/leaf.png")));
    await expectLimited("board writes: posts, comments and replies share one budget", [400, 403], [
      as(lp.token, "/posts", { body: {} }),
      as(lp.token, "/posts/none/comment", { body: {} }),
      as(lp.token, "/posts/none/reply", { body: {} }),
      as(lp.token, "/posts", { body: {} }),
    ]);
    await ownBudget("board writes", [400, 403], as(lp2.token, "/posts", { body: {} }));
    // A like on a post that does not exist is a 404, not a foreign-key 500.
    await expectLimited("board likes: third like in a minute is 429", [404], times(3, () => as(lp.token, "/posts/none/like", { body: {} })));
    await ownBudget("board likes", [404], as(lp2.token, "/posts/none/like", { body: {} }));
    await expectLimited("booking: third request in a minute is 429", [400], times(3, () => as(lp.token, "/consultations/book", { body: {} })));
    await ownBudget("booking", [400], as(lp2.token, "/consultations/book", { body: {} }));
    await expectLimited("ratings: third rating in a minute is 429", [400], times(3, () => as(lp.token, "/ratings/doctor", { body: {} })));
    await ownBudget("ratings", [400], as(lp2.token, "/ratings/doctor", { body: {} }));
    await expectLimited("ratings: patient ratings and moderation share the doctor's budget", [400, 403], [
      as(ld.token, "/ratings/patient", { body: {} }),
      as(ld.token, "/ratings/review/none", { body: { decision: "APPROVED" } }),
      as(ld.token, "/ratings/patient", { body: {} }),
    ]);
    await ownBudget("doctor ratings", [400, 403], as(ld2.token, "/ratings/patient", { body: {} }));

    console.log("\nconsultation messages: one limit for REST and the socket");
    const consult = await prisma.consultation.create({
      data: { user1Id: lp.id, user2Id: ld.id, status: "ACTIVE", requestedById: lp.id },
    });
    const socket = await openSocket(lp.token);
    check(socket.connected, "the patient's socket connects");
    const rest = () => call(`/consultations/${consult.id}/message`, { body: { body: `rest ${seq++}` }, bearer: lp.token });
    const live = () => socket.emit("consult:message", { consultationId: consult.id, body: `live ${seq++}`, clientId: `c${seq}` });
    const r1 = await rest();
    const a1 = await live();
    const r2 = await rest();
    const a2 = await live();
    check(r1.status === 201 && a1.ok === true && r2.status === 201 && a2.ok === true, `four messages, two each way, are sent (${r1.status}, ${a1.ok}, ${r2.status}, ${a2.ok})`);
    const a3 = await live();
    check(a3.ok === false && /too many messages/.test(String(a3.error)), `the fifth, on the socket, is refused through its callback (${JSON.stringify(a3)})`);
    const r3 = await rest();
    const retry = Number(r3.headers.get("retry-after"));
    check(r3.status === 429 && r3.body.code === "rate_limited" && retry >= 1 && retry <= 60, `the sixth, over REST, is 429 with Retry-After (${r3.status}, ${r3.headers.get("retry-after")})`);
    const stored = await prisma.consultMessage.count({ where: { consultationId: consult.id } });
    check(stored === 4, `only the four allowed messages were stored (${stored})`);
    const other = await call(`/consultations/${consult.id}/message`, { body: { body: "the doctor answers" }, bearer: ld.token });
    check(other.status === 201, `the other participant has a budget of their own (${other.status})`);
    await socket.close();
  }
  for (const k of Object.keys(SMALL)) delete process.env[k];

  console.log("\nDigiLocker: the callback is bound to the browser that started it");
  {
    const dA = await account("DOCTOR", "dla");
    const dB = await account("DOCTOR", "dlb");

    const startReply = await call("/doctors/digilocker/start", { bearer: dA.token });
    const cookie = bindCookieOf(startReply);
    const attrs = cookie?.attrs.map((a) => a.toLowerCase()) ?? [];
    check(startReply.status === 200 && Boolean(startReply.body.authUrl) && Boolean(startReply.body.state), `start answers the DigiLocker URL and state (${startReply.status})`);
    check(
      Boolean(cookie) &&
        (cookie?.value.length ?? 0) >= 32 &&
        cookie?.value !== startReply.body.state &&
        attrs.includes("httponly") &&
        attrs.includes("samesite=lax") &&
        attrs.includes("path=/api/platform/doctors/digilocker/callback") &&
        attrs.includes("max-age=600") &&
        !attrs.includes("secure"),
      `start sets a random httpOnly, SameSite=Lax bind cookie for the callback path, ten minutes, not Secure on plain http (${cookie?.attrs.join("; ")})`
    );
    check(startReply.headers.get("cache-control") === "no-store", "the start answer is not cached");
    process.env.SESSION_COOKIE_SECURE = "1";
    try {
      const secureStart = bindCookieOf(await call("/doctors/digilocker/start", { bearer: dA.token }));
      check(Boolean(secureStart?.attrs.some((a) => a.toLowerCase() === "secure")), "the bind cookie is Secure when the session cookies are (SESSION_COOKIE_SECURE=1)");
    } finally {
      delete process.env.SESSION_COOKIE_SECURE;
    }

    const missing = await digilockerStart(dA.token);
    const noCookie = await digilockerCallback(missing.state);
    check(noCookie.status === 400 && noCookie.body.error === "Invalid or expired DigiLocker state", `refused without the bind cookie (${noCookie.status})`);
    const retried = await digilockerCallback(missing.state, `sw_dl_bind=${missing.bind}`);
    check(retried.status === 400, `the state does not survive a refused attempt (${retried.status})`);

    const wrong = await digilockerStart(dA.token);
    const wrongCookie = await digilockerCallback(wrong.state, `sw_dl_bind=${wrong.bind.slice(0, -4)}AAAA`);
    check(wrongCookie.status === 400 && clearsBindCookie(wrongCookie), `refused with a wrong bind cookie, which is cleared (${wrongCookie.status})`);

    const mine = await digilockerStart(dA.token);
    const theirs = await digilockerStart(dB.token);
    const crossed = await digilockerCallback(mine.state, `sw_dl_bind=${theirs.bind}`);
    check(crossed.status === 400, `refused with another doctor's bind cookie (a start link handed to someone else) (${crossed.status})`);

    const late = await digilockerStart(dA.token);
    const realNow = Date.now;
    Date.now = () => realNow() + 10 * 60_000 + 1_000;
    let expired: Reply;
    try {
      expired = await digilockerCallback(late.state, `sw_dl_bind=${late.bind}`);
    } finally {
      Date.now = realNow;
    }
    check(expired.status === 400, `refused after ten minutes, even with the right cookie (${expired.status})`);
    check(digilockerCalls.length === 0, `no refused callback reached DigiLocker (${digilockerCalls.length} calls)`);

    const good = await digilockerStart(dA.token);
    const accepted = await digilockerCallback(good.state, `sw_dl_bind=${good.bind}`);
    check(
      accepted.status === 200 && accepted.body.ok === true && accepted.body.verified === true && clearsBindCookie(accepted),
      `accepted with the right bind cookie, which is then cleared (${accepted.status} ${JSON.stringify(accepted.body).slice(0, 120)})`
    );
    const doctorRow = await prisma.platformDoctor.findUnique({ where: { userId: dA.id }, include: { verifications: true } });
    check(Boolean(doctorRow?.verified) && doctorRow?.verifications.some((v) => v.status === "VERIFIED") === true, "the degree is recorded as verified for the doctor who started it");
    check(digilockerCalls.some((u) => u.endsWith("/token")), "the code was exchanged with the (fake) DigiLocker");
    const replay = await digilockerCallback(good.state, `sw_dl_bind=${good.bind}`);
    check(replay.status === 400, `the same state and cookie are refused a second time (${replay.status})`);
    const other = await prisma.platformDoctor.findUnique({ where: { userId: dB.id }, include: { verifications: true } });
    check(other?.verifications.length === 0, "the other doctor has no verification");
  }

  console.log("\nboot warnings");
  {
    const GOOD = "f3a9c2e8b7d14a6f9e0c5b2a8d7f1e4c";
    const warns = (env: Record<string, string>) => checkEnv({ JWT_SECRET: GOOD, ...env }).warnings;
    const front = { PLATFORM_PUBLIC_URL: "https://app.example.com" };
    check(
      !warns({ ...front, DIGILOCKER_REDIRECT_URI: "https://app.example.com/api/platform/doctors/digilocker/callback" }).some((w) => w.startsWith("DIGILOCKER")),
      "a redirect URI on the frontend's callback path is quiet"
    );
    check(
      warns({ ...front, DIGILOCKER_REDIRECT_URI: "https://api.example.com/api/platform/doctors/digilocker/callback" }).some((w) => w.startsWith("DIGILOCKER_REDIRECT_URI is on api.example.com")),
      "a redirect URI on the API's own host is flagged (the bind cookie never reaches it)"
    );
    check(
      warns({ DIGILOCKER_REDIRECT_URI: "https://app.example.com/digilocker/callback" }).some((w) => w.startsWith("DIGILOCKER_REDIRECT_URI must end in")),
      "a redirect URI on another path is flagged"
    );
    check(
      !warns({ PLATFORM_PUBLIC_URL: "http://localhost:3001", DIGILOCKER_REDIRECT_URI: "http://localhost:3333/api/platform/doctors/digilocker/callback" }).some((w) =>
        w.startsWith("DIGILOCKER")
      ),
      "a redirect URI on the frontend's host but another port is quiet (cookies are not kept apart by port)"
    );
    const notUrl = checkEnv({ JWT_SECRET: GOOD, DIGILOCKER_REDIRECT_URI: "app.example.com/api/platform/doctors/digilocker/callback" });
    check(
      notUrl.errors.length === 0 && notUrl.warnings.some((w) => w.startsWith("DIGILOCKER_REDIRECT_URI is not an http(s) URL")),
      `a redirect URI that is not a URL is a warning, not a refusal to start (errors: ${JSON.stringify(notUrl.errors)})`
    );
    check(warns({ RATE_CARE_PHOTO_PER_MINUTE: "lots" }).some((w) => w.startsWith("RATE_CARE_PHOTO_PER_MINUTE")), "a rate limit that is not a number is flagged");
    check(warns({ RATE_BOARD_WRITES_PER_MINUTE: "0" }).some((w) => w.startsWith("RATE_BOARD_WRITES_PER_MINUTE")), "a rate limit of 0 is flagged (the default is used)");
    check(!warns({ RATE_CONSULT_MESSAGES_PER_MINUTE: "30" }).some((w) => w.startsWith("RATE_")), "a whole-number rate limit is quiet");
  }
} catch (e) {
  failed++;
  console.log(`  FAIL  unexpected error: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  const removed = await prisma.platformUser.deleteMany({ where: { email: { startsWith: EMAIL_PREFIX } } }).catch(() => ({ count: -1 }));
  // The board-leaf limit check asked for today's leaf; remove it if this run created it.
  if (!boardLeafExisted) await prisma.dailyBoardLeaf.deleteMany({ where: { dayKey: boardLeafDay } }).catch(() => undefined);
  console.log(`\n(cleaned up ${removed.count} test accounts)`);
  await running.close();
  await prisma.$disconnect();
}

console.log(failed === 0 ? "\n✓ marketplace checks passed" : `\n✗ ${failed} marketplace check(s) failed`);
process.exit(failed ? 1 : 0);
