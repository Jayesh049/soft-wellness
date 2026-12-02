import {
  marketplaceOn,
  registerDoctorSession,
  registerPatientSession,
  saveSharedDoctorSession,
  saveSharedSession,
} from "./platform-session";

/**
 * Runs once before the whole suite: create the shared test patient and, when
 * the API has the marketplace on, the shared test doctor.
 *
 * Unreachable API: the tokens are saved as null and signed-in specs skip, unless
 * E2E_REQUIRE_BACKEND=1 (set in any job that starts the API), which fails the
 * run instead. A reachable API that refuses a sign-up always fails the run.
 *
 * Sign-up budget: the API allows 50 sign-in and sign-up requests per address
 * in a fixed 15 minute window that starts at the first one (authAddressLimiter
 * in src/api/doctorPlatformApi.ts, src/lib/rateLimit.ts). A full run uses 22
 * of them: these 2 sign-ups, 1 in answers-ownership.spec.ts, 1 form sign-up
 * plus 1 form sign-in in journeys.spec.ts, 1 sign-up plus 12 sign-ins in
 * security-surface.spec.ts, 1 form sign-up in session-cookies.spec.ts, and 1
 * sign-up plus 2 form sign-ins in welcome.spec.ts. Two full runs fit in one
 * window. A third one in the same window still passes global setup (requests
 * 45 and 46); it runs out at the window's 51st request, the first
 * wrong-password attempt in security-surface.spec.ts (spec files run in name
 * order on one worker), which gets 429 where the test expects 401. Running
 * only some spec files spends less: each run of global setup plus
 * welcome.spec.ts alone costs 5, and plus journeys.spec.ts alone costs 4.
 */
export default async function globalSetup(): Promise<void> {
  const session = await registerPatientSession();
  saveSharedSession(session);
  // The API refuses doctor sign-ups while the marketplace is parked, and no parked check needs a doctor.
  const doctor = session && (await marketplaceOn()) ? await registerDoctorSession() : null;
  saveSharedDoctorSession(doctor);
  if (session) return;
  const message = "[e2e] The API is not reachable, so there is no test patient.";
  if (process.env.E2E_REQUIRE_BACKEND === "1") {
    throw new Error(`${message} E2E_REQUIRE_BACKEND=1 requires it (is the API on :3333 up?).`);
  }
  console.warn(`${message} Signed-in specs will be skipped.`);
}
