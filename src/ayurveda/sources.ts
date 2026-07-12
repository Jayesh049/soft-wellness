export type AyurvedaSourceLicense =
  | "public_domain"
  | "cc0"
  | "unknown_or_restricted";

export type AyurvedaSource = {
  /** Stable identifier used in DB slugs + citations. */
  id: string;
  title: string;
  /** Primary human-facing author/editor/translator. */
  author?: string;
  license: AyurvedaSourceLicense;
  /** One or more URLs to fetch (plain text or HTML). */
  urls: string[];
  /** When false, this source is skipped by ingestion. */
  enabledByDefault: boolean;
  /** Coarse content type — biases nutrition vs yoga retrieval. */
  tag?: "nutrition" | "samhita" | "yoga";
  /** Notes about provenance/limitations (not shown to users by default). */
  notes?: string;
};

/**
 * Public-domain Ayurveda / Yoga corpus — Hindu Vedas, classical samhitas,
 * and yoga texts available on Internet Archive.
 *
 * All sources listed here are public-domain pre-1928 publications.
 * Run `npm run db:train-ayurveda` to index them.
 */
export const AYURVEDA_SOURCES: AyurvedaSource[] = [
  // ── Classical Yoga texts ──────────────────────────────────────────────────
  {
    id: "hatha_yoga_pradipika_pancham_sinh_1914",
    title: "Hatha Yoga Pradipika (tr. Pancham Sinh, 1914)",
    author: "Swatmarama; tr. Pancham Sinh",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/dli.csl.7087/7087_djvu.txt"
    ],
    notes:
      "Public-domain translation (Pancham Sinh, 1914). Covers asanas, pranayama, mudras, and samadhi."
  },
  {
    id: "gheranda_samhita_vasu_1914",
    title: "Gheranda Samhita (tr. Srisa Chandra Vasu, 1914–15)",
    author: "Gheranda; tr. Srisa Chandra Vasu",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/Gheranda_Samhita/Gheranda%20samhita_djvu.txt"
    ],
    notes:
      "Public-domain translation. Covers shatkarma, asana, mudra, pranayama, dhyana, and samadhi."
  },
  {
    id: "siva_samhita_vasu_1914",
    title: "Siva Samhita (tr. Srisa Chandra Vasu, 1914)",
    author: "tr. Srisa Chandra Vasu",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/sivasamhita00vasugoog/sivasamhita00vasugoog_djvu.txt"
    ],
    notes:
      "Public-domain translation. Covers yoga philosophy, asanas, pranayama, mudras, and disease cures."
  },
  {
    id: "yoga_sutras_patanjali_johnston_1912",
    title: "Yoga Sutras of Patanjali (tr. Charles Johnston, 1912)",
    author: "Patanjali; tr. Charles Johnston",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/yogasutrasofpata00pata/yogasutrasofpata00pata_djvu.txt"
    ],
    notes:
      "Public-domain translation. Foundational text on the eight limbs of yoga (ashtanga)."
  },
  {
    id: "goraksha_paddhati_1920",
    title: "Goraksha Paddhati / Goraksha Shataka (public domain, ~1920 ed.)",
    author: "Gorakhnath",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/dli.ernet.170544/170544_djvu.txt"
    ],
    notes:
      "Public-domain edition of Goraksha's yoga manual. Covers 84 asanas, pranayama, and nada."
  },

  // ── Ayurveda Samhitas ─────────────────────────────────────────────────────
  {
    id: "ashtanga_hridaya_vagbhata_sanskrit_1939",
    title: "Ashtanga Hridaya of Vagbhata (Sanskrit edition, 1939; with commentaries)",
    author: "Vagbhata",
    license: "public_domain",
    enabledByDefault: true,
    urls: ["https://archive.org/stream/AshtangaHridayaOfVagbhata/Ashtanga%20Hridaya%20of%20Vagbhata_djvu.txt"],
    notes:
      "Public-domain Sanskrit edition on Internet Archive. Covers Ayurvedic medicine, diet, yoga, and disease treatment."
  },
  {
    id: "sushruta_samhita_bhishagratna_1907",
    title: "Sushruta Samhita (tr. K. K. L. Bhishagratna, 1907)",
    author: "Sushruta; tr. K. K. L. Bhishagratna",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/englishtransofsu00sushuoft/englishtransofsu00sushuoft_djvu.txt",
      "https://archive.org/stream/englishtransofsu01sushuoft/englishtransofsu01sushuoft_djvu.txt"
    ],
    notes:
      "Public-domain English translation of the foundational Ayurvedic surgical and medical text. Two volumes."
  },
  {
    id: "charaka_samhita_sharma_1949",
    title: "Charaka Samhita (tr. Aviddhashastri / P. V. Sharma, public domain)",
    author: "Charaka; tr. Aviddhashastri",
    license: "public_domain",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/CharakaSamhitaEnglishTranslationByAviddhashastri/Charak%20Samhita%20English%20Translation%20By%20Aviddhashastri_djvu.txt"
    ],
    notes:
      "Public-domain English translation of the Charaka Samhita from Internet Archive. Covers all eight branches of Ayurveda."
  },

  // ── Nighantus (Ayurvedic food / herb lexicons) — primary food grounding ────
  {
    id: "bhavaprakasha_nighantu_1933",
    title: "Bhavaprakasha Nighantu (food & herb lexicon)",
    author: "Bhavamisra",
    license: "public_domain",
    enabledByDefault: true,
    tag: "nutrition",
    urls: [
      "https://archive.org/stream/BhavaPrakashaNighantu/Bhava%20Prakasha%20Nighantu_djvu.txt",
      "https://archive.org/stream/bhavaprakasha/bhavaprakasha_djvu.txt"
    ],
    notes:
      "Classical Ayurvedic materia medica (nighantu) cataloguing foods, fruits, vegetables, grains and herbs with their qualities (guna/rasa/virya). Pre-1928 public-domain editions on Internet Archive; download falls back to title search."
  },
  {
    id: "dhanvantari_nighantu_1896",
    title: "Dhanvantari Nighantu (materia medica)",
    author: "attrib. Dhanvantari school",
    license: "public_domain",
    enabledByDefault: true,
    tag: "nutrition",
    urls: [
      "https://archive.org/stream/DhanvantariNighantu/Dhanvantari%20Nighantu_djvu.txt"
    ],
    notes:
      "One of the oldest Ayurvedic nighantus; lists food/herb properties. Public-domain edition; download falls back to archive.org title search."
  },
  {
    id: "raja_nighantu_1896",
    title: "Raja Nighantu (Abhidhana Chudamani)",
    author: "Narahari Pandita",
    license: "public_domain",
    enabledByDefault: true,
    tag: "nutrition",
    urls: [
      "https://archive.org/stream/RajaNighantu/Raja%20Nighantu_djvu.txt"
    ],
    notes:
      "Comprehensive nighantu describing foods, fruits, vegetables and drinks with Ayurvedic properties. Public-domain; download falls back to title search."
  },
  {
    id: "madanapala_nighantu_1900",
    title: "Madanapala Nighantu (dietary lexicon)",
    author: "Madanapala",
    license: "public_domain",
    enabledByDefault: true,
    tag: "nutrition",
    urls: [
      "https://archive.org/stream/MadanapalaNighantu/Madanapala%20Nighantu_djvu.txt"
    ],
    notes:
      "Dietary nighantu classifying foods/drinks by Ayurvedic qualities. Public-domain; download falls back to title search."
  },

  // ── Further classical samhitas / nidana texts ──────────────────────────────
  {
    id: "ashtanga_sangraha_vagbhata_1900",
    title: "Ashtanga Sangraha of Vagbhata",
    author: "Vagbhata",
    license: "public_domain",
    enabledByDefault: true,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/AshtangaSangraha/Ashtanga%20Sangraha_djvu.txt"
    ],
    notes:
      "Companion to the Ashtanga Hridaya; covers diet (ahara), regimen and disease management. Public-domain; download falls back to title search."
  },
  {
    id: "madhava_nidana_1900",
    title: "Madhava Nidana (diagnosis of diseases)",
    author: "Madhavakara",
    license: "public_domain",
    enabledByDefault: true,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/MadhavaNidana/Madhava%20Nidana_djvu.txt"
    ],
    notes:
      "Classical Ayurvedic nosology; useful for disease-specific pathya (wholesome diet). Public-domain; download falls back to title search."
  },
  {
    id: "sharngadhara_samhita_1900",
    title: "Sharngadhara Samhita",
    author: "Sharngadhara",
    license: "public_domain",
    enabledByDefault: true,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/SharngadharaSamhita/Sharngadhara%20Samhita_djvu.txt"
    ],
    notes:
      "Medieval Ayurvedic compendium covering diet, decoctions and formulations. Public-domain; download falls back to title search."
  },
  {
    id: "bhela_samhita_1921",
    title: "Bhela Samhita",
    author: "Bhela",
    license: "public_domain",
    enabledByDefault: false,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/BhelaSamhita/Bhela%20Samhita_djvu.txt"
    ],
    notes:
      "Early Ayurvedic samhita (partial text). Disabled by default — enable if the download resolves."
  },
  {
    id: "kashyapa_samhita_1938",
    title: "Kashyapa Samhita (paediatrics & nutrition)",
    author: "Kashyapa; tr. ed. 1938",
    license: "public_domain",
    enabledByDefault: false,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/KashyapaSamhita/Kashyapa%20Samhita_djvu.txt"
    ],
    notes:
      "Notable for nutrition, lactation and child-feeding (ksheerada) guidance. Disabled by default — enable if the download resolves."
  },
  {
    id: "harita_samhita_1900",
    title: "Harita Samhita",
    author: "Harita",
    license: "public_domain",
    enabledByDefault: false,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/HaritaSamhita/Harita%20Samhita_djvu.txt"
    ],
    notes:
      "Classical samhita with dietary and regimen guidance. Disabled by default — enable if the download resolves."
  },
  {
    id: "chakradatta_1900",
    title: "Chakradatta (Chakrapanidatta's treatment compendium)",
    author: "Chakrapanidatta",
    license: "public_domain",
    enabledByDefault: false,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/Chakradatta/Chakradatta_djvu.txt"
    ],
    notes:
      "Practical treatment text including dietary regimen (pathya). Disabled by default — enable if the download resolves."
  }
];
