/**
 * Named practice registry — the schedulable layer on top of the book corpus.
 *
 * The organ-evidence packs (data/organ-evidence/*.json) hold *quoted passages*
 * from the classical texts. Passages cannot be scheduled: they don't say
 * "do this for 5 minutes on day 3". This registry holds the **named practices**
 * with concrete dosage so a 7/14/21-day protocol can be built.
 *
 * Provenance model (be honest about the two layers):
 *   - `sources`  — the classical text(s) the practice itself is described in.
 *   - `dosage`   — duration/rounds/frequency. Reused verbatim from the existing
 *                  DISEASE_YOGA_MAP (src/ayurveda/diseaseYogaKnowledge.ts) where
 *                  the practice appears there; otherwise standard teaching
 *                  practice. This is NOT quoted from the shastra and the UI
 *                  labels it as such.
 *   - `organs`   — which organ panel (src/report/organPanels.ts) the practice is
 *                  indicated for, so a flagged marker maps to real practices.
 */

export type PracticeKind = "asana" | "pranayama" | "exercise";
export type PracticeLevel = "beginner" | "intermediate";

/** Breath ratio for the animated pacer (seconds). 0 = skip that phase. */
export type BreathPattern = {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
  /** Rounds in one set — drives the pacer's round counter. */
  rounds: number;
  /** Rapid-fire practices (kapalabhati/bhastrika) animate as strokes, not a ring. */
  style?: "ring" | "strokes";
};

export type Practice = {
  id: string;
  /** Sanskrit / traditional name. */
  name: string;
  /** Plain-English name, e.g. "Cobra Pose". */
  english: string;
  kind: PracticeKind;
  /** Organ slugs from ORGAN_PANELS this practice is indicated for. */
  organs: string[];
  purpose: string;
  howTo: string;
  /** Human dosage text, e.g. "30–60 seconds". */
  durationText: string;
  /** Scheduling weight — approximate minutes for ONE session. */
  minutes: number;
  frequency: string;
  level: PracticeLevel;
  cautions: string[];
  /** Classical text(s) where the practice is described. */
  sources: string[];
  breath?: BreathPattern;
  /** Wikimedia Commons search term used by scripts/download-yoga-images.ts. */
  commonsQuery: string;
  /** Search phrase for the "watch a demo ↗" link. */
  videoQuery: string;
};

const HATHA = "Hatha Yoga Pradipika";
const GHERANDA = "Gheranda Samhita";
const AH = "Ashtanga Hridaya (Vagbhata)";
const SIVA = "Siva Samhita";
const PATANJALI = "Yoga Sutras of Patanjali";
const CHARAKA = "Charaka Samhita";
const SUSHRUTA = "Sushruta Samhita";

