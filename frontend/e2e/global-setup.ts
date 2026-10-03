import { registerPatientSession, saveSharedSession } from "./platform-session";

/**
 * Runs once before the whole suite: create the shared test patient.
 *
 * Unreachable API: the token is saved as null and signed-in specs skip, unless
 * E2E_REQUIRE_BACKEND=1 (set in any job that starts the API), which fails the
 * run instead. A reachable API that refuses the sign-up always fails the run.
 */
export default async function globalSetup(): Promise<void> {
  const session = await registerPatientSession();
  saveSharedSession(session);
  if (session) return;
  const message = "[e2e] The API is not reachable, so there is no test patient.";
  if (process.env.E2E_REQUIRE_BACKEND === "1") {
    throw new Error(`${message} E2E_REQUIRE_BACKEND=1 requires it (is the API on :3333 up?).`);
  }
  console.warn(`${message} Signed-in specs will be skipped.`);
}
