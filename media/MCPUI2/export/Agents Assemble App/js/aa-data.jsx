// aa-data.jsx — shared clinical/care data for Report → Foods / Yoga / Elements pages.
// Education-grade defaults grounded in standard references (Harrison's, ADA, Charaka,
// Hatha Yoga Pradipika). Swap with the user's own corpus values when provided.

// ── analyzed report summary (mirrors Body Health Lab findings) ──
const REPORT = {
  file: 'report.pdf',
  patient: 'Aarav Sharma',
  parsedElements: 76,
  organPanels: 10,
  date: '14 June 2025',
  band: 'medium',
  flagged: 5, normal: 64, watch: 7,
};

// ── conditions detected (drive the care pages) ──
const CONDITIONS = [
  { id: 'hyperten', name: 'Hypertension', em: '🫀', risk: 'hi', detail: 'BP 146/94 · LDL 168', score: 0.71 },
  { id: 'thyroid', name: 'Hypothyroid (early)', em: '🦋', risk: 'md', detail: 'TSH 6.8 · anti-TPO +', score: 0.54 },
  { id: 'anaemia', name: 'Iron-deficiency anaemia', em: '🩸', risk: 'md', detail: 'Hb 10.6 · ferritin 11', score: 0.5 },
  { id: 'bone', name: 'Osteopenia', em: '🦴', risk: 'md', detail: 'T −2.1 · Vit-D 18', score: 0.42 },
];

// ── FOODS page: per condition, eat-more / go-easy + where/how + sources ──
const FOODS = [
  {
    id: 'hyperten', name: 'Hypertension', em: '🫀',
    eat: [
      { em: '🍌', name: 'Banana', note: 'potassium · 1/day, morning' },
      { em: '🥬', name: 'Leafy greens', note: 'palak, methi · lunch' },
      { em: '🫐', name: 'Berries', note: 'flavonoids · snack' },
      { em: '🥣', name: 'Oats', note: 'soluble fibre · breakfast' },
      { em: '🧄', name: 'Garlic', note: 'allicin · in cooking' },
      { em: '🐟', name: 'Fatty fish', note: 'omega-3 · 2×/week' },
    ],
    avoid: [
      { em: '🧂', name: 'Excess salt', note: 'keep < 5 g/day' },
      { em: '🥓', name: 'Processed meat', note: 'high sodium' },
      { em: '🍟', name: 'Fried/fast food', note: 'trans fat' },
    ],
    tip: 'DASH-style plate: half vegetables, lean protein, whole grains. Potassium-rich fruit balances sodium.',
    src: ['DASH trial', 'AHA 2023', 'Charaka · Sutrasthana'],
  },
  {
    id: 'thyroid', name: 'Hypothyroid', em: '🦋',
    eat: [
      { em: '🥜', name: 'Brazil nuts', note: 'selenium · 1–2/day' },
      { em: '🐟', name: 'Fish & eggs', note: 'iodine + D' },
      { em: '🥛', name: 'Dairy', note: 'iodine, calcium' },
      { em: '🫘', name: 'Beans & lentils', note: 'zinc' },
    ],
    avoid: [
      { em: '🥦', name: 'Raw goitrogens', note: 'raw cabbage/broccoli in excess' },
      { em: '🍬', name: 'Refined sugar', note: 'metabolic load' },
      { em: '🌰', name: 'Excess soy', note: 'may affect absorption' },
    ],
    tip: 'Take thyroid medication on an empty stomach; wait 30–60 min before food, tea or calcium.',
    src: ['ATA guidelines', 'Harrison\u2019s · Endocrine'],
  },
  {
    id: 'anaemia', name: 'Iron-deficiency anaemia', em: '🩸',
    eat: [
      { em: '🥬', name: 'Spinach', note: 'non-haem iron · with lemon' },
      { em: '🫘', name: 'Rajma / lentils', note: 'iron + folate' },
      { em: '🍊', name: 'Citrus / amla', note: 'vit-C boosts absorption' },
      { em: '🌰', name: 'Dates & jaggery', note: 'iron · evening' },
      { em: '🥩', name: 'Lean red meat', note: 'haem iron (if non-veg)' },
    ],
    avoid: [
      { em: '☕', name: 'Tea/coffee with meals', note: 'tannins block iron' },
      { em: '🥛', name: 'Milk with iron meal', note: 'calcium competes' },
    ],
    tip: 'Pair iron foods with vitamin-C (lemon, amla, orange). Keep tea/coffee 1 hour away from meals.',
    src: ['WHO anaemia', 'ICMR-NIN', 'Charaka · Pandu'],
  },
  {
    id: 'bone', name: 'Osteopenia', em: '🦴',
    eat: [
      { em: '🥛', name: 'Milk & curd', note: 'calcium' },
      { em: '🧀', name: 'Paneer / cheese', note: 'calcium + protein' },
      { em: '🌞', name: 'Sun + Vit-D foods', note: 'egg yolk, mushroom' },
      { em: '🥬', name: 'Sesame (til)', note: 'plant calcium' },
    ],
    avoid: [
      { em: '🥤', name: 'Cola / soft drinks', note: 'phosphoric acid' },
      { em: '🧂', name: 'Excess salt', note: 'calcium loss' },
    ],
    tip: '15–20 min morning sunlight + weight-bearing exercise help bone density alongside calcium.',
    src: ['IOF', 'Endocrine Society', 'Charaka · Asthi'],
  },
];

