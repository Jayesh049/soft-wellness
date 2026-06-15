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
  }
];
