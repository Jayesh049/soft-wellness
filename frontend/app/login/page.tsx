import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm, AuthFormFallback } from "../../components/auth/AuthForm";

// A server page so the tab gets its own title; AuthForm is the client part.
export const metadata: Metadata = {
  title: { absolute: "Sign in · Soft Wellness" },
};

export default function LoginPage() {
  return (
    // The fallback is the Willow loader in the stored Doctors & Patients theme.
    <Suspense fallback={<AuthFormFallback />}>
      <AuthForm initialMode="signin" />
    </Suspense>
  );
}
