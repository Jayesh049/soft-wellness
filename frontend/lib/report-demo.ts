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
              "ALT lives inside liver cells. A normal level means cells aren't leaking enzymes, so liver tissue is intact and not inflamed.",
            fixes: ["30 min brisk walking 5x/week", "Cut sugar and alcohol", "Lose 5-10% body weight if overweight"],
            measuredValue: 78,
            measuredUnit: "U/L",
            status: "high",
            statusNote: "Your ALT is above the healthy range (7-56 U/L). Worth attention."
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
            statusNote: "Perfect — your Total Bilirubin is within the healthy range (0.1-1.2 mg/dL)."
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
              "HbA1c reflects average sugar over ~3 months. A normal value means good long-term sugar control.",
            fixes: ["Aerobic + resistance exercise", "Low-GI portion-controlled diet", "Gradual weight loss"],
            measuredValue: 6.4,
            measuredUnit: "%",
            status: "high",
            statusNote: "Your HbA1c is above the healthy range (< 5.7 %). Worth attention."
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
            statusNote: "Perfect — your Creatinine is within the healthy range (0.6-1.3 mg/dL)."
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
              "Hemoglobin carries oxygen. A normal level means tissues get enough oxygen, so no anemia or fatigue.",
            fixes: ["Iron-rich foods (spinach, legumes)", "Pair iron with vitamin C", "Treat any blood loss"],
            measuredValue: 11.2,
            measuredUnit: "g/dL",
            status: "low",
            statusNote: "Your Hemoglobin is below the healthy range (12-17 g/dL). Worth attention."
          }
        ]
      }
    ]
  };
}

/** Demo payload matching agents_assemble_stunning_ui.html */
export function demoReportResult(): ReportAnalysisResult {
  return {
    extracted: {
      charCount: 49967,
      pages: 26,
      textPreview:
        "PERSONAL HEALTH SMART REPORT\nPrepared for Jayesh Kumar Singh\nBasic Info — Male / 25 Yrs\nSample collection date 06/01/2026\nNational Reference Lab, Delhi\n"
    },
    detectedDiseases: [
      {
        slug: "liver-disease",
        name: "Liver disease (clinical)",
        score: 1.0,
        evidence: ["alt", "ast", "bilirubin", "cirrhosis", "hepatitis", "fatty liver"],
        evidenceSnippets: []
      },
      {
        slug: "diabetes",
        name: "Diabetes risk (clinical)",
        score: 0.8,
        evidence: ["diabetes", "hbA1c", "a1c"],
        evidenceSnippets: []
      },
      {
        slug: "tuberculosis",
        name: "Tuberculosis (chest X-ray)",
        score: 0.65,
        evidence: ["tuberculosis", "tb"],
        evidenceSnippets: []
      },
      {
        slug: "heart-disease",
        name: "Heart disease risk",
        score: 0.65,
        evidence: ["cad", "ascvd"],
        evidenceSnippets: []
      },
      {
        slug: "kidney-disease",
        name: "Chronic kidney disease",
        score: 0.65,
        evidence: ["creatinine", "proteinuria"],
        evidenceSnippets: []
      }
    ],
    primaryDisease: {
      slug: "liver-disease",
      name: "Liver disease (clinical)",
      score: 1.0,
      evidence: [],
      evidenceSnippets: []
    },
    carePlan: null,
    organReport: demoOrganReport(),
    notes: ["Demo data — start backend for live PDF analysis."]
  };
}
