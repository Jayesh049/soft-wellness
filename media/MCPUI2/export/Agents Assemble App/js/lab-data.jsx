// lab-data.jsx — Anatomy-Lab layer on top of bodymap-data (ORGANS, STATUS)
// Adds: body-image pin coordinates, organ-system groups, severity badges,
// report meta, and study score.

// Pin position (% over the portrait body stage) per organ id
const PINS = {
  brain:      { px: 50, py: 9 },
  thyroid:    { px: 50, py: 21 },
  lungs:      { px: 40, py: 33 },
  heart:      { px: 55, py: 35 },
  blood:      { px: 65, py: 41 },
  liver:      { px: 42, py: 47 },
  stomach:    { px: 57, py: 46 },
  pancreas:   { px: 49, py: 51 },
  kidneys:    { px: 39, py: 55 },
  intestines: { px: 52, py: 62 },
  bladder:    { px: 50, py: 70 },
  bones:      { px: 34, py: 66 },
};

// Severity badge styled like the reference's LOW / MEDIUM / HARD chips
const BADGE = {
  perfect: { label: 'GOOD',    tone: 'good' },
  high:    { label: 'HIGH',    tone: 'high' },
  low:     { label: 'LOW',     tone: 'low' },
  watch:   { label: 'WATCH',   tone: 'watch' },
  soon:    { label: 'SOON',    tone: 'soon' },
  nodata:  { label: 'NO DATA', tone: 'soon' },
};

// Organ-system groups (mirrors the reference's chapter list)
const SYSTEMS = [
  { id: 'cardio', name: 'Cardiovascular System', organs: ['heart', 'blood'], open: true },
  { id: 'resp',   name: 'Respiratory System',    organs: ['lungs'] },
  { id: 'digest', name: 'Digestive System',      organs: ['stomach', 'intestines', 'liver', 'pancreas'] },
  { id: 'renal',  name: 'Renal & Urinary',       organs: ['kidneys', 'bladder'] },
  { id: 'endo',   name: 'Endocrine System',      organs: ['thyroid'] },
  { id: 'neuro',  name: 'Nervous System',        organs: ['brain'] },
  { id: 'skel',   name: 'Skeletal System',       organs: ['bones'] },
];

// 4 thumbnail captions per organ (drop-slots in the right panel)
const THUMB_VIEWS = ['Anterior', 'Posterior', 'Isolated', 'Vasculature'];

const REPORT_META = {
  title: 'Body Health Map',
  by: 'Dr. Meera Nair',
  source: 'report.pdf',
  rows: [
    { k: 'Source', v: 'report.pdf' },
    { k: 'Elements parsed', v: '76' },
    { k: 'Organ panels', v: '10' },
    { k: 'AI Analysed', v: 'Yes' },
  ],
};

// Body-health score = share of analysed organs that are healthy
function computeScore(organs) {
  const analysed = organs.filter(o => !['soon', 'nodata'].includes(o.status));
  const good = analysed.filter(o => o.status === 'perfect').length;
  return { pct: Math.round((good / analysed.length) * 100), good, total: analysed.length };
}

Object.assign(window, { PINS, BADGE, SYSTEMS, THUMB_VIEWS, REPORT_META, computeScore });