export const PRACTICES: Practice[] = [
  /* ── Asana ──────────────────────────────────────────────────────────── */
  {
    id: "tadasana",
    name: "Tadasana",
    english: "Mountain Pose",
    kind: "asana",
    organs: ["bone", "heart", "blood", "lungs"],
    purpose: "Restores upright posture, opens the chest, and improves venous return from the legs.",
    howTo:
      "Stand with feet hip-width apart, weight even. Inhale and raise the arms overhead, interlock fingers, palms up. Lift the heels if balance allows. Hold and breathe normally, then lower on the exhale.",
    durationText: "1–2 minutes",
    minutes: 2,
    frequency: "Multiple times daily",
    level: "beginner",
    cautions: ["Keep heels down if you feel dizzy or unsteady", "Avoid the heel-lift with ankle injury"],
    sources: [GHERANDA, HATHA],
    commonsQuery: "Tadasana yoga",
    videoQuery: "Tadasana Mountain Pose how to"
  },
  {
    id: "bhujangasana",
    name: "Bhujangasana",
    english: "Cobra Pose",
    kind: "asana",
    organs: ["liver", "kidney", "lungs", "immune", "reproductive"],
    purpose:
      "Opens the chest and lung fields, stretches the abdomen, and gently compresses the kidney and adrenal region.",
    howTo:
      "Lie face down, palms under the shoulders, elbows close in. Inhale and lift the head and chest, keeping the navel down and shoulders away from the ears. Hold, then lower on the exhale.",
    durationText: "30 seconds × 3 sets",
    minutes: 3,
    frequency: "3 sets daily",
    level: "beginner",
    cautions: ["Avoid in pregnancy", "Avoid with acute low-back pain or recent abdominal surgery"],
    sources: [GHERANDA, HATHA],
    commonsQuery: "Bhujangasana yoga",
    videoQuery: "Bhujangasana Cobra Pose how to"
  },
  {
    id: "paschimottanasana",
    name: "Paschimottanasana",
    english: "Seated Forward Bend",
    kind: "asana",
    organs: ["pancreas", "liver", "kidney", "reproductive"],
    purpose: "Lengthens the whole back line and massages the abdominal organs including the pancreas.",
    howTo:
      "Sit with legs extended. Inhale, lift the arms; exhale and fold from the hips towards the feet. Keep the spine long rather than rounding hard. Hold with normal breathing.",
    durationText: "60 seconds",
    minutes: 2,
    frequency: "Once daily, morning",
    level: "beginner",
    cautions: ["Bend the knees if hamstrings are tight", "Avoid with disc injury or in late pregnancy"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Paschimottanasana yoga",
    videoQuery: "Paschimottanasana Seated Forward Bend how to"
  },
  {
    id: "ardha-matsyendrasana",
    name: "Ardha Matsyendrasana",
    english: "Half Spinal Twist",
    kind: "asana",
    organs: ["liver", "pancreas", "kidney"],
    purpose: "Wrings out the liver, pancreas and kidneys; supports digestion and bile flow.",
    howTo:
      "Sit with the right foot outside the left knee. Inhale to lengthen, exhale and twist right, left elbow pressing the right knee. Hold, breathe, then repeat on the other side.",
    durationText: "30–60 seconds each side",
    minutes: 3,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Twist from the mid-back, not the neck", "Avoid deep twisting in pregnancy"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Ardha Matsyendrasana yoga",
    videoQuery: "Ardha Matsyendrasana Half Spinal Twist how to"
  },
  {
    id: "mandukasana",
    name: "Mandukasana",
    english: "Frog Pose",
    kind: "asana",
    organs: ["pancreas", "liver"],
    purpose: "Direct pressure over the pancreatic region; traditionally used for madhumeha (diabetes).",
    howTo:
      "Sit in Vajrasana. Make fists and press the knuckles into the navel area. Exhale and fold forward, keeping the pressure. Hold, then release on the inhale.",
    durationText: "30–60 seconds × 3 sets",
    minutes: 3,
    frequency: "3 sets daily",
    level: "beginner",
    cautions: ["Empty stomach only", "Avoid with peptic ulcer, hernia or in pregnancy"],
    sources: [GHERANDA, AH],
    commonsQuery: "Mandukasana yoga",
    videoQuery: "Mandukasana Frog Pose how to"
  },
  {
    id: "dhanurasana",
    name: "Dhanurasana",
    english: "Bow Pose",
    kind: "asana",
    organs: ["pancreas", "liver", "reproductive"],
    purpose: "Strong abdominal massage — stimulates the pancreas, liver and pelvic circulation.",
    howTo:
      "Lie face down. Bend the knees and hold the ankles. Inhale and lift the chest and thighs, balancing on the abdomen. Hold, then release slowly.",
    durationText: "20–30 seconds × 2–3 sets",
    minutes: 3,
    frequency: "2–3 sets daily",
    level: "intermediate",
    cautions: ["Avoid with hypertension, hernia, ulcer, or in pregnancy", "Skip if the low back pinches"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Dhanurasana yoga",
    videoQuery: "Dhanurasana Bow Pose how to"
  },
  {
    id: "setu-bandhasana",
    name: "Setu Bandhasana",
    english: "Bridge Pose",
    kind: "asana",
    organs: ["heart", "thyroid", "kidney", "reproductive"],
    purpose: "Opens the chest and throat, mildly stimulates the thyroid, and strengthens the pelvic floor.",
    howTo:
      "Lie on the back, knees bent, feet hip-width near the hips. Inhale and lift the hips, rolling the shoulders under. Hold, then lower vertebra by vertebra on the exhale.",
    durationText: "30 seconds × 3 rounds",
    minutes: 3,
    frequency: "3 times daily",
    level: "beginner",
    cautions: ["Do not turn the head while the neck is loaded", "Avoid with neck injury"],
    sources: [GHERANDA, HATHA],
    commonsQuery: "Setu Bandhasana yoga",
    videoQuery: "Setu Bandhasana Bridge Pose how to"
  },
  {
    id: "sarvangasana",
    name: "Sarvangasana",
    english: "Shoulder Stand",
    kind: "asana",
    organs: ["thyroid", "brain", "blood", "reproductive"],
    purpose: "Classic thyroid practice — chin-lock pressure on the throat plus strong venous return.",
    howTo:
      "Lie on the back, lift the legs and hips, supporting the back with the hands. Bring the chin towards the chest. Come down slowly, one vertebra at a time. Use a folded blanket under the shoulders.",
    durationText: "2–5 minutes",
    minutes: 4,
    frequency: "Daily",
    level: "intermediate",
    cautions: [
      "Avoid with high blood pressure, glaucoma, neck injury, or during menstruation",
      "Learn from a qualified teacher before practising alone"
    ],
    sources: [HATHA, GHERANDA, SIVA],
    commonsQuery: "Sarvangasana yoga",
    videoQuery: "Sarvangasana Shoulder Stand how to safely"
  },
  {
    id: "matsyasana",
    name: "Matsyasana",
    english: "Fish Pose",
    kind: "asana",
    organs: ["thyroid", "lungs", "heart"],
    purpose: "Counter-pose to Sarvangasana — opens the throat and the upper lung fields.",
    howTo:
      "Lie on the back, hands under the hips. Press the elbows down, lift the chest and let the crown of the head rest lightly on the floor. Breathe into the upper chest.",
    durationText: "30–60 seconds",
    minutes: 2,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Keep weight in the elbows, not the neck", "Avoid with neck or low-back injury"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Matsyasana yoga",
    videoQuery: "Matsyasana Fish Pose how to"
  },
  {
    id: "viparita-karani",
    name: "Viparita Karani",
    english: "Legs-Up-the-Wall",
    kind: "asana",
    organs: ["heart", "brain", "blood", "immune"],
    purpose: "Restorative inversion — drains the legs, slows the pulse, quietens the nervous system.",
    howTo:
      "Sit sideways next to a wall, swing the legs up and lie back. Rest the arms out to the sides. Let the breath settle and simply stay.",
    durationText: "5–10 minutes",
    minutes: 8,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Come out slowly", "Avoid with glaucoma or uncontrolled high blood pressure"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Viparita Karani yoga",
    videoQuery: "Viparita Karani Legs Up The Wall how to"
  },
  {
    id: "vrikshasana",
    name: "Vrikshasana",
    english: "Tree Pose",
    kind: "asana",
    organs: ["bone", "brain"],
    purpose: "Loads the standing leg (bone density) and trains balance and focused attention.",
    howTo:
      "Stand tall, place the sole of one foot on the opposite inner calf or thigh — never the knee. Palms together at the chest. Fix the gaze on one point. Repeat both sides.",
    durationText: "30 seconds each side",
    minutes: 2,
    frequency: "Daily (near a wall for safety)",
    level: "beginner",
    cautions: ["Practise near a wall if balance is uncertain", "Never place the foot against the knee joint"],
    sources: [GHERANDA],
    commonsQuery: "Vrikshasana yoga",
    videoQuery: "Vrikshasana Tree Pose how to"
  },
  {
    id: "virabhadrasana",
    name: "Virabhadrasana I",
    english: "Warrior I",
    kind: "asana",
    organs: ["bone", "lungs", "heart"],
    purpose: "Weight-bearing strength for hips, legs and spine; expands the chest.",
    howTo:
      "Step one foot back, turn it out slightly. Bend the front knee over the ankle. Square the hips forward and lift the arms overhead. Hold, then change sides.",
    durationText: "30 seconds each side",
    minutes: 2,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Keep the front knee tracking over the ankle", "Shorten the stance with knee pain"],
    sources: [GHERANDA],
    commonsQuery: "Virabhadrasana yoga",
    videoQuery: "Virabhadrasana I Warrior One how to"
  },
  {
    id: "anjaneyasana",
    name: "Anjaneyasana",
    english: "Low Lunge / Crescent Moon",
    kind: "asana",
    organs: ["bone", "reproductive"],
    purpose: "Opens the hip flexors and psoas; improves pelvic circulation and lumbar mobility.",
    howTo:
      "From kneeling, step one foot forward into a lunge, back knee down. Sink the hips forward and lift the arms. Hold, then change sides.",
    durationText: "30 seconds each side",
    minutes: 2,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Pad the back knee", "Ease off if the low back compresses"],
    sources: [GHERANDA],
    commonsQuery: "Anjaneyasana yoga",
    videoQuery: "Anjaneyasana Low Lunge how to"
  },
  {
    id: "gomukhasana",
    name: "Gomukhasana",
    english: "Cow Face Pose",
    kind: "asana",
    organs: ["bone", "lungs"],
    purpose: "Opens the shoulders and rib cage; restores rotation lost to desk posture.",
    howTo:
      "Sit with knees stacked if possible. Take one arm overhead and the other behind the back, clasping hands or a strap. Lift the chest. Change sides.",
    durationText: "60 seconds each side",
    minutes: 3,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Use a strap rather than forcing the clasp", "Avoid with shoulder impingement"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Gomukhasana yoga",
    videoQuery: "Gomukhasana Cow Face Pose how to"
  },
  {
    id: "supta-baddha-konasana",
    name: "Supta Baddha Konasana",
    english: "Reclined Bound Angle",
    kind: "asana",
    organs: ["reproductive", "brain", "heart"],
    purpose: "Restorative pelvic opening; calms the nervous system before sleep.",
    howTo:
      "Lie on the back, soles of the feet together, knees falling out. Support each knee on a cushion. Rest the hands on the belly and breathe slowly.",
    durationText: "5 minutes",
    minutes: 5,
    frequency: "Before sleep daily",
    level: "beginner",
    cautions: ["Always support the knees — never force them down"],
    sources: [GHERANDA],
    commonsQuery: "Supta Baddha Konasana yoga",
    videoQuery: "Supta Baddha Konasana how to"
  },
  {
    id: "pawanmuktasana",
    name: "Pawanmuktasana",
    english: "Wind-Relieving Pose",
    kind: "asana",
    organs: ["liver", "pancreas"],
    purpose: "Compresses the ascending and descending colon; relieves gas and supports digestion.",
    howTo:
      "Lie on the back. Hug one knee into the chest, exhaling. Hold, release, change sides, then both knees together.",
    durationText: "1–2 minutes",
    minutes: 2,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Keep the head down if the neck strains", "Gentle in pregnancy or after abdominal surgery"],
    sources: [GHERANDA],
    commonsQuery: "Pawanmuktasana yoga",
    videoQuery: "Pawanmuktasana Wind Relieving Pose how to"
  },
  {
    id: "makarasana",
    name: "Makarasana",
    english: "Crocodile Pose",
    kind: "asana",
    organs: ["lungs", "brain"],
    purpose: "Teaches diaphragmatic breathing — the belly presses the floor with each inhale.",
    howTo:
      "Lie face down, forehead on stacked hands, feet apart and turned out. Feel the abdomen press the floor on each inhale and release on each exhale.",
    durationText: "10 minutes",
    minutes: 10,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Turn the head to one side if lying flat is uncomfortable"],
    sources: [GHERANDA],
    commonsQuery: "Makarasana yoga",
    videoQuery: "Makarasana Crocodile Pose how to"
  },
  {
    id: "balasana",
    name: "Balasana",
    english: "Child's Pose",
    kind: "asana",
    organs: ["brain", "heart"],
    purpose: "Down-regulates the stress response; a safe resting pose between stronger practices.",
    howTo:
      "Kneel, big toes together, knees apart. Fold forward and rest the forehead down, arms forward or alongside. Breathe into the back ribs.",
    durationText: "2–5 minutes",
    minutes: 3,
    frequency: "Daily, or whenever stressed",
    level: "beginner",
    cautions: ["Place a cushion between calves and thighs with knee pain", "Widen the knees in pregnancy"],
    sources: [GHERANDA],
    commonsQuery: "Balasana yoga",
    videoQuery: "Balasana Child's Pose how to"
  },
  {
    id: "shavasana",
    name: "Shavasana",
    english: "Corpse Pose",
    kind: "asana",
    organs: ["heart", "brain", "immune", "blood", "liver", "kidney", "lungs", "thyroid", "pancreas", "bone", "reproductive"],
    purpose: "Consolidation — lets the nervous system absorb the session. Closes every practice.",
    howTo:
      "Lie on the back, legs apart, palms up. Let the body be completely passive. Follow the natural breath without changing it.",
    durationText: "10 minutes",
    minutes: 10,
    frequency: "Daily, at the end of every session",
    level: "beginner",
    cautions: ["Bend the knees or use a bolster with low-back pain"],
    sources: [HATHA, GHERANDA, PATANJALI],
    commonsQuery: "Shavasana yoga",
    videoQuery: "Shavasana Corpse Pose how to"
  },
  {
    id: "yoga-nidra",
    name: "Yoga Nidra",
    english: "Yogic Sleep",
    kind: "asana",
    organs: ["brain", "immune", "heart"],
    purpose: "Guided body-scan rest — deep parasympathetic recovery without sleeping.",
    howTo:
      "Lie in Shavasana. Move attention systematically through each body part, then follow the breath count backwards. Stay awake but completely still.",
    durationText: "20–40 minutes",
    minutes: 25,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Keep warm — body temperature drops", "Not a substitute for night sleep"],
    sources: [PATANJALI, SIVA],
    commonsQuery: "Yoga Nidra",
    videoQuery: "Yoga Nidra guided practice"
  },
  {
    id: "tratak",
    name: "Tratak",
    english: "Steady Gazing",
    kind: "asana",
    organs: ["brain"],
    purpose: "Shatkarma for concentration — trains sustained attention and steadies the mind.",
    howTo:
      "Place a candle or a dot at eye level, an arm's length away. Gaze without blinking as long as comfortable, then close the eyes and hold the after-image.",
    durationText: "2–5 minutes",
    minutes: 4,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Stop if the eyes hurt", "Avoid with glaucoma, epilepsy or after recent eye surgery"],
    sources: [HATHA, GHERANDA],
    commonsQuery: "Trataka yoga",
    videoQuery: "Trataka candle gazing how to"
  },

  /* ── Pranayama ──────────────────────────────────────────────────────── */
  {
    id: "nadi-shodhana",
    name: "Nadi Shodhana",
    english: "Alternate Nostril Breathing",
    kind: "pranayama",
    // Listed for every organ panel: it is the one practice with no
    // contraindication and a benefit that is not organ-specific, so no plan
    // should ever be built without a breath practice available.
    organs: ["heart", "brain", "immune", "liver", "kidney", "lungs", "blood", "pancreas", "reproductive", "thyroid", "bone"],
    purpose: "Balances the autonomic nervous system and lowers the stress hormones that drive most markers.",
    howTo:
      "Close the right nostril with the thumb, inhale left for 4. Close both and hold for 4. Release the right and exhale for 4. Inhale right, hold, exhale left — that is one round.",
    durationText: "10–15 minutes",
    minutes: 12,
    frequency: "Twice daily",
    level: "beginner",
    cautions: ["Drop the retention if you feel breathless", "Never strain the breath"],
    sources: [HATHA, GHERANDA, SIVA],
    breath: { inhale: 4, holdIn: 4, exhale: 4, holdOut: 0, rounds: 12, style: "ring" },
    commonsQuery: "Nadi Shodhana pranayama",
    videoQuery: "Nadi Shodhana Alternate Nostril Breathing how to"
  },
  {
    id: "kapalabhati",
    name: "Kapalabhati",
    english: "Skull-Shining Breath",
    kind: "pranayama",
    organs: ["pancreas", "liver", "blood", "lungs"],
    purpose: "Rapid abdominal pumping — stimulates the digestive organs and clears the lungs.",
    howTo:
      "Sit tall. Sharp, forceful exhales through the nose with a passive inhale, driven by the abdomen. About 60 strokes a minute. Rest between rounds.",
    durationText: "5 minutes",
    minutes: 5,
    frequency: "Morning, empty stomach",
    level: "intermediate",
    cautions: [
      "Avoid with high blood pressure, heart disease, hernia, ulcer, epilepsy, or in pregnancy",
      "Empty stomach only — stop if you feel dizzy"
    ],
    sources: [HATHA, GHERANDA],
    breath: { inhale: 0, holdIn: 0, exhale: 1, holdOut: 0, rounds: 30, style: "strokes" },
    commonsQuery: "Kapalabhati pranayama",
    videoQuery: "Kapalabhati how to safely"
  },
  {
    id: "bhastrika",
    name: "Bhastrika",
    english: "Bellows Breath",
    kind: "pranayama",
    organs: ["lungs", "blood"],
    purpose: "Forceful in-and-out breathing that expands lung capacity and oxygenates the blood.",
    howTo:
      "Sit tall. Inhale and exhale forcefully and equally through the nose, about one cycle per second, for 10–15 breaths. Then breathe normally before the next round.",
    durationText: "3–5 minutes",
    minutes: 4,
    frequency: "Morning (recovery phase only, never in an acute flare)",
    level: "intermediate",
    cautions: [
      "Avoid with high blood pressure, heart disease, hernia, or in pregnancy",
      "Never during an acute respiratory infection or asthma attack"
    ],
    sources: [HATHA, GHERANDA],
    breath: { inhale: 1, holdIn: 0, exhale: 1, holdOut: 0, rounds: 15, style: "strokes" },
    commonsQuery: "Bhastrika pranayama",
    videoQuery: "Bhastrika Bellows Breath how to safely"
  },
  {
    id: "anulom-vilom",
    name: "Anulom Vilom",
    english: "Alternate Nostril (without retention)",
    kind: "pranayama",
    organs: ["pancreas", "heart", "blood", "lungs", "brain"],
    purpose: "The gentler alternate-nostril form — no breath retention, safe for most people.",
    howTo:
      "Inhale through the left nostril for 4, exhale through the right for 6. Then inhale right for 4 and exhale left for 6. No holding at any point.",
    durationText: "10 minutes",
    minutes: 10,
    frequency: "Twice daily",
    level: "beginner",
    cautions: ["Keep it effortless — no forcing"],
    sources: [HATHA, AH],
    breath: { inhale: 4, holdIn: 0, exhale: 6, holdOut: 0, rounds: 12, style: "ring" },
    commonsQuery: "Anulom Vilom pranayama",
    videoQuery: "Anulom Vilom how to"
  },
  {
    id: "bhramari",
    name: "Bhramari",
    english: "Humming Bee Breath",
    kind: "pranayama",
    organs: ["brain", "heart", "thyroid", "immune", "lungs", "reproductive", "bone", "kidney"],
    purpose: "The humming vibration slows the heart rate and settles an agitated mind quickly.",
    howTo:
      "Close the ears with the thumbs, fingers resting lightly over the eyes. Inhale through the nose, then hum steadily on the whole exhale. 10–15 rounds.",
    durationText: "5–10 minutes",
    minutes: 7,
    frequency: "Twice daily",
    level: "beginner",
    cautions: ["Do not press hard on the eyes", "Skip with an active ear infection"],
    sources: [HATHA, GHERANDA],
    breath: { inhale: 4, holdIn: 0, exhale: 8, holdOut: 0, rounds: 12, style: "ring" },
    commonsQuery: "Bhramari pranayama",
    videoQuery: "Bhramari Humming Bee Breath how to"
  },
  {
    id: "ujjayi",
    name: "Ujjayi",
    english: "Ocean / Victorious Breath",
    kind: "pranayama",
    organs: ["thyroid", "lungs", "heart"],
    purpose: "The gentle throat constriction works the vocal-cord and thyroid region and lengthens the breath.",
    howTo:
      "Slightly narrow the back of the throat so the breath makes a soft ocean sound. Inhale and exhale through the nose only, keeping the sound even.",
    durationText: "10 minutes",
    minutes: 10,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Keep the sound soft — no rasping", "Stop if the throat feels sore"],
    sources: [HATHA, GHERANDA],
    breath: { inhale: 5, holdIn: 0, exhale: 5, holdOut: 0, rounds: 15, style: "ring" },
    commonsQuery: "Ujjayi pranayama",
    videoQuery: "Ujjayi breath how to"
  },
  {
    id: "sitali",
    name: "Sitali / Sitkari",
    english: "Cooling Breath",
    kind: "pranayama",
    organs: ["heart", "liver", "kidney", "blood"],
    purpose: "Cooling pranayama — traditionally used for pitta conditions, heat and raised blood pressure.",
    howTo:
      "Roll the tongue into a tube (Sitali) or draw air through clenched teeth (Sitkari). Inhale through the mouth, close it, and exhale slowly through the nose.",
    durationText: "5–10 minutes",
    minutes: 7,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Avoid in cold weather, with a cough, cold, or asthma"],
    sources: [HATHA, GHERANDA, AH],
    breath: { inhale: 4, holdIn: 2, exhale: 6, holdOut: 0, rounds: 12, style: "ring" },
    commonsQuery: "Sitali pranayama",
    videoQuery: "Sitali Sitkari cooling breath how to"
  },
  {
    id: "brahma-mudra",
    name: "Brahma Mudra",
    english: "Four-Direction Neck Movement with Breath",
    kind: "pranayama",
    organs: ["thyroid", "brain"],
    purpose: "Slow neck movement synchronised with sound — mobilises the throat and thyroid region.",
    howTo:
      "Sit tall. Exhale turning the head right with a soft sound, inhale back to centre. Repeat left, then down, then up. Move slowly with the breath.",
    durationText: "5 minutes",
    minutes: 5,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Small range of motion only", "Avoid with cervical spondylosis or vertigo"],
    sources: [GHERANDA],
    breath: { inhale: 4, holdIn: 0, exhale: 4, holdOut: 0, rounds: 8, style: "ring" },
    commonsQuery: "Brahma Mudra yoga",
    videoQuery: "Brahma Mudra neck exercise how to"
  },

  /* ── Exercise / daily regimen (vyayama · dinacharya) ─────────────────── */
  {
    id: "surya-namaskar",
    name: "Surya Namaskar",
    english: "Sun Salutation",
    kind: "exercise",
    organs: ["bone", "immune", "heart", "blood", "pancreas", "lungs"],
    purpose:
      "A complete moving sequence — weight-bearing for bone, aerobic for the heart, and it warms the whole system.",
    howTo:
      "Twelve linked postures moving with the breath, starting and ending in prayer position. Begin with 4 slow rounds and build up gradually.",
    durationText: "5–10 minutes (4–12 rounds)",
    minutes: 8,
    frequency: "Daily, morning",
    level: "beginner",
    cautions: [
      "Build up slowly — start with 4 rounds",
      "Avoid with uncontrolled hypertension, hernia, or in late pregnancy"
    ],
    sources: [AH, GHERANDA],
    commonsQuery: "Surya Namaskar",
    videoQuery: "Surya Namaskar 12 steps how to"
  },
  {
    id: "brisk-walk",
    name: "Padachara (brisk walking)",
    english: "Brisk Walk",
    kind: "exercise",
    organs: ["heart", "pancreas", "liver", "bone", "blood", "brain", "immune", "kidney", "reproductive", "lungs"],
    purpose:
      "The most evidence-backed single practice — improves insulin sensitivity, lipids, bone loading and mood.",
    howTo:
      "Walk at a pace where you can talk but not sing. Keep the spine tall and swing the arms. A post-meal walk is especially useful for blood sugar.",
    durationText: "30 minutes",
    minutes: 30,
    frequency: "Daily, ideally after a meal",
    level: "beginner",
    cautions: ["Build up gradually if currently sedentary", "Stop with chest pain or unusual breathlessness"],
    sources: [CHARAKA, AH],
    commonsQuery: "brisk walking exercise",
    videoQuery: "brisk walking form technique"
  },
  {
    id: "vyayama-strength",
    name: "Vyayama (half-strength exertion)",
    english: "Moderate Strength Work",
    kind: "exercise",
    organs: ["bone", "pancreas", "heart", "blood"],
    purpose:
      "Vagbhata's rule: exercise only to half of one's capacity — enough load for muscle and bone, without depleting ojas.",
    howTo:
      "Bodyweight squats, wall push-ups and a carry. Work until the breath deepens and sweat appears on the forehead — then stop. That is the classical 'half strength' marker.",
    durationText: "15 minutes",
    minutes: 15,
    frequency: "Alternate days",
    level: "beginner",
    cautions: [
      "Never exercise to exhaustion (Ashtanga Hridaya: half of one's strength)",
      "Avoid the day after illness, or when fasting"
    ],
    sources: [AH, CHARAKA, SUSHRUTA],
    commonsQuery: "bodyweight squat exercise",
    videoQuery: "bodyweight squat wall pushup form"
  },
  {
    id: "abhyanga",
    name: "Abhyanga",
    english: "Self Oil-Massage",
    kind: "exercise",
    organs: ["immune", "brain", "bone", "reproductive", "heart"],
    purpose: "Daily oleation from dinacharya — calms vata, supports sleep, joints and skin.",
    howTo:
      "Warm sesame or coconut oil. Massage from the scalp down, long strokes on the limbs and circles on the joints and abdomen. Leave 15 minutes, then bathe warm.",
    durationText: "10–15 minutes",
    minutes: 12,
    frequency: "Daily or at least 3× a week, before the bath",
    level: "beginner",
    cautions: [
      "Skip during fever, acute indigestion, or immediately after meals",
      "Use lighter oil in kapha conditions"
    ],
    sources: [AH, CHARAKA, SUSHRUTA],
    commonsQuery: "Abhyanga massage ayurveda",
    videoQuery: "Abhyanga self oil massage how to"
  },
  {
    id: "dinacharya",
    name: "Dinacharya",
    english: "Daily Routine Anchor",
    kind: "exercise",
    organs: ["liver", "brain", "immune", "pancreas", "heart", "thyroid", "kidney", "blood", "lungs", "bone", "reproductive"],
    purpose:
      "Fixed wake, meal and sleep times. Vagbhata puts routine before medicine — it is what makes every other practice work.",
    howTo:
      "Wake before sunrise, drink warm water, clear the bowels, then practise. Largest meal at midday. Light dinner before sunset. Lights out by 10 pm.",
    durationText: "All day (anchor points)",
    minutes: 5,
    frequency: "Daily",
    level: "beginner",
    cautions: ["Change one anchor at a time — not all at once"],
    sources: [AH, CHARAKA],
    commonsQuery: "sunrise morning routine",
    videoQuery: "Dinacharya ayurvedic daily routine"
  }
];

const BY_ID = new Map(PRACTICES.map((p) => [p.id, p]));

export function getPractice(id: string): Practice | undefined {
  return BY_ID.get(id);
}

/** All practices indicated for an organ, strongest-fit (fewest organs) first. */
export function practicesForOrgan(organ: string, kind?: PracticeKind): Practice[] {
  return PRACTICES.filter((p) => p.organs.includes(organ) && (!kind || p.kind === kind)).sort(
    (a, b) => a.organs.length - b.organs.length
  );
}
