/**
 * Signup confirmation emails for the doctor/patient platform.
 * Uses Resend HTTP API when RESEND_API_KEY is set; otherwise logs in dev.
 */

export type SignupEmailRole = "DOCTOR" | "PATIENT";

function platformAppUrl(): string {
  const raw =
    process.env.PLATFORM_APP_URL?.trim() ||
    process.env.FRONTEND_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "http://localhost:3001";
  return raw.replace(/\/$/, "");
}

function emailFromAddress(): string {
  return process.env.EMAIL_FROM?.trim() || "Medical Platform <onboarding@resend.dev>";
}

function roleLabel(role: SignupEmailRole): string {
  return role === "DOCTOR" ? "Doctor" : "Patient";
}

function buildSignupConfirmationContent(opts: {
  name: string;
  email: string;
  role: SignupEmailRole;
}): { subject: string; text: string; html: string } {
  const loginUrl = `${platformAppUrl()}/login`;
  const label = roleLabel(opts.role);
  const subject = "Your account is ready — sign in to Medical Platform";

  const text = [
    `Hi ${opts.name},`,
    "",
    "Your account has been set up successfully.",
    "",
    `You registered as a ${label} on the Medical Platform.`,
    `Sign in here: ${loginUrl}`,
    "",
    "If you did not create this account, you can ignore this email.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1a1f2e;max-width:520px;margin:0 auto;padding:24px">
  <h2 style="color:#0d9488;margin:0 0 16px">Account set up successfully</h2>
  <p>Hi ${opts.name},</p>
  <p><strong>Your account has been set up successfully.</strong></p>
  <p>You registered as a <strong>${label}</strong>. Use the button below to sign in.</p>
  <p style="margin:28px 0">
    <a href="${loginUrl}" style="background:#0d9488;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block;font-weight:600">Sign in to your account</a>
  </p>
  <p style="font-size:13px;color:#64748b">Or copy this link: ${loginUrl}</p>
  <p style="font-size:12px;color:#94a3b8;margin-top:32px">If you did not create this account, you can ignore this email.</p>
</body>
</html>`;

  return { subject, text, html };
}

async function sendViaResend(opts: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: emailFromAddress(),
      to: [opts.to],
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("[platform-email] Resend API error:", res.status, body);
    return false;
  }
  return true;
}

/** Send signup confirmation with login link. Returns true if delivery succeeded. */
export async function sendSignupConfirmationEmail(opts: {
  name: string;
  email: string;
  role: SignupEmailRole;
}): Promise<boolean> {
  const { subject, text, html } = buildSignupConfirmationContent(opts);

  if (process.env.RESEND_API_KEY?.trim()) {
    try {
      return await sendViaResend({ to: opts.email, subject, text, html });
    } catch (err) {
      console.error("[platform-email] Failed to send signup confirmation:", err);
      return false;
    }
  }

  console.log("[platform-email] RESEND_API_KEY not set — signup confirmation (dev log):", {
    to: opts.email,
    role: opts.role,
    loginUrl: `${platformAppUrl()}/login`,
  });
  return false;
}
