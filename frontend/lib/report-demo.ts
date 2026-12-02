import type { OrganReport, ReportAnalysisResult } from "./types";

/** Demo organ-by-organ body map (used when backend is unavailable). */
export function demoOrganReport(): OrganReport {
  return {
    organsWithData: 4,
    totalMeasured: 6,
    organs: [
      {
        organSlug: "liver",
        organName: "Liver",
        bodyRegion: "upper-abdomen",
        summary:
          "The liver filters blood, processes nutrients and clears toxins. These enzymes reveal how well its cells are working.",
        hasData: true,
        overallStatus: "high",
        elements: [
          {
            key: "alt",
            name: "ALT (SGPT)",
            unit: "U/L",
            normalText: "7-56 U/L",
            whyNormalMatters:
              "ALT lives inside liver cells. A level in range usually means liver cells are not leaking this enzyme, a sign the liver is not inflamed.",
            fixes: ["30 min brisk walking 5x/week", "Cut sugar and alcohol", "Lose 5-10% body weight if overweight"],
            measuredValue: 78,
            measuredUnit: "U/L",
            status: "high",
            statusNote: "Your ALT is above the range (7-56 U/L). Worth attention."
          },
          {
            key: "bilirubin",
            name: "Total Bilirubin",
            unit: "mg/dL",
            normalText: "0.1-1.2 mg/dL",
            whyNormalMatters:
              "Bilirubin is waste from old red cells. A normal level means the liver is clearing it properly, so no jaundice.",
            fixes: ["Stay hydrated", "Eat leafy greens / beetroot", "Avoid alcohol"],
            measuredValue: 0.9,
            measuredUnit: "mg/dL",
            status: "normal",
            statusNote: "Your Total Bilirubin is in range (0.1-1.2 mg/dL)."
          }
        ]
      },
      {
        organSlug: "pancreas",
        organName: "Pancreas & Blood Sugar",
        bodyRegion: "upper-abdomen",
        summary: "The pancreas makes insulin to control blood sugar.",
        hasData: true,
        overallStatus: "high",
        elements: [
          {
            key: "hba1c",
            name: "HbA1c",
            unit: "%",
            normalText: "< 5.7 %",
            whyNormalMatters:
              "HbA1c reflects average sugar over about 3 months. A value in range usually means sugar has been well controlled over that time.",
            fixes: ["Aerobic + resistance exercise", "Low-GI portion-controlled diet", "Gradual weight loss"],
            measuredValue: 6.4,
            measuredUnit: "%",
            status: "high",
            statusNote: "Your HbA1c is above the range (< 5.7 %). Worth attention."
          }
        ]
      },
      {
        organSlug: "kidney",
        organName: "Kidneys",
        bodyRegion: "mid-abdomen",
        summary: "The kidneys filter waste and balance salts and water.",
        hasData: true,
        overallStatus: "normal",
        elements: [
          {
            key: "creatinine",
            name: "Creatinine",
            unit: "mg/dL",
            normalText: "0.6-1.3 mg/dL",
            whyNormalMatters:
              "Creatinine is muscle waste cleared only by the kidneys. A normal level means filtration is working well.",
            fixes: ["Drink enough water", "Control blood pressure and sugar", "Limit high creatine supplements"],
            measuredValue: 1.0,
            measuredUnit: "mg/dL",
            status: "normal",
            statusNote: "Your Creatinine is in range (0.6-1.3 mg/dL)."
          }
        ]
      },
      {
        organSlug: "blood",
        organName: "Blood & Bone Marrow",
        bodyRegion: "skeleton",
        summary: "Blood counts show oxygen capacity, immunity and clotting.",
        hasData: true,
        overallStatus: "low",
        elements: [
          {
            key: "hemoglobin",
            name: "Hemoglobin",
            unit: "g/dL",
            normalText: "12-17 g/dL",
            whyNormalMatters:
              "Hemoglobin carries oxygen. A level in range usually means the blood can carry enough oxygen to the tissues.",
            fixes: ["Iron-rich foods (spinach, legumes)", "Pair iron with vitamin C", "Treat any blood loss"],
            measuredValue: 11.2,
            measuredUnit: "g/dL",
            status: "low",
            statusNote: "Your Hemoglobin is below the range (12-17 g/dL). Worth attention."
          }
        ]
      }
    ]
  };
}