// ── YOGA page: per condition, asanas / pranayama / exercise + cautions ──
const YOGA = [
  {
    id: 'hyperten', name: 'Hypertension', em: '🫀', goal: 'Calm the nervous system, lower resting BP',
    asanas: [
      { em: '🧘', name: 'Shavasana', dur: '5–10 min', note: 'deep relaxation' },
      { em: '🙆', name: 'Sukhasana + breath', dur: '5 min', note: 'seated calm' },
      { em: '🌉', name: 'Setu Bandha (supported)', dur: '1–2 min', note: 'gentle bridge' },
      { em: '🐈', name: 'Cat–Cow (Marjari)', dur: '8 rounds', note: 'spinal ease' },
    ],
    pranayama: [
      { em: '🌬️', name: 'Anulom-Vilom', dur: '5 min', note: 'alternate nostril' },
      { em: '🐝', name: 'Bhramari', dur: '6 rounds', note: 'humming, lowers BP' },
    ],
    exercise: [
      { em: '🚶', name: 'Brisk walk', dur: '30 min/day', note: 'moderate pace' },
      { em: '🏊', name: 'Swimming', dur: '2–3×/week', note: 'low impact' },
    ],
    caution: 'Avoid Kapalbhati, breath-retention and full inversions if BP is uncontrolled (>160).',
    src: ['Hatha Yoga Pradipika', 'AYUSH · Yoga for HTN'],
  },
  {
    id: 'thyroid', name: 'Hypothyroid', em: '🦋', goal: 'Stimulate the thyroid & metabolism',
    asanas: [
      { em: '🐟', name: 'Matsyasana (fish)', dur: '30–60 s', note: 'throat stretch' },
      { em: '🐪', name: 'Ustrasana (camel)', dur: '20–30 s', note: 'neck extension' },
      { em: '🌉', name: 'Sarvangasana (supported)', dur: '1 min', note: 'shoulder stand — gentle' },
      { em: '🐍', name: 'Bhujangasana (cobra)', dur: '20 s ×3', note: 'throat & spine' },
    ],
    pranayama: [
      { em: '🐝', name: 'Bhramari', dur: '6 rounds', note: 'throat resonance' },
      { em: '🌬️', name: 'Ujjayi', dur: '5 min', note: 'ocean breath' },
    ],
    exercise: [{ em: '🚶', name: 'Daily walk', dur: '30 min', note: 'metabolism' }],
    caution: 'Skip deep neck compression (full shoulder stand) without supervision; ease off if dizzy.',
    src: ['Hatha Yoga Pradipika', 'AYUSH'],
  },
  {
    id: 'anaemia', name: 'Iron-deficiency anaemia', em: '🩸', goal: 'Gentle energy, improve circulation',
    asanas: [
      { em: '🦋', name: 'Baddha Konasana', dur: '1–2 min', note: 'butterfly, pelvic flow' },
      { em: '🧎', name: 'Balasana (child)', dur: '1–2 min', note: 'restful' },
      { em: '🦵', name: 'Viparita Karani', dur: '3–5 min', note: 'legs-up-wall' },
    ],
    pranayama: [{ em: '🌬️', name: 'Anulom-Vilom', dur: '5 min', note: 'oxygenation' }],
    exercise: [{ em: '🚶', name: 'Light walk', dur: '15–20 min', note: 'build gradually' }],
    caution: 'Energy may be low — keep practice gentle and stop if breathless or lightheaded.',
    src: ['AYUSH', 'Charaka · Pandu'],
  },
  {
    id: 'bone', name: 'Osteopenia', em: '🦴', goal: 'Weight-bearing load to build density',
    asanas: [
      { em: '🌳', name: 'Vrksasana (tree)', dur: '30 s/side', note: 'balance + load' },
      { em: '⚔️', name: 'Virabhadrasana (warrior)', dur: '30 s/side', note: 'leg & hip strength' },
      { em: '🔺', name: 'Trikonasana (triangle)', dur: '30 s/side', note: 'spine & hips' },
    ],
    pranayama: [{ em: '🌬️', name: 'Deep diaphragmatic', dur: '5 min', note: 'posture support' }],
    exercise: [
      { em: '🚶', name: 'Weight-bearing walk', dur: '30 min', note: 'daily' },
      { em: '🏋️', name: 'Light resistance', dur: '2×/week', note: 'with guidance' },
    ],
    caution: 'Avoid deep forward folds and spinal flexion under load; favour upright weight-bearing poses.',
    src: ['IOF exercise', 'Hatha Yoga Pradipika'],
  },
];

