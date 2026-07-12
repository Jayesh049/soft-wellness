// bodymap-data.jsx — organ map data for the Body Health Map
// Coordinate space: 1000 × 780 (matches the SVG viewBox + %-positioned nodes).
// status: perfect | high | low | watch | soon | nodata
// model: filename in uploads/ (live 3D viewer) or null

const ORGANS = [
  {
    id: 'brain', name: 'Brain', system: 'Nervous System', icon: 'brain',
    status: 'soon', score: '—', x: 500, y: 88, onBody: true, model: null,
    desc: 'The control centre of the nervous system — coordinates cognition, movement, and autonomic regulation. Imaging pipeline (MRI tumour detection) is being prepared.',
    findings: [],
    clinical: 'No neuro-imaging on file yet. Once an MRI is uploaded, the brain-tumour ML pipeline will segment and grade any lesion and surface it here.',
  },
  {
    id: 'thyroid', name: 'Thyroid', system: 'Endocrine System', icon: 'gauge',
    status: 'high', score: 'TSH 6.8', x: 778, y: 200, bx: 528, by: 200, model: null,
    desc: 'Butterfly-shaped gland regulating metabolism via T3/T4. Elevated TSH with low-normal T4 suggests early hypothyroidism.',
    findings: [
      { label: 'TSH', value: '6.8 mIU/L', tone: 'high' },
      { label: 'Free T4', value: '0.9 ng/dL', tone: 'watch' },
      { label: 'Anti-TPO', value: 'Positive', tone: 'high' },
    ],
    clinical: 'Pattern is consistent with subclinical → early overt hypothyroidism, likely autoimmune (Hashimoto) given positive anti-TPO. Consider repeat TSH/Free-T4 in 6–8 weeks and discuss low-dose levothyroxine.',
  },
  {
    id: 'heart', name: 'Heart', system: 'Cardiovascular System', icon: 'heart',
    status: 'high', score: 'Risk 0.71', x: 822, y: 322, bx: 548, by: 308, model: 'heart-realistic.html',
    desc: 'A muscular four-chambered pump driving systemic and pulmonary circulation. The clinical model flags elevated cardiovascular risk from the lipid panel and blood pressure.',
    findings: [
      { label: 'LDL', value: '168 mg/dL', tone: 'high' },
      { label: 'Blood pressure', value: '146 / 94', tone: 'high' },
      { label: 'Resting HR', value: '88 bpm', tone: 'watch' },
    ],
    clinical: 'Heart-disease pipeline returns a 0.71 risk score driven by LDL, BP and resting HR. Recommend ASCVD recalculation, lifestyle counselling, and consider statin initiation per guideline thresholds.',
  },
  {
    id: 'lungs', name: 'Lungs', system: 'Respiratory System', icon: 'lung',
    status: 'nodata', score: 'No data', x: 226, y: 296, bx: 462, by: 292, model: null,
    desc: 'Paired organs of gas exchange. No chest X-ray or spirometry on file — the pneumonia / TB imaging pipelines are ready when an image is uploaded.',
    findings: [],
    clinical: 'No respiratory data available. Upload a chest X-ray to run the pneumonia and tuberculosis detection models.',
  },
  {
    id: 'liver', name: 'Liver', system: 'Hepatic System', icon: 'organ',
    status: 'perfect', score: 'NFS −1.2', x: 186, y: 432, bx: 452, by: 412, model: null,
    desc: 'The body\u2019s metabolic hub — synthesis, detoxification and bile production. Liver function tests are within normal limits with a low fibrosis score.',
    findings: [
      { label: 'ALT', value: '24 U/L', tone: 'perfect' },
      { label: 'AST', value: '22 U/L', tone: 'perfect' },
      { label: 'Bilirubin', value: '0.7 mg/dL', tone: 'perfect' },
    ],
    clinical: 'Hepatic panel is unremarkable; NAFLD fibrosis score is reassuring. No action needed — routine surveillance only.',
  },
  {
    id: 'pancreas', name: 'Pancreas', system: 'Endocrine / Digestive', icon: 'drop',
    status: 'perfect', score: 'HbA1c 5.4', x: 814, y: 454, bx: 550, by: 432, model: null,
    desc: 'Dual-role gland producing insulin and digestive enzymes. Glycaemic markers are within the healthy range.',
    findings: [
      { label: 'HbA1c', value: '5.4 %', tone: 'perfect' },
      { label: 'Fasting glucose', value: '92 mg/dL', tone: 'perfect' },
    ],
    clinical: 'Diabetes pipeline returns low risk. Glycaemic control is excellent; reassess at next annual screen.',
  },
  {
    id: 'kidneys', name: 'Kidneys', system: 'Renal System', icon: 'organ',
    status: 'perfect', score: 'eGFR 96', x: 214, y: 560, bx: 458, by: 470, model: 'kidney-realistic.html',
    desc: 'Paired filtration organs maintaining fluid, electrolyte and acid-base balance. Renal function is robust with normal filtration and no proteinuria.',
    findings: [
      { label: 'eGFR', value: '96 mL/min', tone: 'perfect' },
      { label: 'Creatinine', value: '0.9 mg/dL', tone: 'perfect' },
      { label: 'Urine ACR', value: '8 mg/g', tone: 'perfect' },
    ],
    clinical: 'Chronic-kidney-disease pipeline finds no impairment (Stage G1). Filtration and albumin excretion are normal.',
  },
  {
    id: 'stomach', name: 'Stomach', system: 'Digestive System', icon: 'organ',
    status: 'watch', score: 'H. pylori +', x: 500, y: 415, onBody: true, model: 'stomach-realistic.html',
    desc: 'Muscular sac that begins protein digestion via acid and pepsin. A positive H. pylori antigen with reported dyspepsia warrants attention.',
    findings: [
      { label: 'H. pylori Ag', value: 'Positive', tone: 'high' },
      { label: 'Symptoms', value: 'Dyspepsia', tone: 'watch' },
    ],
    clinical: 'Positive H. pylori with epigastric symptoms supports eradication therapy (triple regimen) and a confirmatory urea breath test 4 weeks after treatment.',
  },
  {
    id: 'intestines', name: 'Intestines', system: 'Digestive System', icon: 'organ',
    status: 'perfect', score: 'Normal', x: 790, y: 578, bx: 548, by: 500, model: 'intestines-realistic.html',
    desc: 'Small and large bowel responsible for nutrient absorption and waste formation. Inflammatory and occult-blood markers are negative.',
    findings: [
      { label: 'Faecal calprotectin', value: '28 µg/g', tone: 'perfect' },
      { label: 'Occult blood', value: 'Negative', tone: 'perfect' },
    ],
    clinical: 'No evidence of inflammatory bowel disease or occult bleeding. Continue age-appropriate screening.',
  },
  {
    id: 'blood', name: 'Blood', system: 'Haematologic System', icon: 'drop',
    status: 'low', score: 'Hb 10.6', x: 500, y: 548, onBody: true, model: null,
    desc: 'The circulating tissue carrying oxygen, nutrients and immune cells. The CBC shows a mild microcytic anaemia.',
    findings: [
      { label: 'Haemoglobin', value: '10.6 g/dL', tone: 'low' },
      { label: 'MCV', value: '74 fL', tone: 'low' },
      { label: 'Ferritin', value: '11 ng/mL', tone: 'low' },
    ],
    clinical: 'Microcytic, hypochromic indices with low ferritin indicate iron-deficiency anaemia. Start oral iron, investigate source of loss, and recheck CBC in 4 weeks.',
  },
  {
    id: 'bladder', name: 'Bladder', system: 'Urinary System', icon: 'organ',
    status: 'soon', score: '—', x: 236, y: 680, bx: 472, by: 558, model: null,
    desc: 'Hollow muscular reservoir storing urine before voiding. Urinalysis module is queued.',
    findings: [],
    clinical: 'No urinalysis on file. Once added, infection and haematuria flags will appear here.',
  },
  {
    id: 'bones', name: 'Bones', system: 'Skeletal System', icon: 'organ',
    status: 'low', score: 'T −2.1', x: 802, y: 694, bx: 550, by: 582, model: null,
    desc: 'The structural framework and mineral reservoir. DEXA indicates low bone mineral density in the osteopenic range.',
    findings: [
      { label: 'T-score', value: '−2.1', tone: 'low' },
      { label: 'Vitamin D', value: '18 ng/mL', tone: 'low' },
    ],
    clinical: 'T-score of −2.1 is osteopenic with concurrent vitamin-D insufficiency. Recommend vitamin-D + calcium repletion, weight-bearing exercise, and a FRAX assessment.',
  },
];

