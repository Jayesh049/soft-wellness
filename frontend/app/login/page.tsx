"use client";

import { Suspense } from "react";
import { AuthForm } from "../../components/auth/AuthForm";
import { LeafLoader } from "../../components/ui/LeafLoader";

export default function LoginPage() {
  return (
    <Suspense fallback={<LeafLoader overlay label="Loading…" />}>
      <AuthForm initialMode="signin" />
    </Suspense>
  );
}
