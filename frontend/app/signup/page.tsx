import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm, AuthFormFallback } from "../../components/auth/AuthForm";

// A server page so the tab gets its own title. AuthForm reads ?google=1 itself
// (the Google sign-up finish step), so nothing here needs the search params.
export const metadata: Metadata = {
  title: { absolute: "Create account · Soft Wellness" },
};

export default function SignupPage() {
  return (
    // The fallback is the Willow loader in the stored Doctors & Patients theme.
    <Suspense fallback={<AuthFormFallback />}>
      <AuthForm initialMode="signup" />
    </Suspense>
  );
}
