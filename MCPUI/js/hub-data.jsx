// hub-data.jsx — themes + mock data for the Dr. Jungle Medical Hub
// Grounded in the real MCPServer / SHARP-on-MCP platform:
// 20 disease pipelines · lab report analyzer (76 elements, 10 organ panels) ·
// teleconsultations + DigiLocker verification · Vedic Ayurveda/Yoga RAG.

// ── 5 calm directions (palettes drawn from the design system's calm themes) ──
const THEMES = [
  {
    key: 'dawn', variant: 'dawn',
    name: 'Pastel Dawn', sanskrit: 'भोर', no: '01',
    blurb: 'Warm & whimsical — soft terracotta & rose, storybook calm.',
    display: "'Quicksand', sans-serif",
    vars: {
      bg: '#f7ede4', bg2: '#fbf3ec', surface: '#fffaf6', surface2: '#fdf0e8',
      border: '#f0ddcf', text: '#4a382e', soft: '#8c7466', mute: '#b6a293',
      primary: '#d97a52', primarySoft: '#fbe6da', onPrimary: '#fffaf6',
      accent: '#e0879f', accentSoft: '#fae3ea',
      riskLow: '#7fae84', riskMed: '#e0a35e', riskHigh: '#d97070',
      radius: '22px', shadow: '0 14px 36px -22px rgba(120,70,40,.55)',
      sideBg: '#fdf0e8', sideText: '#7a6356', sideActiveBg: '#fff',
      sideActive: '#d97a52', heroBg: 'linear-gradient(120deg,#fbe6da,#fae3ea)',
      ring: '#f0ddcf',
    },
  },
  {
    key: 'green', variant: 'green',
    name: 'Healing Green', sanskrit: 'पर्ण', no: '02',
    blurb: 'Balanced & robust — fresh forest sage, the clinical default.',
    display: "'Outfit', sans-serif",
    vars: {
      bg: '#eaf1ea', bg2: '#f1f6f0', surface: '#ffffff', surface2: '#f4f9f4',
      border: '#dbe8dc', text: '#1e3a2b', soft: '#577061', mute: '#8ea596',
      primary: '#3d8c61', primarySoft: '#e1efe5', onPrimary: '#ffffff',
      accent: '#c69a3c', accentSoft: '#f6edd6',
      riskLow: '#4ea773', riskMed: '#d3a23f', riskHigh: '#d5685a',
      radius: '18px', shadow: '0 12px 30px -20px rgba(30,70,45,.5)',
      sideBg: '#ffffff', sideText: '#577061', sideActiveBg: '#e1efe5',
      sideActive: '#3d8c61', heroBg: 'linear-gradient(120deg,#e1efe5,#eef6ea)',
      ring: '#dbe8dc',
    },
  },
  {
    key: 'moonlit', variant: 'moonlit',
    name: 'Moonlit Calm', sanskrit: 'चाँदनी', no: '03',
    blurb: 'Deep focus — indigo & lavender, soothing night mode.',
    display: "'Outfit', sans-serif", dark: true,
    vars: {
      bg: '#14182f', bg2: '#1a1f3c', surface: '#1e2342', surface2: '#262c50',
      border: 'rgba(255,255,255,.09)', text: '#e9e6ff', soft: '#aaa6d4', mute: '#6f6c98',
      primary: '#8b7fe0', primarySoft: 'rgba(139,127,224,.16)', onPrimary: '#ffffff',
      accent: '#ffd98a', accentSoft: 'rgba(255,217,138,.14)',
      riskLow: '#5fc99a', riskMed: '#e7c06a', riskHigh: '#e88a8a',
      radius: '18px', shadow: '0 18px 44px -24px rgba(0,0,0,.7)',
      sideBg: '#171b35', sideText: '#aaa6d4', sideActiveBg: 'rgba(139,127,224,.18)',
      sideActive: '#cfc7ff', heroBg: 'linear-gradient(120deg,#262c50,#3a2f63)',
      ring: 'rgba(255,255,255,.12)',
    },
  },
  {
    key: 'mist', variant: 'mist',
    name: 'Misty Teal', sanskrit: 'धुंध', no: '04',
    blurb: 'Airy & minimal — zen teal, generous whitespace.',
    display: "'Outfit', sans-serif",
    vars: {
      bg: '#eaf3f0', bg2: '#f1f8f6', surface: '#ffffff', surface2: '#f3faf8',
      border: '#dceae6', text: '#1f4a44', soft: '#5a8079', mute: '#93b3ac',
      primary: '#369a8c', primarySoft: '#e0f1ee', onPrimary: '#ffffff',
      accent: '#5fc4a8', accentSoft: '#e3f5ee',
      riskLow: '#43b39d', riskMed: '#d6a85c', riskHigh: '#d77a6e',
      radius: '16px', shadow: '0 10px 28px -22px rgba(20,70,64,.4)',
      sideBg: '#f1f8f6', sideText: '#5a8079', sideActiveBg: '#ffffff',
      sideActive: '#369a8c', heroBg: 'linear-gradient(120deg,#e0f1ee,#eaf6f1)',
      ring: '#dceae6',
    },
  },
  {
    key: 'canopy', variant: 'canopy',
    name: 'Canopy', sanskrit: 'वन', no: '05',
    blurb: 'Editorial & immersive — deep forest, amber sun, serif headings.',
    display: "'Newsreader', serif",
    vars: {
      bg: '#f3efe4', bg2: '#f8f5ec', surface: '#fffdf6', surface2: '#f4efe1',
      border: '#e6ddc9', text: '#22362a', soft: '#5d6c57', mute: '#9aa48f',
      primary: '#2f6b4b', primarySoft: '#e3ece1', onPrimary: '#fffdf6',
      accent: '#cf9a3a', accentSoft: '#f6ecd2',
      riskLow: '#4e9b6a', riskMed: '#cf9a3a', riskHigh: '#c2613f',
      radius: '13px', shadow: '0 14px 34px -22px rgba(40,55,40,.5)',
      sideBg: '#22362a', sideText: '#b9cbb3', sideActiveBg: 'rgba(255,255,255,.12)',
      sideActive: '#f4e6c0', heroBg: 'linear-gradient(120deg,#2f6b4b,#3f7a4a)',
      ring: '#e6ddc9',
    },
  },
];

