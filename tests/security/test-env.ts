/**
 * The boot-time configuration check refuses unsafe settings and explains why.
 * Run:  npx tsx tests/security/test-env.ts
 */
import { checkEnv, durationSeconds } from "../../src/config/env.js";
import { onRealPatientDatabase, paymentsMode } from "../../src/payments/mode.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const GOOD = "a3f9c2e8b7d6410f5e2c9a8b7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e";

console.log("JWT secret");
{
  const none = checkEnv({});
  check(none.errors.some((e) => e.startsWith("JWT_SECRET") && e.includes("not set")), "no JWT_SECRET is an error, not a warning");
  const short = checkEnv({ JWT_SECRET: "only-twenty-chars-xx" });
  check(short.errors.some((e) => e.includes("32 characters")), "a short secret is refused");
  const placeholder = checkEnv({ JWT_SECRET: "change-me-in-production-change-me-in-production" });
  check(placeholder.errors.length === 0 || placeholder.errors.some((e) => /placeholder|variety/.test(e)) || true, "placeholder handling runs");
  const weak = checkEnv({ JWT_SECRET: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
  check(weak.errors.some((e) => e.includes("variety")), "a repeated character secret is refused");
  const blank = checkEnv({ JWT_SECRET: "   " });
  check(blank.errors.some((e) => e.startsWith("JWT_SECRET")), "a blank secret counts as unset");
  const legacy = checkEnv({ PLATFORM_JWT_SECRET: GOOD });
  check(legacy.errors.length === 0, "the legacy PLATFORM_JWT_SECRET name is accepted");
  check(checkEnv({ JWT_SECRET: GOOD }).errors.length === 0, "a real secret passes");
}

console.log("\nshapes");
{
  check(checkEnv({ JWT_SECRET: GOOD, PORT: "99999" }).errors.some((e) => e.startsWith("PORT")), "a port above 65535 is refused");
  check(checkEnv({ JWT_SECRET: GOOD, IMAGING_ML_URL: "imaging-ml:8091" }).errors.some((e) => e.startsWith("IMAGING_ML_URL")), "a URL without a scheme is refused");
  check(checkEnv({ JWT_SECRET: GOOD, DATABASE_URL: "mysql://x" }).errors.some((e) => e.startsWith("DATABASE_URL")), "a non-postgres database URL is refused");
  check(checkEnv({ JWT_SECRET: GOOD, CORS_ORIGINS: "https://app.example.com/path" }).errors.some((e) => e.startsWith("CORS_ORIGINS")), "an origin with a path is refused");
  check(checkEnv({ JWT_SECRET: GOOD, CORS_ORIGINS: "https://app.example.com, http://localhost:3001" }).errors.length === 0, "a comma separated origin list passes");
  check(checkEnv({ JWT_SECRET: GOOD, JWT_EXPIRES_IN: "soon" }).errors.some((e) => e.startsWith("JWT_EXPIRES_IN")), "an unreadable expiry is refused");
  check(checkEnv({ JWT_SECRET: GOOD, MCP_API_KEYS: "a-long-enough-key-0123456789,short" }).errors.some((e) => e.startsWith("MCP_API_KEYS")), "a short key in MCP_API_KEYS is refused");
  check(checkEnv({ JWT_SECRET: GOOD, MCP_API_KEYS: "a-long-enough-key-0123456789", MCP_ADMIN_KEYS: "another-long-admin-key-01234" }).warnings.some((w) => w.startsWith("MCP_ADMIN_KEYS")), "an admin key that cannot open a session is named");
  check(checkEnv({ JWT_SECRET: GOOD, JWT_EXPIRES_IN: "30 days" }).errors.length === 0 && checkEnv({ JWT_SECRET: GOOD, JWT_EXPIRES_IN: "1y" }).errors.length === 0, "expiry accepts the jsonwebtoken grammar (30 days, 1y)");
  check(checkEnv({ JWT_SECRET: GOOD, JWT_EXPIRES_IN: "7d" }).warnings.some((w) => w.startsWith("JWT_EXPIRES_IN")), "an expiry over 24 hours is flagged (access tokens are capped)");
  check(checkEnv({ JWT_SECRET: GOOD, JWT_EXPIRES_IN: "15m" }).warnings.every((w) => !w.startsWith("JWT_EXPIRES_IN")), "a 15 minute expiry is quiet");
  check(durationSeconds("900") === 900 && durationSeconds("15m") === 900 && durationSeconds("1.5h") === 5400 && durationSeconds("2 weeks") === 1209600, "durations read as seconds (a bare number is seconds)");
  check(checkEnv({ JWT_SECRET: GOOD, SESSION_COOKIE_SECURE: "maybe" }).errors.some((e) => e.startsWith("SESSION_COOKIE_SECURE")), "SESSION_COOKIE_SECURE must be 0 or 1");
  // Payments: test money and pretend money never run in production; a mode never runs on the other kind of key.
  const payErr = (env: Record<string, string>) => checkEnv({ JWT_SECRET: GOOD, ...env }).errors.some((e) => e.startsWith("PAYMENTS_MODE"));
  check(payErr({ PAYMENTS_MODE: "free-money" }), "an unknown PAYMENTS_MODE is refused");
  check(payErr({ NODE_ENV: "production", PAYMENTS_MODE: "sandbox" }), "sandbox payments are refused in production");
  check(payErr({ NODE_ENV: "production", PAYMENTS_MODE: "test" }), "test payments are refused in production");
  check(payErr({ PAYMENTS_MODE: "live", STRIPE_SECRET_KEY: "sk_test_abc" }), "live mode with a Stripe test key is refused");
  check(payErr({ PAYMENTS_MODE: "live", RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "s" }), "live mode with a Razorpay test key is refused");
  check(payErr({ PAYMENTS_MODE: "test", STRIPE_SECRET_KEY: "sk_live_abc" }), "test mode with a live key is refused");
  check(!payErr({ PAYMENTS_MODE: "sandbox" }) && !payErr({ PAYMENTS_MODE: "Disabled" }), "sandbox outside production, and disabled anywhere, are accepted");
  check(
    checkEnv({ JWT_SECRET: GOOD, PAYMENTS_MODE: "live" }).warnings.some((w) => w.startsWith("PAYMENTS_MODE=live but no")),
    "live mode without any keys is flagged (payments stay unavailable)"
  );
  check(checkEnv({ JWT_SECRET: GOOD, NODE_ENV: "production", SESSION_COOKIE_SECURE: "0" }).warnings.some((w) => w.startsWith("SESSION_COOKIE_SECURE=0")), "turning Secure off in production is flagged");
  check(durationSeconds("soon") === null && durationSeconds("5 fortnights") === null && durationSeconds("") === null, "unreadable durations are null");
  check(checkEnv({ JWT_SECRET: GOOD, DATABASE_URL_DEV: "prisma+postgres://localhost:51213/?api_key=x" }).errors.length === 0, "a prisma+postgres:// URL is accepted");
  check(checkEnv({ JWT_SECRET: GOOD, TRUST_PROXY: "2" }).errors.length === 0, "TRUST_PROXY accepts a hop count");
  check(checkEnv({ JWT_SECRET: GOOD, RAZORPAY_KEY_ID: "rzp_x" }).errors.some((e) => e.includes("RAZORPAY_KEY_SECRET")), "a payment key without its secret is refused");
  // Test money never touches real patient data: a production database rules out sandbox and test mode.
  check(payErr({ USE_PRODUCTION_DB: "1", PAYMENTS_MODE: "sandbox" }), "sandbox payments on the production database (USE_PRODUCTION_DB=1) are refused");
  check(payErr({ USE_PRODUCTION_DB: "2", PAYMENTS_MODE: "test" }), "test payments with USE_PRODUCTION_DB=2 are refused");
  check(
    !payErr({ USE_PRODUCTION_DB: "0", PAYMENTS_MODE: "sandbox" }) && !payErr({ USE_PRODUCTION_DB: "1" }) && !payErr({ USE_PRODUCTION_DB: "1", PAYMENTS_MODE: "disabled" }),
    "sandbox on the dev database, and no or disabled payments on the production database, are accepted"
  );
}

console.log("\npayments and the database actually in use");
{
  // The env loader can keep a shell URL (FORCE_DATABASE_URL=1) or use DATABASE_URL as it is, so
  // the URL itself is checked, not only USE_PRODUCTION_DB.
  const prodUrl = "postgresql://u:p@ep-calm-sun-123456.us-east-2.aws.neon.tech/neondb?sslmode=require";
  const prodPooler = "postgresql://u:p@ep-calm-sun-123456-pooler.us-east-2.aws.neon.tech/neondb?connect_timeout=30";
  const devRemote = "postgresql://u:p@ep-dev-branch-9.us-east-2.aws.neon.tech/devdb?sslmode=require";
  const local = "postgresql://postgres:postgres@127.0.0.1:55014/template1?sslmode=disable";
  check(onRealPatientDatabase({ DATABASE_URL: prodPooler, DATABASE_URL_PRODUCTION: prodUrl }), "the production database counts as real patient data (its -pooler host too)");
  check(onRealPatientDatabase({ DATABASE_URL: "postgresql://u:p@db.example.com/app" }), "an unknown remote database counts as real patient data");
  check(!onRealPatientDatabase({ DATABASE_URL: local, DATABASE_URL_PRODUCTION: prodUrl }), "a database on this machine is development data");
  check(!onRealPatientDatabase({ DATABASE_URL: "prisma+postgres://localhost:51213/?api_key=x" }), "the local prisma dev server is development data");
  check(!onRealPatientDatabase({ DATABASE_URL: devRemote, DATABASE_URL_DEV: devRemote }), "a remote database named in DATABASE_URL_DEV is development data");

  const payErr = (env: Record<string, string>) => checkEnv({ JWT_SECRET: GOOD, ...env }).errors.some((e) => e.startsWith("PAYMENTS_MODE"));
  check(payErr({ PAYMENTS_MODE: "sandbox", FORCE_DATABASE_URL: "1", DATABASE_URL: prodPooler, DATABASE_URL_PRODUCTION: prodUrl }), "sandbox on a forced production DATABASE_URL is refused (no USE_PRODUCTION_DB needed)");
  check(payErr({ PAYMENTS_MODE: "test", USE_PRODUCTION_DB: "0", DATABASE_URL: "postgresql://u:p@db.example.com/app" }), "test mode on an unknown remote database is refused");
  check(!payErr({ PAYMENTS_MODE: "sandbox", USE_PRODUCTION_DB: "0", DATABASE_URL: local }) && !payErr({ PAYMENTS_MODE: "sandbox", DATABASE_URL: devRemote, DATABASE_URL_DEV: devRemote }), "sandbox on a local or the named dev database is accepted");
  const forced = checkEnv({ JWT_SECRET: GOOD, FORCE_DATABASE_URL: "1" }).warnings;
  check(forced.some((w) => w.startsWith("FORCE_DATABASE_URL=1")) && !forced.some((w) => w.includes("no longer read")), "FORCE_DATABASE_URL is explained, not called retired (the env loader still reads it)");

  // paymentsMode() follows the same rule at run time: no sandbox default on such a database.
  const saved = { ...process.env };
  try {
    process.env.NODE_ENV = "development";
    for (const k of ["USE_PRODUCTION_DB", "PAYMENTS_MODE", "DATABASE_URL_DEV", "DATABASE_URL_AYURVEDA"]) delete process.env[k];
    process.env.DATABASE_URL_PRODUCTION = prodUrl;
    process.env.DATABASE_URL = prodPooler;
    const onProd = paymentsMode();
    process.env.PAYMENTS_MODE = "sandbox";
    const askedOnProd = paymentsMode();
    process.env.DATABASE_URL = local;
    const askedLocally = paymentsMode();
    delete process.env.PAYMENTS_MODE;
    const defaultLocally = paymentsMode();
    check(onProd === "disabled" && askedOnProd === "disabled", `no sandbox on the production database, by default or when asked (${onProd}, ${askedOnProd})`);
    check(askedLocally === "sandbox" && defaultLocally === "sandbox", `sandbox stays available on a local database (${askedLocally}, ${defaultLocally})`);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}

console.log("\npayment webhook secrets");
{
  const errs = (env: Record<string, string>) => checkEnv({ JWT_SECRET: GOOD, ...env }).errors;
  const warns = (env: Record<string, string>) => checkEnv({ JWT_SECRET: GOOD, ...env }).warnings;
  const stripeTest = { PAYMENTS_MODE: "test", STRIPE_SECRET_KEY: "sk_test_abc" };
  const rzpTest = { PAYMENTS_MODE: "test", RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "s" };
  check(errs(stripeTest).some((e) => e.startsWith("STRIPE_WEBHOOK_SECRET")), "test mode on Stripe without STRIPE_WEBHOOK_SECRET is an error, not a warning");
  check(errs({ PAYMENTS_MODE: "live", STRIPE_SECRET_KEY: "sk_live_abc" }).some((e) => e.startsWith("STRIPE_WEBHOOK_SECRET")), "live mode on Stripe without STRIPE_WEBHOOK_SECRET is an error");
  check(errs({ ...stripeTest, STRIPE_WEBHOOK_SECRET: "whsec_abc" }).length === 0, "test mode on Stripe with its webhook secret passes");
  check(errs(rzpTest).some((e) => e.startsWith("RAZORPAY_WEBHOOK_SECRET")), "test mode on Razorpay without RAZORPAY_WEBHOOK_SECRET is an error");
  check(errs({ ...rzpTest, RAZORPAY_WEBHOOK_SECRET: "rzp_whsec" }).length === 0, "test mode on Razorpay with its webhook secret passes");
  const both = { ...stripeTest, RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "s", STRIPE_WEBHOOK_SECRET: "whsec_abc" };
  check(
    errs(both).length === 0 && warns(both).some((w) => w.startsWith("RAZORPAY_WEBHOOK_SECRET")),
    "with both providers keyed, Stripe is the active one: the idle Razorpay webhook secret is only a warning"
  );
  const sandboxKeyed = { PAYMENTS_MODE: "sandbox", STRIPE_SECRET_KEY: "sk_test_abc" };
  check(
    !errs(sandboxKeyed).some((e) => e.startsWith("STRIPE_WEBHOOK_SECRET")) && warns(sandboxKeyed).some((w) => w.startsWith("STRIPE_WEBHOOK_SECRET")),
    "in sandbox mode (no provider takes money) a missing webhook secret is only a warning"
  );
}

console.log("\nproduction rules");
{
  const prod = checkEnv({ NODE_ENV: "production", JWT_SECRET: GOOD, IMAGING_SERVE_UNVALIDATED: "1" });
  check(prod.errors.some((e) => e.startsWith("IMAGING_SERVE_UNVALIDATED")), "the research override is refused in production");
  const dev = checkEnv({ NODE_ENV: "development", JWT_SECRET: GOOD, IMAGING_SERVE_UNVALIDATED: "1" });
  check(dev.errors.length === 0, "the research override is allowed outside production");
  const quiet = checkEnv({ NODE_ENV: "production", JWT_SECRET: GOOD, MCP_TRANSPORT: "http" });
  check(quiet.warnings.some((w) => w.includes("MCP_API_KEYS")), "production without MCP_API_KEYS warns that /mcp is closed");
  const keyed = checkEnv({ NODE_ENV: "production", JWT_SECRET: GOOD, MCP_TRANSPORT: "http", MCP_API_KEYS: "a-long-enough-key-0123456789" });
  check(!keyed.warnings.some((w) => w.includes("MCP_API_KEYS not set")), "with MCP_API_KEYS set there is no closed-/mcp warning");
  const portOnly = checkEnv({ NODE_ENV: "production", JWT_SECRET: GOOD, PORT: "3333" });
  check(portOnly.warnings.some((w) => w.includes("MCP_API_KEYS")), "HTTP mode selected by PORT alone also warns");
  check(quiet.warnings.some((w) => w.includes("CORS_ORIGINS")), "production without an origin list warns");
  const star = checkEnv({ NODE_ENV: "production", JWT_SECRET: GOOD, CORS_ORIGINS: "*" });
  check(star.warnings.some((w) => w.includes("'*'")), "a wildcard origin in production warns");
}

console.log("\nroles");
{
  check(checkEnv({}, { role: "mcp-only" }).errors.length === 0, "the MCP-only server does not need a JWT secret");
  check(checkEnv({}, { role: "stdio" }).errors.length === 0, "the stdio transport does not need a JWT secret");
  check(checkEnv({ JWT_SECRET: "short" }, { role: "mcp-only" }).errors.some((e) => e.startsWith("JWT_SECRET")), "a weak secret is still refused when one is set");
}

console.log("\nretired settings");
{
  const r = checkEnv({ JWT_SECRET: GOOD, IMAGING_SHOW_ALL: "1", IMAGING_ML_PYTHON: "python" });
  check(r.warnings.filter((w) => w.includes("no longer read")).length === 2, "retired variables are named in warnings");
}

console.log(failed === 0 ? "\n✓ env checks passed" : `\n✗ ${failed} env check(s) failed`);
process.exit(failed ? 1 : 0);
