/** Organ filters for Care Team. Taxonomy only — hospitals come from the API/catalog. */

export type CareOrganChip = {
  key: string;
  label: string;
  slug: string;
  name: string;
};

export const CARE_ORGAN_CHIPS: CareOrganChip[] = [
  { key: "liver", label: "Liver", slug: "liver-disease", name: "Liver disease" },
  { key: "heart", label: "Heart", slug: "heart-disease", name: "Heart disease" },
  { key: "kidney", label: "Kidney", slug: "kidney-disease", name: "Kidney disease" },
  { key: "thyroid", label: "Thyroid", slug: "thyroid", name: "Thyroid disorders" },
  { key: "lungs", label: "Lungs", slug: "pneumonia", name: "Lung care" },
  { key: "brain", label: "Brain", slug: "stroke", name: "Neurology" },
  { key: "bone", label: "Bone", slug: "bone-fracture", name: "Orthopedics" },
  { key: "pancreas", label: "Pancreas", slug: "pancreatitis", name: "Pancreas / endocrine" },
  { key: "reproductive", label: "Reproductive", slug: "reproductive", name: "Urology" },
  { key: "diabetes", label: "Diabetes", slug: "diabetes", name: "Diabetes" },
  { key: "blood", label: "Blood", slug: "anemia", name: "Hematology" },
  { key: "immune", label: "Immune", slug: "rheumatoid-arthritis", name: "Immunology" },
];

/** Mockup chip row order (Care Team UI 3). */
export const CARE_ORGAN_CHIP_ROW_KEYS = ["liver", "diabetes", "heart", "kidney", "thyroid"] as const;

export const CARE_ORGAN_CHIP_ROW: CareOrganChip[] = CARE_ORGAN_CHIP_ROW_KEYS.map(
  (key) => CARE_ORGAN_CHIPS.find((c) => c.key === key)!
);

export const CARE_ORGAN_SEARCH_WORDS: Record<string, string[]> = {
  heart: ["heart", "cardiac", "cardio", "cardiology"],
  liver: ["liver", "hepat", "hepatic", "cirrhosis", "jaundice", "stomach", "abdomen"],
  kidney: ["kidney", "renal", "nephro", "dialysis"],
  thyroid: ["thyroid", "goiter", "goitre"],
  diabetes: ["diabetes", "diabetic", "sugar", "insulin", "endocrin"],
  lungs: ["lung", "lungs", "pulmo", "breath", "asthma", "pneumonia"],
  brain: ["brain", "neuro", "stroke", "headache", "seizure"],
  bone: ["bone", "ortho", "fracture", "joint", "spine"],
  pancreas: ["pancreas", "pancreatic", "pancreatitis"],
  reproductive: ["testis", "urology", "prostate", "semen", "fertility"],
  blood: ["blood", "anemia", "haemato", "hemato", "cbc", "hemoglobin"],
  immune: ["immune", "immunity", "allergy", "rheumat", "autoimmune"],
};