// ── doctor (female, per request) ──
const DOCTOR = {
  name: 'Dr. Meera Nair',
  role: 'General Physician · Internal Medicine',
  reg: 'DigiLocker verified · MCI 2014-NR-0098',
  rating: '9.4',
  initials: 'MN',
};

// ── primary nav ──
const NAV = [
  { id: 'hub', label: 'Medical Hub', icon: 'grid' },
  { id: 'pipelines', label: 'Disease Pipelines', icon: 'pulse', badge: '20' },
  { id: 'reports', label: 'Report Analyzer', icon: 'file' },
  { id: 'organs', label: 'Organ Health', icon: 'organ' },
  { id: 'consults', label: 'Consultations', icon: 'chat', badge: '4' },
  { id: 'yoga', label: 'Nature Heals · Yoga', icon: 'leaf' },
  { id: 'knowledge', label: 'Knowledge · RAG', icon: 'book' },
];

// ── stat tiles ──
const STATS = [
  { label: 'Consultations today', value: '8', sub: '+2 vs. yesterday', icon: 'chat', trend: 'up' },
  { label: 'Reports to review', value: '5', sub: '76 lab elements each', icon: 'file', trend: 'flat' },
  { label: 'Care gaps flagged', value: '3', sub: 'FHIR · needs action', icon: 'alert', trend: 'down' },
  { label: 'Active patients', value: '142', sub: '9 new this week', icon: 'users', trend: 'up' },
];

// ── 20 disease pipelines (12 shown + "more") ──
const DISEASES = [
  { name: 'Diabetes', mod: 'Clinical', risk: 'med', icon: 'drop' },
  { name: 'Heart Disease', mod: 'Clinical', risk: 'high', icon: 'heart' },
  { name: 'Hypertension', mod: 'Clinical', risk: 'med', icon: 'gauge' },
  { name: 'Kidney Disease', mod: 'Clinical', risk: 'low', icon: 'organ' },
  { name: 'Liver Disease', mod: 'Clinical', risk: 'med', icon: 'organ' },
  { name: 'Stroke', mod: 'Clinical', risk: 'low', icon: 'brain' },
  { name: 'Pneumonia', mod: 'X-ray ML', risk: 'low', icon: 'lung' },
  { name: 'Tuberculosis', mod: 'Text ML', risk: 'low', icon: 'lung' },
  { name: 'Brain Tumor', mod: 'MRI ML', risk: 'low', icon: 'brain' },
  { name: 'Retinopathy', mod: 'Fundus ML', risk: 'med', icon: 'eye' },
  { name: "Parkinson's", mod: 'Voice signal', risk: 'low', icon: 'wave' },
  { name: 'Sleep Apnea', mod: 'STOP-BANG', risk: 'med', icon: 'wave' },
];

// ── today's consultations ──
const CONSULTS = [
  { time: '09:00', name: 'Aarav Sharma', reason: 'Follow-up · Diabetes', kind: 'Video', status: 'confirmed' },
  { time: '10:30', name: 'Priya Das', reason: 'Lab report review', kind: 'Chat', status: 'confirmed' },
  { time: '12:15', name: 'Kabir Rao', reason: 'Hypertension check', kind: 'Video', status: 'pending' },
  { time: '15:00', name: 'Ananya Iyer', reason: 'Yoga care plan', kind: 'In-person', status: 'confirmed' },
];

// ── most recent analyzed lab report ──
const REPORT = {
  patient: 'Aarav Sharma',
  panel: 'CBC · Lipid · LFT',
  elements: 76,
  primary: 'NAFLD (Liver)',
  band: 'med',
  score: 'NFS 0.42',
  citation: "Harrison's · Hepatology",
  organs: [
    { name: 'Liver', v: 64 }, { name: 'Kidney', v: 88 },
    { name: 'Heart', v: 79 }, { name: 'Thyroid', v: 92 },
  ],
};

// ── 10 organ systems ──
const ORGANS = [
  { name: 'Heart', v: 79, icon: 'heart' }, { name: 'Lungs', v: 85, icon: 'lung' },
  { name: 'Liver', v: 64, icon: 'organ' }, { name: 'Kidneys', v: 88, icon: 'organ' },
  { name: 'Brain', v: 91, icon: 'brain' }, { name: 'Pancreas', v: 73, icon: 'drop' },
  { name: 'Thyroid', v: 92, icon: 'gauge' }, { name: 'Blood', v: 80, icon: 'drop' },
  { name: 'Bones', v: 86, icon: 'organ' }, { name: 'Skin', v: 94, icon: 'leaf' },
];

// ── nature heals / yoga recommendation ──
const YOGA = {
  forDisease: 'Hypertension',
  practices: ['Shavasana', 'Anulom-Vilom', 'Bhramari'],
  duration: '15 min · morning',
  contra: 'Avoid Kapalbhati if BP > 160',
  source: 'Hatha Yoga Pradipika · Vedic corpus',
};

Object.assign(window, {
  THEMES, DOCTOR, NAV, STATS, DISEASES, CONSULTS, REPORT, ORGANS, YOGA,
});