const STATUS = {
  perfect: { label: 'Perfect',  color: '#56cd96', soft: 'rgba(86,205,150,.16)' },
  high:    { label: 'High',     color: '#ef7d7b', soft: 'rgba(239,125,123,.16)' },
  low:     { label: 'Low',      color: '#e6a85c', soft: 'rgba(230,168,92,.16)' },
  watch:   { label: 'Watch',    color: '#e6a85c', soft: 'rgba(230,168,92,.16)' },
  soon:    { label: 'Soon',     color: '#6f6c98', soft: 'rgba(111,108,152,.14)' },
  nodata:  { label: 'No data',  color: '#6f6c98', soft: 'rgba(111,108,152,.14)' },
};

const NAV = [
  { id: 'dp', label: 'Doctors & Patients', icon: 'users' },
  { id: 'dh', label: 'Disease Hub', icon: 'pulse', badge: '20' },
  { id: 'pc', label: 'Patient Chat', icon: 'chat' },
  { id: 'ra', label: 'Report Analyzer', icon: 'file', active: true },
  { id: 'hi', label: 'History', icon: 'clock' },
  { id: 'ab', label: 'About & Sources', icon: 'book' },
];

const CATEGORIES = [
  { label: 'Imaging', count: 12, icon: 'eye' },
  { label: 'Clinical', count: 6, icon: 'pulse' },
  { label: 'Signal', count: 2, icon: 'wave' },
  { label: 'ML Sidecar', count: null, icon: 'spark' },
];

const TABS = ['Platform', 'Diseases', 'Chat', 'Report', 'History', 'About'];

Object.assign(window, { ORGANS, STATUS, NAV, CATEGORIES, TABS });
