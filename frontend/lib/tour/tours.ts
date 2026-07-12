import type { TourDef } from "./types";

/** Report / elements — the headline tour: a low marker → why → foods to fix it.
 *  Targets existing report classes, so no extra anchors are needed. */
export const REPORT_TOUR: TourDef = {
  id: "report",
  title: "Reading your report",
  autoOnce: true,
  steps: [
    {
      target: ".cr-summary",
      mascot: "doctor",
      art: "report",
      title: "Your report, decoded",
      body: "We read every marker against its reference range and flag whatever is out of range."
    },
    {
      target: ".cr-row.abn",
      mascot: "doctor",
      art: "clinical",
      title: "This marker is off ⚠️",
      body: "A flag (H/L) means this value is outside the healthy range. Let's see why — and how to fix it."
    },
    {
      target: ".el-foods.flag",
      mascot: "apple",
      title: "Why it's off + foods to fix it 🍎",
      body: "Here's the likely reason, and the exact foods, fruits and vegetables to correct this marker — each with its source."
    },
    {
      target: ".nutri-card",
      mascot: "grape",
      title: "Foods that heal the organ 🫐",
      body: "A whole-organ food plan: eat-more, go-easy, and grounding from the Ayurvedic classics.",
      optional: true
    },
    {
      target: ".oh-report-cta",
      mascot: "green",
      title: "Explore the body map 🗺️",
      body: "Open the Body Health Map to walk every organ and marker in detail.",
      optional: true
    }
  ]
};

/** Doctors panel (platform). Steps navigate to the doctors panel first. */
export const DOCTORS_TOUR: TourDef = {
  id: "doctors",
  title: "Finding a doctor",
  autoOnce: true,
  steps: [
    {
      navigate: "doctors",
      target: '[data-tour="doctor-search"]',
      mascot: "doctor",
      art: "doctors",
      title: "Find your specialist 🔍",
      body: "Search by name, specialty or hospital, and filter by specialisation."
    },
    {
      target: '[data-tour="doctor-card"]',
      mascot: "grape",
      title: "Verified & available ✓",
      body: "Each card shows specialty, rating, a verified badge and live availability.",
      optional: true
    },
    {
      target: '[data-tour="doctor-card"] .doctor-action',
      mascot: "green",
      title: "Start a consult 💬",
      body: "Tap Consult to open a secure, real-time chat with the doctor.",
      optional: true
    }
  ]
};

/** Chats / consultation (platform). */
export const CHATS_TOUR: TourDef = {
  id: "chats",
  title: "Your consultation",
  autoOnce: true,
  steps: [
    {
      navigate: "consult",
      target: '[data-tour="consult-thread"]',
      mascot: "banana",
      art: "consult",
      title: "Live consultation 💬",
      body: "Messages sync in real time — you'll see typing and online status, each with its own avatar."
    },
    {
      target: '[data-tour="consult-input"]',
      mascot: "apple",
      title: "Say hello 👋",
      body: "Type a message and tap 😊 for emojis.",
      optional: true
    },
    {
      target: '[data-tour="consult-share"]',
      mascot: "grape",
      title: "Share your report 📎",
      body: "Send your analyzed report and its food plan straight into the chat.",
      optional: true
    },
    {
      target: '[data-tour="consult-tip"]',
      mascot: "green",
      title: "Say thanks 💛",
      body: "Happy with the help? Send a thank-you tip — real or simulated.",
      optional: true
    }
  ]
};

/** Platform overview — the nav panels (analog of the reference's section cards). */
export const PLATFORM_TOUR: TourDef = {
  id: "platform",
  title: "Welcome tour",
  autoOnce: true,
  steps: [
    { navigate: "dashboard", target: '[data-tour="nav-dashboard"]', mascot: "apple", art: "dashboard", title: "Your dashboard 📊", body: "Your activity at a glance — consultations, replies, tips and rating." },
    { navigate: "board", target: '[data-tour="nav-board"]', mascot: "banana", art: "board", title: "Disease board 🩺", body: "Post a condition; doctors reply with advice.", optional: true },
    { navigate: "doctors", target: '[data-tour="nav-doctors"]', mascot: "grape", art: "doctors", title: "Doctors 🧑‍⚕️", body: "Browse and consult verified specialists.", optional: true },
    { navigate: "consult", target: '[data-tour="nav-consult"]', mascot: "green", art: "consult", title: "Consultations 💬", body: "Secure real-time chat with your doctor.", optional: true },
    { navigate: "earnings", target: '[data-tour="nav-earnings"]', mascot: "doctor", art: "earnings", title: "Earnings 💰", body: "Doctors see tips received here.", optional: true }
  ]
};

/** Disease hub (medical-hub standalone). */
export const DISEASE_TOUR: TourDef = {
  id: "disease",
  title: "Disease hub",
  autoOnce: true,
  steps: [
    { navigate: "diseases", target: '[data-tour="hub-diseases"]', mascot: "doctor", art: "disease-hub", title: "Disease Hub 🦠", body: "Screen 20 conditions across lab values and medical imaging." },
    { navigate: "report", target: '[data-tour="hub-report"]', mascot: "apple", art: "report", title: "Analyze a report 🧪", body: "Upload a lab PDF — we'll flag low markers and the foods that fix them.", optional: true },
    { navigate: "chat", target: '[data-tour="hub-chat"]', mascot: "grape", art: "chat", title: "Ask anything 💬", body: "Chat with the assistant about your results and care.", optional: true }
  ]
};

export const ALL_TOURS: TourDef[] = [REPORT_TOUR, DOCTORS_TOUR, CHATS_TOUR, PLATFORM_TOUR, DISEASE_TOUR];