const STD_CITE = [
  { sourceId: "standard-ranges", sourceTitle: "Standard clinical reference ranges (Mayo Clinic, ADA, WHO)", url: "" }
];

/** Demo payload — a realistic multi-panel report with genuine reference flags. */
export function demoReportResult(): ReportAnalysisResult {
  const medicalAnalysis: ReportAnalysisResult["medicalAnalysis"] = [
    {
      elementKey: "alt", elementName: "ALT (SGPT)", organSlug: "liver", organName: "Liver",
      organMechanism: "The liver filters blood and processes nutrients; these enzymes reveal how well its cells are working.",
      measuredValue: 78, measuredUnit: "U/L", referenceText: "7-56 U/L", flag: "H", status: "high",
      whatItMeans: "Your ALT is 78 U/L, above the range (7-56 U/L). Mildly raised liver enzymes often reflect fatty liver.",
      howToFix: ["30 min brisk walking 5×/week", "Cut sugar and alcohol", "Lose 5-10% body weight if overweight", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "ast", elementName: "AST (SGOT)", organSlug: "liver", organName: "Liver",
      organMechanism: "AST is found in liver and muscle cells; elevation suggests cell stress.",
      measuredValue: 64, measuredUnit: "U/L", referenceText: "8-48 U/L", flag: "H", status: "high",
      whatItMeans: "Your AST is 64 U/L, above the range (8-48 U/L), consistent with mild liver strain.",
      howToFix: ["Aerobic exercise 150 min/week", "Avoid alcohol and unnecessary painkillers", "Stay well hydrated", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "bilirubin", elementName: "Total Bilirubin", organSlug: "liver", organName: "Liver",
      organMechanism: "Bilirubin is waste from old red cells, cleared by the liver.",
      measuredValue: 0.9, measuredUnit: "mg/dL", referenceText: "0.1-1.2 mg/dL", flag: "", status: "normal",
      whatItMeans: "Your Total Bilirubin is 0.9 mg/dL, in range (0.1-1.2 mg/dL).",
      howToFix: ["Maintain your current diet and lifestyle.", "Continue routine check-ups."],
      urgency: "routine", citations: STD_CITE
    },
    {
      elementKey: "hba1c", elementName: "HbA1c", organSlug: "pancreas", organName: "Pancreas & Blood Sugar",
      organMechanism: "HbA1c reflects average blood sugar over ~3 months.",
      measuredValue: 6.4, measuredUnit: "%", referenceText: "< 5.7 %", flag: "H", status: "high",
      whatItMeans: "Your HbA1c is 6.4%, above the range (< 5.7%). 5.7-6.4% is the prediabetes range (ADA).",
      howToFix: ["Aerobic + resistance exercise", "Low-GI, portion-controlled diet", "Gradual weight loss", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "fasting-glucose", elementName: "Fasting Glucose", organSlug: "pancreas", organName: "Pancreas & Blood Sugar",
      organMechanism: "Fasting glucose shows your baseline blood sugar.",
      measuredValue: 118, measuredUnit: "mg/dL", referenceText: "70-99 mg/dL", flag: "H", status: "high",
      whatItMeans: "Your Fasting Glucose is 118 mg/dL, above the range (70-99 mg/dL). 100-125 is impaired fasting glucose (ADA).",
      howToFix: ["Walk 10-15 min after meals", "Reduce sugary drinks and refined carbs", "Strength training 2-3×/week", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "ldl", elementName: "LDL Cholesterol", organSlug: "heart", organName: "Heart & Blood Vessels",
      organMechanism: "LDL is the 'bad' cholesterol that can clog arteries.",
      measuredValue: 165, measuredUnit: "mg/dL", referenceText: "< 100 mg/dL", flag: "H", status: "high",
      whatItMeans: "Your LDL is 165 mg/dL, above the range (< 100 mg/dL), which raises cardiovascular risk.",
      howToFix: ["150 min/week aerobic exercise", "Eat oats, nuts and soluble fiber", "Cut trans/saturated fats", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "triglycerides", elementName: "Triglycerides", organSlug: "heart", organName: "Heart & Blood Vessels",
      organMechanism: "Triglycerides are blood fats.",
      measuredValue: 210, measuredUnit: "mg/dL", referenceText: "< 150 mg/dL", flag: "H", status: "high",
      whatItMeans: "Your Triglycerides are 210 mg/dL, above the range (< 150 mg/dL).",
      howToFix: ["Reduce sugar and refined carbs", "Exercise regularly", "Limit alcohol", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "hdl", elementName: "HDL Cholesterol", organSlug: "heart", organName: "Heart & Blood Vessels",
      organMechanism: "HDL is the 'good' cholesterol that clears fat from arteries.",
      measuredValue: 38, measuredUnit: "mg/dL", referenceText: "> 40 mg/dL (male)", flag: "L", status: "low",
      whatItMeans: "Your HDL is 38 mg/dL, below the protective level (> 40 mg/dL for men).",
      howToFix: ["Regular aerobic exercise", "Use healthy fats (olive oil, nuts)", "Quit smoking", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    },
    {
      elementKey: "creatinine", elementName: "Creatinine", organSlug: "kidney", organName: "Kidneys",
      organMechanism: "Creatinine is muscle waste cleared only by the kidneys.",
      measuredValue: 1.0, measuredUnit: "mg/dL", referenceText: "0.74-1.35 mg/dL (male)", flag: "", status: "normal",
      whatItMeans: "Your Creatinine is 1.0 mg/dL, in range; kidney filtration looks normal.",
      howToFix: ["Maintain your current diet and lifestyle.", "Continue routine check-ups."],
      urgency: "routine", citations: STD_CITE
    },
    {
      elementKey: "hemoglobin", elementName: "Hemoglobin", organSlug: "blood", organName: "Blood & Bone Marrow",
      organMechanism: "Hemoglobin carries oxygen around the body.",
      measuredValue: 11.2, measuredUnit: "g/dL", referenceText: "13-17 g/dL (male)", flag: "L", status: "low",
      whatItMeans: "Your Hemoglobin is 11.2 g/dL, below the range (13-17 g/dL for men), which suggests anemia.",
      howToFix: ["Iron-rich foods (spinach, legumes, lean meat)", "Pair iron with vitamin C", "Treat any source of blood loss", "When to see a doctor: discuss this result within 1 to 2 weeks."],
      urgency: "soon", citations: STD_CITE
    }
  ];

  const labCatalog: ReportAnalysisResult["labCatalog"] = medicalAnalysis.map((a) => ({
    testName: a.elementName,
    value: a.measuredValue ?? 0,
    valueRaw: String(a.measuredValue ?? ""),
    unit: a.measuredUnit,
    organSlug: a.organSlug,
    organName: a.organName,
    elementKey: a.elementKey,
    elementName: a.elementName,
    refText: a.referenceText,
    printedFlag: a.flag === "H" ? "H" : a.flag === "L" ? "L" : undefined
  }));

  return {
    extracted: {
      charCount: 49967,
      pages: 4,
      textPreview:
        "PERSONAL HEALTH SMART REPORT\nName: Demo Patient\nSex: Male  Age: 25\nNational Reference Lab\nCBC · Lipid · LFT · Diabetes panel\n"
    },
    detectedDiseases: [
      { slug: "heart-disease", name: "Heart disease risk", score: 0.55, evidence: ["LDL 165 mg/dL high (≥ 160)", "Triglycerides 210 mg/dL high (≥ 200)", "HDL 38 mg/dL low (< 40)"], evidenceSnippets: [] },
      { slug: "liver-disease", name: "Liver disease (clinical)", score: 0.5, evidence: ["ALT 78 U/L elevated (> 56)", "AST 64 U/L elevated (> 48)"], evidenceSnippets: [] },
      // HbA1c 6.4% and fasting glucose 118 mg/dL are the ADA prediabetes range: a risk range, not diabetes
      // (the analyzer marks such a hit tier "risk", and every surface labels it so).
      { slug: "diabetes", name: "Diabetes / prediabetes", score: 0.45, evidence: ["HbA1c 6.4% in 5.7 to 6.4% (prediabetes, ADA)", "Fasting glucose 118 mg/dL in 100 to 125 (IFG, ADA)"], evidenceSnippets: [], tier: "risk" }
    ],
    primaryDisease: { slug: "heart-disease", name: "Heart disease risk", score: 0.55, evidence: [], evidenceSnippets: [] },
    carePlan: null,
    medicalAnalysis,
    labCatalog,
    organReport: demoOrganReport(),
    notes: [
      // Shown to the reader (Overview's notes): plain words, no developer instructions.
      "This is sample data, not your report: the analysis service could not be reached.",
      "Lab values are flagged against reference ranges. Flags are educational, not a diagnosis."
    ]
  };
}
