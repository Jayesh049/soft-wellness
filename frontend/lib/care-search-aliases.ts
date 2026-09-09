export type CareSearchAlias = {
  query: string;
  key: string;
  slug: string;
  name: string;
  label: string;
  specialties: string[];
};

function alias(
  query: string,
  key: string,
  slug: string,
  name: string,
  label: string,
  specialties: string[]
): CareSearchAlias {
  return { query, key, slug, name, label, specialties };
}

/** Instant Broader-view aliases while the intent API resolves. */
export const CARE_SEARCH_ALIASES: CareSearchAlias[] = [
  alias("testis", "reproductive", "reproductive", "Urology", "Testis · Urology", ["Urology", "Andrology", "Gynecology"]),
  alias("testes", "reproductive", "reproductive", "Urology", "Testes · Urology", ["Urology", "Andrology"]),
  alias("testicular", "reproductive", "reproductive", "Urology", "Testicular · Urology", ["Urology"]),
  alias("semen", "reproductive", "reproductive", "Urology", "Semen · Andrology", ["Andrology", "Urology"]),
  alias("prostate", "reproductive", "reproductive", "Urology", "Prostate · Urology", ["Urology"]),
  alias("urology", "reproductive", "reproductive", "Urology", "Urology", ["Urology"]),
  alias("fertility", "reproductive", "reproductive", "Urology", "Fertility · Reproductive", ["Urology", "Gynecology"]),
  alias("sugar", "diabetes", "diabetes", "Diabetes", "Sugar · Endocrinology", ["Endocrinology"]),
  alias("insulin", "diabetes", "diabetes", "Diabetes", "Insulin · Endocrinology", ["Endocrinology"]),
  alias("dialysis", "kidney", "kidney-disease", "Kidney disease", "Dialysis · Nephrology", ["Nephrology"]),
  alias("bp", "heart", "heart-disease", "Heart disease", "BP · Cardiology", ["Cardiology"]),
  alias("blood pressure", "heart", "heart-disease", "Heart disease", "Blood pressure · Cardiology", ["Cardiology"]),
  alias("stomach", "liver", "liver-disease", "Gastroenterology", "Stomach · Gastroenterology", ["Gastroenterology", "Hepatology"]),
  alias("abdomen", "liver", "liver-disease", "Gastroenterology", "Abdomen · Gastroenterology", ["Gastroenterology", "Hepatology"]),
  alias("belly", "liver", "liver-disease", "Gastroenterology", "Belly · Gastroenterology", ["Gastroenterology"]),
  alias("tummy", "liver", "liver-disease", "Gastroenterology", "Tummy · Gastroenterology", ["Gastroenterology"]),
  alias("pain in left stomach", "liver", "liver-disease", "Gastroenterology", "Left stomach · Gastroenterology", ["Gastroenterology", "Hepatology"]),
  alias("pain in stomach", "liver", "liver-disease", "Gastroenterology", "Stomach pain · Gastroenterology", ["Gastroenterology"]),
  alias("stomach pain", "liver", "liver-disease", "Gastroenterology", "Stomach pain · Gastroenterology", ["Gastroenterology"]),
  alias("abdominal pain", "liver", "liver-disease", "Gastroenterology", "Abdominal pain · Gastroenterology", ["Gastroenterology"]),
  alias("asthma", "lungs", "pneumonia", "Lung care", "Asthma · Pulmonology", ["Pulmonology"]),
  alias("cough", "lungs", "pneumonia", "Lung care", "Cough · Pulmonology", ["Pulmonology"]),
  alias("stroke", "brain", "stroke", "Neurology", "Stroke · Neurology", ["Neurology"]),
  alias("migraine", "brain", "stroke", "Neurology", "Migraine · Neurology", ["Neurology"]),
  alias("fracture", "bone", "bone-fracture", "Orthopedics", "Fracture · Orthopedics", ["Orthopedics"]),
  alias("pancreatitis", "pancreas", "pancreatitis", "Pancreas / endocrine", "Pancreas · Endocrinology", ["Endocrinology", "Gastroenterology"]),
  alias("anemia", "blood", "anemia", "Hematology", "Anemia · Hematology", ["Hematology"]),
  alias("allergy", "immune", "rheumatoid-arthritis", "Immunology", "Allergy · Immunology", ["Immunology"]),
];
