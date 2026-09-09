/** Synthetic hospital switchboard contacts for the Care Team cards (not real numbers). */

const STD: Record<string, string> = {
  "New Delhi": "011",
  Delhi: "011",
  Noida: "0120",
  Gurugram: "0124",
  Gurgaon: "0124",
  Bengaluru: "080",
  Bangalore: "080",
  Mumbai: "022",
  Chennai: "044",
  Hyderabad: "040",
  Pune: "020",
  Kolkata: "033",
  Chandigarh: "0172",
  Lucknow: "0522",
  Jaipur: "0141",
  Ahmedabad: "079",
  Kochi: "0484",
  Vellore: "0416",
};

function fnv1a(input: string) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fmt(std: string, n: number) {
  const s = String(10000000 + (n % 90000000)).slice(0, 8);
  return `${std}-${s.slice(0, 4)} ${s.slice(4)}`;
}

export function contactsFor(hospital: string, city: string) {
  const h = fnv1a(`${hospital}|${city}`);
  const std = STD[city] || "011";
  const slug = hospital
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);
  return {
    reception: fmt(std, h),
    phone: fmt(std, h >>> 5),
    email: `reception@${slug || "hospital"}.care.example`,
  };
}
