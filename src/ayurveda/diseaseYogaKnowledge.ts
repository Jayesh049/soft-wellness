/**
 * Static yoga/pranayama knowledge base for all 20 diseases in the registry.
 *
 * Sourced from public-domain Vedic texts (Hatha Yoga Pradipika, Gheranda Samhita,
 * Siva Samhita, Yoga Sutras of Patanjali, Goraksha Paddhati, Vagbhata's Ashtanga
 * Hridaya, Sushruta Samhita, Charaka Samhita).
 *
 * Educational only — not medical advice. Practice under qualified guidance.
 */

export type YogaPractice = {
  name: string;
  purpose: string;
  howTo: string;
  duration: string;
  frequency: string;
};

export type DiseaseYogaEntry = {
  diseaseName: string;
  /** Why yoga/pranayama is beneficial for this condition. */
  intent: string;
  asanas: YogaPractice[];
  pranayama: YogaPractice[];
  contraindications: string[];
  /** MBBS-level doctor guidance points (educational only). */
  doctorAdvice: string[];
  /** Vedic text citations. */
  sources: string[];
};

export const DISEASE_YOGA_MAP: Record<string, DiseaseYogaEntry> = {
  diabetes: {
    diseaseName: "Diabetes",
    intent:
      "Yoga stimulates the pancreas and abdominal organs, improves insulin sensitivity, and reduces stress hormones that raise blood glucose.",
    asanas: [
      {
        name: "Mandukasana (Frog Pose)",
        purpose: "Compresses the pancreas region, stimulating insulin secretion",
        howTo: "Sit in Vajrasana. Make fists and press knuckles into the navel area. Exhale and bend forward. Hold 30 seconds.",
        duration: "30–60 seconds",
        frequency: "3 sets daily"
      },
      {
        name: "Paschimottanasana (Seated Forward Bend)",
        purpose: "Stretches the spine and massages abdominal organs including the pancreas",
        howTo: "Sit with legs extended. Inhale arms up, exhale and reach for feet. Hold for 60 seconds with normal breathing.",
        duration: "60 seconds",
        frequency: "Once daily, morning"
      },
      {
        name: "Ardha Matsyendrasana (Half Spinal Twist)",
        purpose: "Tones the pancreas, liver, and kidneys; improves digestion",
        howTo: "Sit with right foot outside left knee. Twist right. Left elbow presses right knee. Hold each side 30–60 sec.",
        duration: "30–60 seconds each side",
        frequency: "Daily"
      },
      {
        name: "Dhanurasana (Bow Pose)",
        purpose: "Massages the abdominal organs and stimulates the pancreas",
        howTo: "Lie face down. Bend knees, hold ankles. Inhale and lift chest and legs. Hold for 20 seconds.",
        duration: "20–30 seconds",
        frequency: "2–3 sets daily"
      }
    ],
    pranayama: [
      {
        name: "Kapalabhati (Skull-Shining Breath)",
        purpose: "Energises the abdominal region, stimulates insulin production, burns visceral fat",
        howTo: "Sit comfortably. Rapid forceful exhalations through the nose with passive inhalation. 60 strokes per minute.",
        duration: "5 minutes",
        frequency: "Morning on empty stomach"
      },
      {
        name: "Anulom Vilom (Alternate Nostril Breathing)",
        purpose: "Balances the nervous system, reduces cortisol that raises blood sugar",
        howTo: "Close right nostril with thumb, inhale left 4 counts. Close both 4 counts. Exhale right 4 counts. Repeat.",
        duration: "10 minutes",
        frequency: "Twice daily"
      }
    ],
    contraindications: [
      "Avoid Kapalabhati if blood pressure is uncontrolled",
      "No inverted poses if retinopathy is present",
      "Mandukasana avoided if knee injury",
      "Always check glucose before intense practice"
    ],
    doctorAdvice: [
      "Monitor blood glucose before and after yoga sessions",
      "Keep fast-acting sugar (glucose tablets) available during practice",
      "HbA1c target: <7% with medication + lifestyle",
      "Combine yoga with 30 min brisk walk 5 days/week",
      "See endocrinologist quarterly; do not self-adjust insulin"
    ],
    sources: [
      "Charaka Samhita — Sutrasthana, Chapter 7 (Lifestyle and Disease Prevention)",
      "Vagbhata — Ashtanga Hridaya, Dinacharya (daily regimen for metabolic health)",
      "Hatha Yoga Pradipika — Chapter 3 (Mudras for organ stimulation)"
    ]
  },

  "heart-disease": {
    diseaseName: "Heart Disease",
    intent:
      "Gentle yoga and pranayama reduce blood pressure, lower LDL cholesterol, decrease resting heart rate, and calm the sympathetic nervous system responsible for cardiac stress.",
    asanas: [
      {
        name: "Shavasana (Corpse Pose)",
        purpose: "Activates parasympathetic response, lowers heart rate and blood pressure",
        howTo: "Lie flat on back, arms 15 cm from body, palms up. Consciously relax each body part. Breathe naturally.",
        duration: "10–20 minutes",
        frequency: "Daily, especially after exertion"
      },
      {
        name: "Tadasana (Mountain Pose)",
        purpose: "Improves posture and circulation; gentle enough for cardiac patients",
        howTo: "Stand feet together, arms at sides. Distribute weight evenly. Breathe deeply. Root through feet.",
        duration: "1–2 minutes",
        frequency: "Multiple times daily"
      },
      {
        name: "Viparita Karani (Legs-Up-the-Wall)",
        purpose: "Reduces venous load on the heart, calms the nervous system",
        howTo: "Lie with buttocks against a wall. Extend legs up the wall. Rest arms at sides. Close eyes.",
        duration: "5–10 minutes",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Slows heart rate, reduces blood pressure, calms cardiac arrhythmia",
        howTo: "Inhale slowly. Close ears with thumbs. Hum on exhale like a bee. Feel vibration in chest.",
        duration: "5–10 minutes (10–15 rounds)",
        frequency: "Twice daily"
      },
      {
        name: "Anulom Vilom (Alternate Nostril Breathing)",
        purpose: "Balances autonomic nervous system, reduces systolic blood pressure",
        howTo: "4-count inhale left, 4 retain, 8-count exhale right. Switch. This is a 1:1:2 ratio.",
        duration: "10 minutes",
        frequency: "Morning and evening"
      },
      {
        name: "Sitali (Cooling Breath)",
        purpose: "Cools the body, lowers elevated blood pressure",
        howTo: "Roll tongue into a tube. Inhale through rolled tongue. Close mouth, exhale through nose.",
        duration: "5 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Avoid vigorous inversions (Sirsasana) with uncontrolled hypertension",
      "No breath retention (Kumbhaka) for patients with heart failure",
      "Avoid Kapalabhati if recent cardiac event",
      "Consult cardiologist before starting yoga after heart attack"
    ],
    doctorAdvice: [
      "Cardiac rehabilitation yoga — always start under supervised guidance",
      "Target resting heart rate 60–80 bpm with medication + lifestyle",
      "Yoga is adjunct therapy — do not stop prescribed medications",
      "Angiography or stress test may be needed before vigorous practice",
      "Monitor for chest pain, dyspnoea, or palpitations during practice — stop immediately"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 2 (Pranayama for cardiac health)",
      "Siva Samhita — Chapter 5 (Pranayama and the nervous system)"
    ]
  },

  hypertension: {
    diseaseName: "Hypertension",
    intent:
      "Yoga reduces sympathetic nervous system activity, lowers cortisol, and dilates peripheral blood vessels — all proven mechanisms for reducing blood pressure.",
    asanas: [
      {
        name: "Shavasana (Corpse Pose)",
        purpose: "Immediate blood pressure reduction through deep relaxation",
        howTo: "Lie on back, arms slightly apart, palms up. Breathe naturally. Stay for 15–20 minutes.",
        duration: "15–20 minutes",
        frequency: "Daily"
      },
      {
        name: "Balasana (Child's Pose)",
        purpose: "Gentle inversion that reduces blood pressure and calms the mind",
        howTo: "Kneel, sit on heels. Fold forward, arms extended or at sides. Rest forehead on floor.",
        duration: "2–5 minutes",
        frequency: "Daily, or whenever stressed"
      },
      {
        name: "Paschimottanasana (Seated Forward Bend)",
        purpose: "Calms nervous system, mild blood pressure reduction",
        howTo: "Legs extended, fold forward. Hold feet or shins. Breathe normally. Do NOT strain.",
        duration: "60 seconds",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Sitali / Sitkari (Cooling Breath)",
        purpose: "Directly lowers blood pressure by cooling and calming the nervous system",
        howTo: "Roll tongue (Sitali) or inhale through clenched teeth (Sitkari). Exhale through nose. Gentle and slow.",
        duration: "5–10 minutes",
        frequency: "Daily, especially during high-BP episodes"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Balances blood pressure through autonomic nervous system regulation",
        howTo: "Inhale left 4 counts, hold 4, exhale right 8. Switch. Slow, no forced retention.",
        duration: "10–15 minutes",
        frequency: "Twice daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Lowers blood pressure within minutes via parasympathetic activation",
        howTo: "Slow deep inhale. Plug ears with thumbs. Long low hum on exhale. Repeat 10 times.",
        duration: "5 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Avoid Kapalabhati and Bhastrika — they increase blood pressure",
      "Avoid vigorous breath retention (Kumbhaka)",
      "Do not hold inverted postures (Shirshasana, Sarvangasana) if BP > 160/100",
      "Never practice yoga instead of blood pressure medication"
    ],
    doctorAdvice: [
      "Target BP <130/80 mmHg (or per cardiologist advice)",
      "Reduce salt intake to <5g/day",
      "DASH diet recommended alongside yoga",
      "Monitor BP before and after yoga sessions initially",
      "Yoga can reduce antihypertensive medication need — but only reduce dose under medical supervision"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 2 (Pranayama — Sitali, Nadi Shodhana)",
      "Siva Samhita — Chapter 5 (Pranayama purifies blood and calms the mind)"
    ]
  },

  "kidney-disease": {
    diseaseName: "Chronic Kidney Disease",
    intent:
      "Gentle yoga improves circulation to the kidneys, reduces blood pressure (key driver of CKD progression), and manages stress without toxic exertion.",
    asanas: [
      {
        name: "Pawanmuktasana (Wind-Relieving Pose)",
        purpose: "Massages the lower abdomen and kidneys, improves local circulation",
        howTo: "Lie on back. Bring both knees to chest. Clasp knees with arms. Rock gently side to side.",
        duration: "1–2 minutes",
        frequency: "Daily"
      },
      {
        name: "Ardha Matsyendrasana (Half Spinal Twist)",
        purpose: "Stimulates the kidneys and adrenal glands through spinal twist",
        howTo: "Seated twist. Keep spine long. Breathe into the kidneys on the side being stretched.",
        duration: "30 seconds each side",
        frequency: "Daily"
      },
      {
        name: "Setu Bandhasana (Bridge Pose)",
        purpose: "Mild inversion beneficial for kidney blood flow and blood pressure",
        howTo: "Lie on back, knees bent feet flat. Press feet down, lift hips. Hold 30 seconds.",
        duration: "30 seconds",
        frequency: "3 times daily"
      }
    ],
    pranayama: [
      {
        name: "Sheetali / Sitkari (Cooling Breath)",
        purpose: "Reduces blood pressure, cools the kidneys from inflammation",
        howTo: "Inhale through rolled tongue or clenched teeth. Exhale through nose. Slow and gentle.",
        duration: "5 minutes",
        frequency: "Twice daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Lowers BP and reduces sympathetic drive that damages kidneys",
        howTo: "Slow deep inhale. Hum low on exhale for full exhale duration. Plug ears with thumbs.",
        duration: "5–10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Avoid vigorous exercise if GFR <30 — consult nephrologist",
      "No intense inversions with high blood pressure",
      "Avoid excessive sweating — can cause electrolyte imbalance in CKD",
      "Potassium restriction — no aggressive Kapalabhati with high potassium"
    ],
    doctorAdvice: [
      "Monitor creatinine and eGFR every 3 months",
      "Target BP <130/80 mmHg — crucial for CKD progression",
      "Protein restriction (0.6–0.8g/kg/day) per nephrologist guidance",
      "Avoid NSAIDs and nephrotoxic herbal remedies",
      "Yoga complements but does not replace dialysis planning"
    ],
    sources: [
      "Sushruta Samhita — Sutrasthana Chapter 15 (Kidney diseases and lifestyle)",
      "Vagbhata — Ashtanga Hridaya (management of mutraghata / urinary disorders)"
    ]
  },

  "liver-disease": {
    diseaseName: "Liver Disease",
    intent:
      "Yoga stimulates liver detoxification, reduces hepatic fat, improves portal circulation, and calms the nervous system that drives metabolic syndrome.",
    asanas: [
      {
        name: "Dhanurasana (Bow Pose)",
        purpose: "Massages the liver and gallbladder; improves bile flow",
        howTo: "Lie face down. Bend knees, hold ankles. Inhale and lift both chest and thighs. Hold 20 seconds.",
        duration: "20 seconds",
        frequency: "3 sets daily"
      },
      {
        name: "Ardha Matsyendrasana (Half Spinal Twist)",
        purpose: "Detoxifies the liver through twisting compression",
        howTo: "Seated twist to right (liver side). Hold 45 seconds. Feel the compression on the right side.",
        duration: "45 seconds each side",
        frequency: "Daily"
      },
      {
        name: "Gomukhasana (Cow Face Pose)",
        purpose: "Stimulates the liver meridian, reduces hepatic congestion",
        howTo: "Sit with right knee over left. Stack knees. Arms behind back in a clasp. Sit straight.",
        duration: "60 seconds each side",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Kapalabhati (Skull-Shining Breath)",
        purpose: "Detoxifies the liver, burns hepatic fat through abdominal pump action",
        howTo: "Rapid forceful exhalations with passive inhalation. 60/minute. Focus awareness on liver area.",
        duration: "5 minutes",
        frequency: "Morning on empty stomach (avoid with cirrhosis/varices)"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Reduces stress-induced cortisol that promotes liver fat accumulation",
        howTo: "Slow alternating nostril breathing with 4:4:8 ratio. 10 rounds.",
        duration: "10 minutes",
        frequency: "Twice daily"
      }
    ],
    contraindications: [
      "Avoid Kapalabhati with liver cirrhosis or oesophageal varices",
      "No abdominal pressure poses if ascites is present",
      "Avoid inverted poses with portal hypertension",
      "No alcohol — zero tolerance with liver disease"
    ],
    doctorAdvice: [
      "Stop all alcohol immediately",
      "Target ALT/AST <2x normal; see hepatologist if >3x",
      "Weight loss of 7–10% dramatically reduces fatty liver",
      "Metformin cautiously in NAFLD — hepatologist decision",
      "Liver ultrasound every 6 months for monitoring"
    ],
    sources: [
      "Charaka Samhita — Chikitsa Sthana Chapter 16 (Pandu roga — liver and blood disorders)",
      "Vagbhata — Ashtanga Hridaya (Yakrit / liver diseases)"
    ]
  },

  tuberculosis: {
    diseaseName: "Tuberculosis",
    intent:
      "Pranayama strengthens lung capacity, improves oxygenation, and enhances immunity — crucial adjuncts to TB antibiotic treatment.",
    asanas: [
      {
        name: "Matsyasana (Fish Pose)",
        purpose: "Opens the chest, expands lung capacity, improves respiratory function",
        howTo: "Lie on back. Arch chest up, head back resting on crown. Arms under body. Breathe deeply.",
        duration: "30–60 seconds",
        frequency: "Daily"
      },
      {
        name: "Viparita Karani (Legs-Up-the-Wall)",
        purpose: "Boosts lymphatic drainage and immunity; gentle recovery pose",
        howTo: "Lie with legs resting up against wall. Arms at sides. Rest for 10 minutes.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Bhujangasana (Cobra Pose)",
        purpose: "Expands the chest, clears lung congestion, strengthens respiratory muscles",
        howTo: "Lie face down. Hands under shoulders. Lift chest on inhale. Elbows slightly bent.",
        duration: "30 seconds",
        frequency: "3 sets daily"
      }
    ],
    pranayama: [
      {
        name: "Ujjayi (Ocean/Victorious Breath)",
        purpose: "Strengthens respiratory muscles, warms and humidifies airways",
        howTo: "Constrict back of throat slightly. Breathe through nose creating an ocean-like sound. Slow and deep.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Anulom Vilom (Alternate Nostril Breathing)",
        purpose: "Improves lung function, clears airways, balances left-right lung capacity",
        howTo: "Slow alternating nostril breathing. 4:4:8 ratio. 15 rounds.",
        duration: "10–15 minutes",
        frequency: "Twice daily"
      }
    ],
    contraindications: [
      "NEVER skip ATT (anti-TB treatment) — yoga is adjunct only",
      "Avoid vigorous Kapalabhati with active TB and haemoptysis",
      "Practice in well-ventilated space; active pulmonary TB is contagious",
      "Avoid exhausting postures during active disease phase"
    ],
    doctorAdvice: [
      "Complete full ATT course (6–9 months) — drug resistance develops if stopped early",
      "DOTS (Directly Observed Treatment) recommended",
      "Sputum culture at 2 months and end of treatment",
      "Nutritional support essential — high protein diet",
      "Contact tracing — family members should be tested"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 2 (Pranayama for lung diseases)",
      "Sushruta Samhita — Uttara Tantra Chapter 42 (Rajayakshma / tuberculosis)"
    ]
  },

  pneumonia: {
    diseaseName: "Pneumonia",
    intent:
      "Post-pneumonia yoga rehabilitates lung capacity, clears residual congestion, and restores full breathing function.",
    asanas: [
      {
        name: "Bhujangasana (Cobra Pose)",
        purpose: "Opens the chest and clears lung fields",
        howTo: "Lie face down, hands under shoulders. Lift chest on inhale. Hold 20 seconds.",
        duration: "20 seconds",
        frequency: "3 times daily"
      },
      {
        name: "Matsyasana (Fish Pose)",
        purpose: "Maximum chest expansion, improves tidal volume",
        howTo: "Lie on back. Arch chest up, resting on crown of head. Breathe deeply into the chest.",
        duration: "30 seconds",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Bhastrika (Bellows Breath)",
        purpose: "Forceful breathing clears mucus, strengthens diaphragm and intercostal muscles",
        howTo: "Rapid deep forceful inhale then forceful exhale. Bellows-like. 20 breaths, rest, repeat.",
        duration: "3–5 minutes",
        frequency: "Morning (only during recovery, not acute phase)"
      },
      {
        name: "Anulom Vilom (Alternate Nostril Breathing)",
        purpose: "Restores balanced lung function after infection",
        howTo: "Slow alternate nostril breathing, 4:4:8 ratio. 10 rounds.",
        duration: "10 minutes",
        frequency: "Twice daily"
      }
    ],
    contraindications: [
      "No vigorous pranayama during ACTIVE pneumonia with fever",
      "Begin yoga only after fever subsides and antibiotics are started",
      "Avoid Bhastrika with pleural effusion",
      "Hospitalised patients: only Shavasana and gentle breath awareness"
    ],
    doctorAdvice: [
      "Complete antibiotic course as prescribed",
      "Chest physiotherapy (postural drainage) speeds recovery",
      "Follow-up chest X-ray at 6 weeks to confirm resolution",
      "Pneumococcal and influenza vaccines prevent recurrence",
      "Avoid smoking — even passive smoking worsens recovery"
    ],
    sources: [
      "Gheranda Samhita — Chapter 5 (Pranayama for respiratory diseases)",
      "Hatha Yoga Pradipika — Chapter 2 (Bhastrika for lung clearing)"
    ]
  },

  "covid-19": {
    diseaseName: "COVID-19",
    intent:
      "Yoga aids post-COVID recovery by restoring lung capacity, reducing long-COVID fatigue, and calming the neurological effects of the infection.",
    asanas: [
      {
        name: "Anjaneyasana (Low Lunge / Crescent Moon)",
        purpose: "Opens chest and hip flexors; rebuilds strength post-COVID fatigue",
        howTo: "Step right foot forward, left knee on ground. Raise arms. Breathe deeply. 30 seconds each side.",
        duration: "30 seconds each side",
        frequency: "Daily"
      },
      {
        name: "Ardha Matsyendrasana (Half Spinal Twist)",
        purpose: "Helps restore gut microbiome health affected by COVID",
        howTo: "Seated twist. Hold 45 seconds each side. Breathe deeply.",
        duration: "45 seconds",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Anulom Vilom (Alternate Nostril Breathing)",
        purpose: "Restores sense of smell, improves lung capacity, calms long-COVID anxiety",
        howTo: "Alternate nostril breathing 4:4:8 ratio. Begin gently with 5 rounds, build to 15.",
        duration: "10 minutes",
        frequency: "Twice daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Vibration therapy — helps restore neurological function and smell",
        howTo: "Slow inhale. Plug ears. Long low hum on exhale. Feel vibrations in sinuses.",
        duration: "5–10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "No exercise during active COVID infection with fever",
      "Begin yoga only 10+ days after symptoms and when energy allows",
      "Avoid Bhastrika with post-COVID lung fibrosis",
      "Long-COVID fatigue — use pacing; stop before exhaustion"
    ],
    doctorAdvice: [
      "Pulse oximetry monitoring during early recovery exercise",
      "Stop if SpO2 drops below 94% during practice",
      "Pulmonary function test at 8 weeks if symptomatic",
      "Post-COVID syndrome: multidisciplinary care (cardiology, pulmonology, neurology)",
      "Vaccination prevents severe disease and long-COVID"
    ],
    sources: [
      "Siva Samhita — Chapter 5 (Pranayama for vital force restoration)",
      "Gheranda Samhita — Chapter 5 (Bhramari and healing vibration)"
    ]
  },

  "brain-tumor": {
    diseaseName: "Brain Tumor",
    intent:
      "Gentle restorative yoga reduces treatment-related fatigue, anxiety, and improves quality of life during brain tumor treatment — always under oncologist guidance.",
    asanas: [
      {
        name: "Shavasana (Corpse Pose)",
        purpose: "Deep rest and nervous system recovery during chemotherapy/radiation",
        howTo: "Lie flat. Arms at sides, palms up. Breathe naturally. 20 minutes deep relaxation.",
        duration: "20 minutes",
        frequency: "Daily"
      },
      {
        name: "Balasana (Child's Pose)",
        purpose: "Gentle decompression, calming for the nervous system",
        howTo: "Kneel, fold forward, arms extended. Rest forehead on floor. Breathe deeply.",
        duration: "5 minutes",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Balances brain hemispheres, reduces anxiety and treatment-related stress",
        howTo: "Very gentle alternate nostril breathing, 4:4:8 ratio. No forceful retention.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Calms the nervous system, reduces headache and anxiety",
        howTo: "Slow inhale. Gentle low hum on exhale. Do NOT plug ears with pressure if ICP is elevated.",
        duration: "5 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "No inverted poses (Shirshasana, Sarvangasana) — raises intracranial pressure",
      "Avoid breath retention (Kumbhaka) with elevated ICP",
      "No Kapalabhati or Bhastrika — raises intracranial pressure",
      "All yoga must be approved by neuro-oncologist"
    ],
    doctorAdvice: [
      "Yoga is supportive care only — surgery/radiation/chemotherapy are primary treatments",
      "Seizure precautions: avoid postures with risk of fall if seizure-prone",
      "Steroid-induced hyperglycemia: monitor glucose",
      "Cognitive effects of treatment: yoga nidra can help",
      "Palliative care team should be involved in severe cases"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 2 (Pranayama for mental clarity)",
      "Yoga Sutras of Patanjali — Book 1 Sutra 33 (Maitri — compassion and mental equanimity)"
    ]
  },

  alzheimers: {
    diseaseName: "Alzheimer's Disease",
    intent:
      "Yoga and pranayama increase cerebral blood flow, reduce cortisol (which accelerates neurodegeneration), and improve memory, attention and mood in Alzheimer's patients.",
    asanas: [
      {
        name: "Tadasana (Mountain Pose)",
        purpose: "Improves balance and proprioception, reduces fall risk in dementia",
        howTo: "Stand with feet together. Distribute weight evenly. Focus gaze on a point. Hold 1 minute.",
        duration: "1 minute",
        frequency: "3 times daily"
      },
      {
        name: "Vrikshasana (Tree Pose)",
        purpose: "Balance and concentration training — activates prefrontal cortex",
        howTo: "Stand on one leg. Bring other foot to inner thigh. Hands in prayer or extended. Focus.",
        duration: "30 seconds each side",
        frequency: "Daily (near wall for safety)"
      }
    ],
    pranayama: [
      {
        name: "Brahma Mudra (Four-Direction Neck Movement with Breath)",
        purpose: "Improves blood flow to brain stem and memory centres",
        howTo: "Inhale, look right. Exhale, look left. Inhale, look up. Exhale, look down. Repeat 5 rounds.",
        duration: "5 minutes",
        frequency: "Daily"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Activates both brain hemispheres, improves memory and cognitive function",
        howTo: "Slow gentle alternate nostril breathing, 4:4:8 ratio. 10 rounds.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Increases gamma brain waves associated with memory and learning",
        howTo: "Slow inhale. Low gentle hum on exhale. Feel vibration in skull. 10 rounds.",
        duration: "5–10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Balance poses require spotter or wall support to prevent falls",
      "Avoid complex sequences — simplified routines work better for dementia",
      "Do not practice alone in advanced stages",
      "Avoid over-stimulation — yoga should be calming, not agitating"
    ],
    doctorAdvice: [
      "Yoga slows cognitive decline but does NOT reverse established Alzheimer's",
      "Combine with cognitive training (memory games, music therapy)",
      "Medications: donepezil, memantine under neurologist guidance",
      "Caregiver involvement in yoga sessions recommended",
      "MMSE (Mini Mental State Exam) at each visit to track progression"
    ],
    sources: [
      "Yoga Sutras of Patanjali — Book 3 (Dharana — concentration and memory training)",
      "Goraksha Paddhati — Chapter 2 (Pranayama and mind purification)"
    ]
  },

  stroke: {
    diseaseName: "Stroke",
    intent:
      "Post-stroke yoga improves motor function, balance, and reduces depression through gentle movement, mindfulness, and breathing exercises.",
    asanas: [
      {
        name: "Shavasana (Corpse Pose)",
        purpose: "Foundation of post-stroke rehabilitation — promotes neuroplasticity through relaxation",
        howTo: "Lie flat. Progressive muscle relaxation from toes to head. 20 minutes.",
        duration: "20 minutes",
        frequency: "Daily"
      },
      {
        name: "Yoga Nidra (Yogic Sleep)",
        purpose: "Guided relaxation that promotes neural rewiring and reduces post-stroke depression",
        howTo: "Lie down. Follow audio guide for body scanning and breath awareness.",
        duration: "20–40 minutes",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Balances brain hemispheres, improves neural connectivity post-stroke",
        howTo: "Gentle alternate nostril breathing. Only if arms are functional. Use adapted technique if needed.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Promotes neuroplasticity through vibration, reduces anxiety",
        howTo: "Slow deep inhale. Long gentle hum on exhale. 10 rounds.",
        duration: "5 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "All yoga must be cleared by neurologist and physiotherapist post-stroke",
      "No inverted poses with haemorrhagic stroke history",
      "Modified poses needed for hemiplegic patients",
      "Avoid overexertion — neurological fatigue is common post-stroke"
    ],
    doctorAdvice: [
      "Yoga is adjunct to standard stroke rehabilitation (physio, OT, speech therapy)",
      "NIHSS score guides exercise intensity",
      "Antiplatelet/anticoagulation therapy: do not discontinue",
      "Blood pressure control critical — target <130/80 mmHg",
      "Carotid stenting or surgery may precede yoga rehabilitation"
    ],
    sources: [
      "Siva Samhita — Chapter 5 (Pranayama restores vital force to paralysed regions)",
      "Hatha Yoga Pradipika — Chapter 4 (Samadhi / deep states for healing)"
    ]
  },

  parkinsons: {
    diseaseName: "Parkinson's Disease",
    intent:
      "Yoga improves balance, gait, flexibility and reduces tremor amplitude in Parkinson's patients through proprioceptive training and mindful movement.",
    asanas: [
      {
        name: "Tadasana (Mountain Pose)",
        purpose: "Postural training — reduces Parkinsonian stooped posture",
        howTo: "Stand tall, feet hip-width. Roll shoulders back. Lift sternum. Hold 1–2 minutes.",
        duration: "1–2 minutes",
        frequency: "Multiple times daily"
      },
      {
        name: "Vrikshasana (Tree Pose)",
        purpose: "Balance training — reduces fall risk in Parkinson's",
        howTo: "Near a wall. One leg balance. Hold wall if needed. 20 seconds each side.",
        duration: "20 seconds each side",
        frequency: "Daily with support"
      },
      {
        name: "Virabhadrasana (Warrior I)",
        purpose: "Builds leg strength and improves gait",
        howTo: "Step right foot forward, knee bent. Arms raised. Warrior stance. Hold 30 seconds.",
        duration: "30 seconds each side",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Calms the nervous system, may reduce tremor via parasympathetic activation",
        howTo: "Slow gentle alternate nostril breathing. Sit securely. 10 rounds.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Vocal vibration training — helps with hypophonia (soft voice) in Parkinson's",
        howTo: "Produce a sustained low hum. Gradually increase volume. Focus on vibration in chest.",
        duration: "5–10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Always practice near support or with spotter — fall risk is high",
      "Avoid rapid transitions between poses",
      "No hot yoga — dysautonomia can cause fainting",
      "Dyskinesia from levodopa — time yoga to avoid peak-dose movements"
    ],
    doctorAdvice: [
      "Levodopa/carbidopa is the primary treatment — time yoga around medication peak",
      "Deep brain stimulation (DBS) may dramatically improve motor function",
      "LSVT BIG (physical therapy) specifically designed for Parkinson's",
      "Swallowing exercises important — aspiration is a risk",
      "Neurologist review every 3–6 months"
    ],
    sources: [
      "Goraksha Paddhati — Chapter 1 (Yoga for tremor and nervous disorders)",
      "Gheranda Samhita — Chapter 2 (Asanas for neurological conditions)"
    ]
  },

  "sleep-apnea": {
    diseaseName: "Sleep Apnea",
    intent:
      "Yoga strengthens the pharyngeal muscles, reduces obesity (the main risk factor), and promotes deep restorative sleep through pranayama and relaxation.",
    asanas: [
      {
        name: "Suptabaddhakonasana (Reclined Bound Angle Pose)",
        purpose: "Opens chest and throat, promotes deep relaxed breathing",
        howTo: "Lie on back. Soles of feet together, knees dropping. Bolster under spine if needed. Rest 5 min.",
        duration: "5 minutes",
        frequency: "Before sleep daily"
      },
      {
        name: "Setubandhasana (Bridge Pose)",
        purpose: "Strengthens neck and throat muscles, opens the airway",
        howTo: "Lie on back, knees bent. Lift hips. Hold 30 seconds. Repeat 5 times.",
        duration: "30 seconds each",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Ujjayi (Ocean Breath)",
        purpose: "Strengthens pharyngeal muscles that collapse during apnea episodes",
        howTo: "Constrict the back of the throat. Breathe in and out through nose with ocean sound.",
        duration: "10 minutes",
        frequency: "Daily, especially before bed"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Clears nasal passages, improves nasal airflow to reduce mouth breathing",
        howTo: "Slow alternate nostril breathing, 4:4:8 ratio. 15 rounds.",
        duration: "15 minutes",
        frequency: "Before sleep"
      }
    ],
    contraindications: [
      "CPAP therapy is the gold standard — yoga is adjunct only",
      "Avoid breath retention practices with severe sleep apnea",
      "No sedatives before yoga (increases airway relaxation)",
      "Side-sleeping position yoga is preferred over supine"
    ],
    doctorAdvice: [
      "Sleep study (polysomnography) for diagnosis and severity grading",
      "CPAP machine: prescribed for AHI >15",
      "Weight loss of 10% can reduce AHI by 26%",
      "Avoid alcohol and sedatives at night",
      "ENT evaluation for anatomical causes (deviated septum, enlarged tonsils)"
    ],
    sources: [
      "Gheranda Samhita — Chapter 5 (Ujjayi pranayama for throat and airway)",
      "Hatha Yoga Pradipika — Chapter 2 (Ujjayi — victorious breath)"
    ]
  },

  "skin-cancer": {
    diseaseName: "Skin Cancer",
    intent:
      "Yoga supports oncology treatment by reducing anxiety, boosting immunity, and promoting the healing response during and after skin cancer treatment.",
    asanas: [
      {
        name: "Viparita Karani (Legs-Up-the-Wall)",
        purpose: "Boosts lymphatic drainage and immune function",
        howTo: "Lie with legs up a wall. Rest 10 minutes. Deep slow breathing.",
        duration: "10 minutes",
        frequency: "Daily"
      },
      {
        name: "Sarvangasana (Shoulder Stand — modified)",
        purpose: "Stimulates thyroid and immune system",
        howTo: "With blanket support, lift legs overhead, support back with hands. Gentle and supported version.",
        duration: "2–5 minutes",
        frequency: "Daily (avoid if skin lesions are in areas under pressure)"
      }
    ],
    pranayama: [
      {
        name: "Sitali / Sitkari (Cooling Breath)",
        purpose: "Reduces inflammatory heat in the body associated with cancer treatment",
        howTo: "Cool breath through rolled tongue or clenched teeth. Exhale through nose.",
        duration: "5 minutes",
        frequency: "Daily"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Reduces treatment anxiety and balances immune function",
        howTo: "Gentle alternate nostril breathing. 10 rounds.",
        duration: "10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Avoid pressure or friction on surgical sites or radiated skin",
      "Avoid prolonged sun exposure for all skin cancer types",
      "Modify poses to avoid pressure on excision biopsy sites",
      "Immunosuppressive chemotherapy: avoid public yoga classes (infection risk)"
    ],
    doctorAdvice: [
      "Surgical excision is the primary treatment — yoga is supportive",
      "Sun protection (SPF 50+, UV-protective clothing) is essential",
      "Annual full-body skin examination by dermatologist",
      "Melanoma: sentinel node biopsy and oncologist staging required",
      "Immunotherapy (checkpoint inhibitors) for advanced melanoma"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 3 (Mudras and immune stimulation)",
      "Siva Samhita — Chapter 5 (Pranayama for purification of the blood)"
    ]
  },

  "lung-cancer": {
    diseaseName: "Lung Cancer",
    intent:
      "Pranayama rebuilds lung capacity, reduces treatment-related fatigue, and improves quality of life during lung cancer therapy.",
    asanas: [
      {
        name: "Ardha Chandrasana (Half Moon Pose — seated modification)",
        purpose: "Gently expands the chest and remaining lung tissue",
        howTo: "Seated modification: sit tall, raise right arm over head leaning left. Hold 20 seconds.",
        duration: "20 seconds each side",
        frequency: "Daily"
      },
      {
        name: "Bhujangasana (Cobra Pose — gentle)",
        purpose: "Opens the chest and improves breathing depth",
        howTo: "Lie face down, hands under shoulders. Gentle lift — elbows bent. Hold 20 seconds.",
        duration: "20 seconds",
        frequency: "Daily (if tolerated)"
      }
    ],
    pranayama: [
      {
        name: "Bhastrika (Bellows Breath — gentle version)",
        purpose: "Strengthens remaining lung tissue, improves oxygenation",
        howTo: "Gentle bellows breathing. Start with 10 breaths. Build slowly over weeks.",
        duration: "3 minutes",
        frequency: "Daily (only after oncologist clearance)"
      },
      {
        name: "Anulom Vilom (Alternate Nostril Breathing)",
        purpose: "Balances lung function, reduces anxiety around breathing difficulty",
        howTo: "Slow alternate nostril breathing, 4:4:8 ratio. 10 rounds. Focus on expanding both sides.",
        duration: "10 minutes",
        frequency: "Twice daily"
      }
    ],
    contraindications: [
      "All exercise after lung surgery must be oncologist-approved",
      "Post-pneumonectomy: severely limit breath work — only Shavasana initially",
      "Avoid Bhastrika if haemoptysis (coughing blood)",
      "Avoid vigorous pranayama during active chemotherapy cycle"
    ],
    doctorAdvice: [
      "PET-CT and biopsy essential for staging and treatment planning",
      "Surgery (lobectomy/pneumonectomy), radiation, and targeted therapy per stage",
      "Smoking cessation — even after diagnosis, it improves outcomes",
      "Pulmonary rehabilitation program after surgery",
      "Targeted therapy (EGFR/ALK inhibitors) for eligible mutations"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 2 (Bhastrika and pranayama for lung conditions)",
      "Gheranda Samhita — Chapter 5 (Pranayama for chest diseases)"
    ]
  },

  "breast-cancer": {
    diseaseName: "Breast Cancer",
    intent:
      "Yoga reduces treatment-related fatigue, lymphedema, anxiety and depression in breast cancer patients and survivors.",
    asanas: [
      {
        name: "Gomukhasana (Cow Face Pose)",
        purpose: "Stretches pectoral muscles and lymphatic channels in axilla after mastectomy",
        howTo: "Arms behind back in clasp. Start with gentle arm stretches if post-surgery range is limited.",
        duration: "30–60 seconds",
        frequency: "Daily"
      },
      {
        name: "Dhanurasana (Bow Pose — modified)",
        purpose: "Strengthens back muscles weakened after mastectomy",
        howTo: "Modified version: only lift chest or only lift legs, not both. Gentle progression.",
        duration: "20 seconds",
        frequency: "3 times, when cleared by surgeon"
      }
    ],
    pranayama: [
      {
        name: "Sitali (Cooling Breath)",
        purpose: "Reduces hot flashes caused by hormonal therapy (tamoxifen/aromatase inhibitors)",
        howTo: "Cool breath through rolled tongue. Slow and gentle. Exhale through nose.",
        duration: "5 minutes",
        frequency: "During hot flash episodes or daily"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Reduces anxiety and fear associated with cancer diagnosis",
        howTo: "Slow alternate nostril breathing, 4:4:8 ratio. 15 rounds.",
        duration: "10–15 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "No arm exercises beyond surgeon-approved range after mastectomy/lumpectomy",
      "Avoid poses that compress the arm on the surgical side if lymphedema present",
      "No deep chest massage over radiation field",
      "Avoid vigorous exercise during chemotherapy cycles"
    ],
    doctorAdvice: [
      "BRCA1/BRCA2 genetic testing recommended for family history",
      "Hormonal therapy (tamoxifen/letrozole) for 5–10 years post-surgery",
      "Annual mammography and MRI in high-risk patients",
      "Lymphedema physiotherapy for arm swelling",
      "Breast surgeon + oncologist + reconstructive surgeon team approach"
    ],
    sources: [
      "Gheranda Samhita — Chapter 2 (Asanas for healing and recovery)",
      "Hatha Yoga Pradipika — Chapter 3 (Mudras for immunity and healing)"
    ]
  },

  "diabetic-retinopathy": {
    diseaseName: "Diabetic Retinopathy",
    intent:
      "Gentle yoga and pranayama improve blood glucose control (the root cause) and reduce intraocular pressure, protecting retinal vessels.",
    asanas: [
      {
        name: "Shavasana (Corpse Pose)",
        purpose: "Reduces blood pressure — a key risk factor for retinopathy progression",
        howTo: "Lie flat. Complete relaxation. 15–20 minutes. Avoid all inversions.",
        duration: "15–20 minutes",
        frequency: "Daily"
      },
      {
        name: "Tratak (Candle Gazing — Drishti)",
        purpose: "Strengthens eye muscles and improves concentration without physical exertion",
        howTo: "Gaze at a candle flame at eye level 50 cm away without blinking. 2–5 minutes.",
        duration: "2–5 minutes",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Lowers blood sugar and reduces intraocular pressure",
        howTo: "Slow gentle alternate nostril breathing, 4:4:8. 15 rounds. NO forceful retention.",
        duration: "10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Absolutely NO inverted poses (Shirshasana, Sarvangasana) — dramatically raises IOP",
      "Avoid Kapalabhati — raises blood pressure and IOP",
      "Avoid breath retention (Kumbhaka) — raises IOP",
      "No Bhastrika or vigorous pranayama",
      "Laser treatment for active retinopathy before any exertion"
    ],
    doctorAdvice: [
      "Annual dilated fundus examination for all diabetics",
      "Strict blood glucose control: HbA1c <7%",
      "Blood pressure control: <130/80 mmHg protects retinal vessels",
      "Anti-VEGF injections (ranibizumab/bevacizumab) for proliferative retinopathy",
      "Laser photocoagulation for severe non-proliferative retinopathy"
    ],
    sources: [
      "Siva Samhita — Chapter 4 (Trataka / eye gazing practices)",
      "Hatha Yoga Pradipika — Chapter 2 (Safe pranayama without strain)"
    ]
  },

  glaucoma: {
    diseaseName: "Glaucoma",
    intent:
      "Only gentle, non-inverted yoga is safe for glaucoma. Relaxation and careful pranayama can reduce systemic blood pressure without raising intraocular pressure.",
    asanas: [
      {
        name: "Shavasana (Corpse Pose)",
        purpose: "Reduces IOP through deep relaxation and lowered blood pressure",
        howTo: "Lie flat. Complete muscle relaxation. Head in neutral position (no chin tuck).",
        duration: "15–20 minutes",
        frequency: "Daily"
      },
      {
        name: "Makarasana (Crocodile Pose)",
        purpose: "Prone relaxation — does NOT raise IOP unlike full inversions",
        howTo: "Lie face down. Arms folded under forehead. Relax completely. Breathe naturally.",
        duration: "10 minutes",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Bhramari (Humming Bee Breath)",
        purpose: "Reduces anxiety and systemic blood pressure without raising IOP",
        howTo: "Slow gentle inhale. Plug ears with thumbs. Low gentle hum on exhale. Do not strain.",
        duration: "5 minutes",
        frequency: "Daily"
      },
      {
        name: "Sitali (Cooling Breath)",
        purpose: "Lowers blood pressure and IOP",
        howTo: "Cool breath through rolled tongue. Slow and gentle. Exhale through nose.",
        duration: "5 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "ABSOLUTE CONTRAINDICATION: All inversions (Shirshasana, Adho Mukha Svanasana, Sarvangasana)",
      "Avoid Kapalabhati and Bhastrika — both raise IOP",
      "No breath retention (Kumbhaka)",
      "No hot yoga or vigorous sequences",
      "Downward Dog is contraindicated — raises IOP significantly"
    ],
    doctorAdvice: [
      "IOP measurement every 3–6 months",
      "Glaucoma drops (latanoprost, timolol) must be used as prescribed — never skip",
      "Target IOP depends on nerve damage severity — per glaucoma specialist",
      "Visual field tests annually",
      "Trabeculectomy or laser (SLT) if drops insufficient"
    ],
    sources: [
      "Gheranda Samhita — Chapter 5 (Safe pranayama without strain)",
      "Hatha Yoga Pradipika — Chapter 2 (Sitali for cooling and reducing pressure)"
    ]
  },

  cataract: {
    diseaseName: "Cataract",
    intent:
      "Yoga can slow cataract progression by improving antioxidant status, reducing blood sugar (a risk factor), and providing eye exercise — though surgery is the cure.",
    asanas: [
      {
        name: "Tratak (Candle Gazing)",
        purpose: "Strengthens eye muscles and lacrimal glands; traditional eye purification",
        howTo: "Gaze at a candle or bright dot at eye level 50 cm away. Blink when needed. 2–5 minutes.",
        duration: "2–5 minutes",
        frequency: "Daily"
      },
      {
        name: "Chandra Namaskar (Moon Salutation — gentle version)",
        purpose: "Full body gentle exercise improving circulation and antioxidant delivery",
        howTo: "Gentle flowing sequence. Slower and more meditative than Sun Salutation.",
        duration: "5–10 minutes",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Improves overall antioxidant status and systemic circulation",
        howTo: "Slow alternate nostril breathing. 15 rounds.",
        duration: "10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "Post-cataract surgery: no eye rubbing, no bending exercises for 2 weeks",
      "Avoid Shirshasana post-surgery",
      "Avoid Tratak immediately after surgery",
      "No water sports or swimming for 4 weeks post-surgery"
    ],
    doctorAdvice: [
      "Phacoemulsification (lens replacement) is curative — yoga cannot dissolve a cataract",
      "Surgery indicated when vision affects daily life (usually <6/18)",
      "Blood glucose control in diabetics slows progression",
      "Avoid steroid medications long-term (cause posterior subcapsular cataract)",
      "UV-protective sunglasses reduce progression"
    ],
    sources: [
      "Hatha Yoga Pradipika — Chapter 2 (Tratak — eye gazing purification)",
      "Gheranda Samhita — Chapter 1 (Shatkarma / Tratak for eye health)"
    ]
  },

  "bone-fracture": {
    diseaseName: "Bone Fracture",
    intent:
      "Post-fracture yoga improves circulation to healing bone, prevents muscle wasting during immobilisation, and rebuilds strength safely after cast removal.",
    asanas: [
      {
        name: "Tadasana (Mountain Pose)",
        purpose: "Weight-bearing for lower-limb fractures (after fracture healing confirmed by X-ray)",
        howTo: "Stand tall. Even weight distribution. Begin with partial weight-bearing progression.",
        duration: "1–2 minutes",
        frequency: "Daily (once cleared by orthopaedic surgeon)"
      },
      {
        name: "Vrikshasana (Tree Pose — supported)",
        purpose: "Balance retraining after lower limb fracture recovery",
        howTo: "Near a wall. Very gentle weight shift. Progress to unsupported over weeks.",
        duration: "20 seconds each side",
        frequency: "Daily"
      }
    ],
    pranayama: [
      {
        name: "Ujjayi (Ocean Breath)",
        purpose: "Maintains mental calmness during painful fracture recovery; supports healing",
        howTo: "Slow deep breathing through nose with gentle throat constriction. Smooth in and out.",
        duration: "10 minutes",
        frequency: "Daily, especially during immobilisation"
      },
      {
        name: "Nadi Shodhana (Alternate Nostril Breathing)",
        purpose: "Reduces pain perception and improves sleep during fracture recovery",
        howTo: "Slow gentle alternate nostril breathing. 10 rounds. No retention.",
        duration: "10 minutes",
        frequency: "Daily"
      }
    ],
    contraindications: [
      "NO yoga postures involving the fractured limb until X-ray confirms union",
      "No weight-bearing without orthopaedic surgeon clearance",
      "Avoid twisting poses near spinal fractures",
      "Osteoporotic fractures: extremely gentle yoga only under physiotherapist supervision"
    ],
    doctorAdvice: [
      "X-ray at 6 weeks to assess union; DEXA scan if osteoporosis suspected",
      "Calcium 1200mg/day + Vitamin D 800–1000 IU/day for bone healing",
      "Bisphosphonates (alendronate) for osteoporosis prevention",
      "Physiotherapy is the primary rehabilitation modality",
      "Protein intake 1.2g/kg/day supports bone matrix synthesis"
    ],
    sources: [
      "Siva Samhita — Chapter 4 (Asanas for bone and joint disorders)",
      "Sushruta Samhita — Nidanasthana Chapter 15 (Bone diseases and rehabilitation)"
    ]
  }
};

export function getStaticYogaForDisease(slug: string): DiseaseYogaEntry | null {
  return DISEASE_YOGA_MAP[slug] ?? null;
}
