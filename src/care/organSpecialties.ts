/** Organ chip → specialties that count as that organ’s specialists. */

export const ORGAN_BY_SLUG: Record<string, string> = {
  "liver-disease": "liver",
  diabetes: "diabetes",
  "heart-disease": "heart",
  "kidney-disease": "kidney",
  thyroid: "thyroid",
  reproductive: "reproductive",
  hypertension: "heart",
  pneumonia: "lungs",
  tuberculosis: "lungs",
  "covid-19": "lungs",
  "lung-cancer": "lungs",
  stroke: "brain",
  alzheimers: "brain",
  parkinsons: "brain",
  "brain-tumor": "brain",
  "bone-fracture": "bone",
  pancreatitis: "pancreas",
  anemia: "blood",
  "rheumatoid-arthritis": "immune",
};

export const SPECIALTIES_FOR_ORGAN: Record<string, string[]> = {
  liver: ["Gastroenterology", "Hepatology"],
  diabetes: ["Endocrinology"],
  heart: ["Cardiology", "Interventional Cardiology"],
  kidney: ["Nephrology"],
  thyroid: ["Endocrinology"],
  reproductive: ["Urology", "Andrology", "Gynecology"],
  lungs: ["Pulmonology", "Respiratory Medicine"],
  brain: ["Neurology", "Neurosurgery"],
  bone: ["Orthopedics"],
  pancreas: ["Endocrinology", "Gastroenterology"],
  blood: ["Hematology"],
  immune: ["Immunology", "Rheumatology"],
};

export const LABEL_FOR_ORGAN: Record<string, string> = {
  liver: "Gastroenterology",
  diabetes: "Endocrinology",
  heart: "Cardiology",
  kidney: "Nephrology",
  thyroid: "Endocrinology",
  reproductive: "Urology",
  lungs: "Pulmonology",
  brain: "Neurology",
  bone: "Orthopedics",
  pancreas: "Endocrinology",
  blood: "Hematology",
  immune: "Immunology",
};

export const ORGAN_CHIP_CATALOG: Array<{ key: string; label: string; slug: string; name: string }> = [
  { key: "liver", label: "Liver", slug: "liver-disease", name: "Liver disease" },
  { key: "diabetes", label: "Diabetes", slug: "diabetes", name: "Diabetes" },
  { key: "heart", label: "Heart", slug: "heart-disease", name: "Heart disease" },
  { key: "kidney", label: "Kidney", slug: "kidney-disease", name: "Kidney disease" },
  { key: "thyroid", label: "Thyroid", slug: "thyroid", name: "Thyroid disorders" },
  { key: "lungs", label: "Lungs", slug: "pneumonia", name: "Lung care" },
  { key: "brain", label: "Brain", slug: "stroke", name: "Neurology" },
  { key: "bone", label: "Bone", slug: "bone-fracture", name: "Orthopedics" },
  { key: "pancreas", label: "Pancreas", slug: "pancreatitis", name: "Pancreas / endocrine" },
  { key: "reproductive", label: "Reproductive", slug: "reproductive", name: "Urology" },
  { key: "blood", label: "Blood", slug: "anemia", name: "Hematology" },
  { key: "immune", label: "Immune", slug: "rheumatoid-arthritis", name: "Immunology" },
];

export const ORGAN_RADIUS_KM = 45;

export function organKeyFromSlug(slug?: string): string | null {
  if (!slug) return null;
  return ORGAN_BY_SLUG[slug] || null;
}

export function specialtiesForSlug(slug?: string, organKey?: string): string[] {
  const key = organKey || organKeyFromSlug(slug) || "";
  return SPECIALTIES_FOR_ORGAN[key] || [];
}

export function organsFromDoctor(opts: {
  specialty: string;
  diseases: string[];
  bio?: string;
}): string[] {
  const organs = new Set<string>();
  const spec = opts.specialty.toLowerCase();
  const bio = (opts.bio || "").toLowerCase();
  for (const d of opts.diseases) {
    if (d === "liver-disease") organs.add("liver");
    if (d === "diabetes") organs.add("diabetes");
    if (d === "heart-disease") organs.add("heart");
    if (d === "kidney-disease") organs.add("kidney");
    if (d === "thyroid") organs.add("thyroid");
    if (d === "reproductive") organs.add("reproductive");
    if (d === "pneumonia" || d === "tuberculosis" || d === "covid-19" || d === "lung-cancer") organs.add("lungs");
    if (d === "stroke" || d === "alzheimers" || d === "parkinsons" || d === "brain-tumor") organs.add("brain");
    if (d === "bone-fracture") organs.add("bone");
    if (d === "pancreatitis") organs.add("pancreas");
    if (d === "anemia") organs.add("blood");
    if (d === "rheumatoid-arthritis") organs.add("immune");
  }
  if (spec.includes("hepat") || spec.includes("gastro")) organs.add("liver");
  if (spec.includes("cardio")) organs.add("heart");
  if (spec.includes("nephro")) organs.add("kidney");
  if (spec.includes("pulmo") || spec.includes("respir")) organs.add("lungs");
  if (spec.includes("neuro")) organs.add("brain");
  if (spec.includes("ortho")) organs.add("bone");
  if (spec.includes("urolog") || spec.includes("androlog") || spec.includes("gynecol") || spec.includes("gynaecol")) {
    organs.add("reproductive");
  }
  if (spec.includes("endocrin")) {
    organs.add("diabetes");
    organs.add("pancreas");
    if (bio.includes("thyroid") || bio.includes("goiter") || opts.diseases.includes("thyroid")) {
      organs.add("thyroid");
    }
  }
  if (spec.includes("haemat") || spec.includes("hematol")) organs.add("blood");
  if (spec.includes("immun") || spec.includes("rheumat")) organs.add("immune");
  return [...organs];
}
