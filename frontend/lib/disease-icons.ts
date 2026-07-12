// Disease → Tabler icon-name mapping (rendered via <Icon name={...} />).
const ICONS: Record<string, string> = {
  "brain-tumor": "ti-brain",
  pneumonia: "ti-lungs",
  tuberculosis: "ti-lungs",
  "covid-19": "ti-virus",
  "skin-cancer": "ti-scan",
  "diabetic-retinopathy": "ti-eye",
  glaucoma: "ti-eye",
  cataract: "ti-eye",
  "breast-cancer": "ti-ribbon-health",
  "lung-cancer": "ti-lungs",
  "bone-fracture": "ti-bone",
  alzheimers: "ti-brain",
  diabetes: "ti-droplet",
  "heart-disease": "ti-heart",
  "kidney-disease": "ti-medical-cross",
  "liver-disease": "ti-leaf",
  hypertension: "ti-activity",
  stroke: "ti-bolt",
  parkinsons: "ti-brain",
  "sleep-apnea": "ti-zzz"
};

/** Returns a Tabler icon class name (e.g. "ti-brain") for a disease slug. */
export function diseaseIcon(slug: string, category?: string): string {
  if (ICONS[slug]) return ICONS[slug];
  if (category === "imaging") return "ti-scan";
  if (category === "clinical") return "ti-clipboard-heart";
  return "ti-chart-line";
}