// ── ELEMENTS page: lab elements with value / reference / flag / why / fix ──
const ELEMENTS = [
  { id: 'ldl', name: 'LDL cholesterol', panel: 'Lipid', value: '168', unit: 'mg/dL', ref: '< 100', flag: 'hi',
    why: 'Higher LDL deposits in artery walls, raising heart-disease and stroke risk.',
    lower: 'Soluble fibre (oats), fewer fried foods, omega-3, regular cardio.', src: ['NCEP ATP III', 'AHA'] },
  { id: 'bp', name: 'Blood pressure', panel: 'Vitals', value: '146/94', unit: 'mmHg', ref: '< 120/80', flag: 'hi',
    why: 'Sustained high pressure strains the heart, kidneys and vessels.',
    lower: 'Reduce salt, DASH diet, daily walk, stress-lowering pranayama.', src: ['AHA 2023'] },
  { id: 'tsh', name: 'TSH', panel: 'Thyroid', value: '6.8', unit: 'mIU/L', ref: '0.4–4.0', flag: 'hi',
    why: 'A high TSH signals the thyroid is under-producing hormone (hypothyroid).',
    lower: 'Confirm with Free-T4/anti-TPO; doctor may start low-dose levothyroxine.', src: ['ATA'] },
  { id: 'hb', name: 'Haemoglobin', panel: 'CBC', value: '10.6', unit: 'g/dL', ref: '12–15', flag: 'lo',
    why: 'Low Hb means reduced oxygen-carrying capacity — fatigue, pallor.',
    lower: 'Iron-rich foods + vitamin-C; oral iron; find source of loss.', src: ['WHO anaemia'] },
  { id: 'ferritin', name: 'Ferritin', panel: 'Iron studies', value: '11', unit: 'ng/mL', ref: '30–300', flag: 'lo',
    why: 'Ferritin reflects iron stores; low value confirms iron deficiency.',
    lower: 'Iron repletion; recheck in 4–6 weeks.', src: ['BSH iron'] },
  { id: 'vitd', name: 'Vitamin D', panel: 'Metabolic', value: '18', unit: 'ng/mL', ref: '30–50', flag: 'lo',
    why: 'Low vitamin-D weakens calcium absorption and bone strength.',
    lower: 'Morning sun 15–20 min, fortified foods, supplement per doctor.', src: ['Endocrine Society'] },
  { id: 'tscore', name: 'DEXA T-score', panel: 'Bone', value: '−2.1', unit: 'SD', ref: '> −1.0', flag: 'lo',
    why: 'A T-score between −1 and −2.5 indicates osteopenia (low bone density).',
    lower: 'Calcium + vit-D, weight-bearing exercise, FRAX review.', src: ['IOF', 'WHO'] },
  { id: 'a1c', name: 'HbA1c', panel: 'Glycaemic', value: '5.4', unit: '%', ref: '< 5.7', flag: 'ok',
    why: '3-month average blood sugar — yours is in the healthy range.',
    lower: 'Maintain current diet and activity.', src: ['ADA 2024'] },
  { id: 'egfr', name: 'eGFR', panel: 'Renal', value: '96', unit: 'mL/min', ref: '> 90', flag: 'ok',
    why: 'Kidney filtration rate — normal (Stage G1).',
    lower: 'Stay hydrated; routine surveillance.', src: ['KDIGO'] },
  { id: 'alt', name: 'ALT', panel: 'Liver', value: '24', unit: 'U/L', ref: '7–56', flag: 'ok',
    why: 'Liver enzyme within normal limits.',
    lower: 'No action needed.', src: ['AASLD'] },
];

const FLAG = {
  hi: { label: 'High', color: 'var(--red)', soft: 'rgba(239,125,123,.12)' },
  lo: { label: 'Low', color: 'var(--amber)', soft: 'rgba(232,183,101,.12)' },
  ok: { label: 'Normal', color: 'var(--good)', soft: 'rgba(70,211,154,.12)' },
};

Object.assign(window, { REPORT, CONDITIONS, FOODS, YOGA, ELEMENTS, FLAG });
