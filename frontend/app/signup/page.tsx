"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthForm } from "../../components/auth/AuthForm";
import { LeafLoader } from "../../components/ui/LeafLoader";

function SignupPageInner() {
  const params = useSearchParams();
  const googleFinish = params.get("google") === "1";
  return <AuthForm initialMode="signup" googleFinish={googleFinish} />;
}

export default function SignupPage() {
  return (
    <Suspense fallback={<LeafLoader overlay label="Loading…" />}>
      <SignupPageInner />
    </Suspense>
  );
}
