import type { Metadata } from "next";
import { HomePage } from "../components/welcome/home/HomePage";
// The platform's theme swatch picker (.pt-themeswatches) for the header. The
// tokens (pt-core.css) come with the root layout.
import "../styles/pt/pt-shell.css";

/**
 * Public home page of the Doctors & Patients app. It opens here, not on the
 * sign-in screen, and it never redirects: signed-in visitors see the same page
 * with "Open your dashboard" in place of the sign-in buttons.
 */
export const metadata: Metadata = {
  title: { absolute: "Soft Wellness · Doctors & Patients" },
  description:
    "Book visits with doctors, message your care team, and keep reminders and health records in one calm place. Not for emergencies: call 112.",
};

export default function RootPage() {
  return <HomePage />;
}
