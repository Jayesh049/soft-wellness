"use client";

import { RequireAuth } from "../../components/auth/AuthGate";
import PlatformApp from "../../components/platform/PlatformApp";

/** Full-screen doctor/patient UI (native React) after authentication. */
export default function PlatformPage() {
  return (
    <RequireAuth>
      <PlatformApp />
    </RequireAuth>
  );
}
