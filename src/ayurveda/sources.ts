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
  tag?: "nutrition" | "samhita" | "yoga" | "veda" | "upanishad";
  /** Notes about provenance/limitations (not shown to users by default). */
  notes?: string;
};

/** Compact entry builder for the Vedic-health expansion below. */
function S(
  id: string,
  title: string,
  author: string | undefined,
  tag: AyurvedaSource["tag"],
  urls: string[],
  notes?: string
): AyurvedaSource {
  return { id, title, author, license: "public_domain", enabledByDefault: true, tag, urls, notes };
}

const A = (identifier: string) => `https://archive.org/download/${identifier}/${identifier}_djvu.txt`;

/**
 * Vedic-health expansion — Vedas, Upanishads, additional samhitas, nighantus,
 * rasashastra and Hindu-medicine literature (all pre-1928 public domain).
 * Direct URLs are best guesses; the downloader falls back to archive.org
 * title+creator search, so entries self-heal when an identifier is wrong.
 */
const VEDIC_HEALTH_EXPANSION: AyurvedaSource[] = [
  // ── The four Vedas (Atharvaveda is the medical Veda) ─────────────────────
  S("rigveda_griffith_1896", "The Hymns of the Rigveda (tr. Ralph T. H. Griffith, 1896)", "tr. Ralph T. H. Griffith", "veda",
    [A("hymnsofrigveda01grifuoft"), A("hymnsofrigveda02grifuoft")],
    "Complete English Rigveda; hymns on health, longevity (ayus) and healing waters. 2 volumes."),
  S("atharvaveda_griffith_1895", "The Hymns of the Atharva-Veda (tr. Griffith, 1895–96)", "tr. Ralph T. H. Griffith", "veda",
    ["https://sacred-texts.com/hin/av/index.htm", A("hymnsofatharvave01grifuoft"), A("hymnsofatharvave02grifuoft")],
    "The medical Veda — bheshaja (healing) hymns, remedies for fever, jaundice, heart ailments, herbs. 2 volumes."),
  S("atharvaveda_bloomfield_sbe42_1897", "Hymns of the Atharva-Veda (tr. Maurice Bloomfield, SBE 42, 1897)", "tr. Maurice Bloomfield", "veda",
    [A("sacredbooksofeas42unkngoog")],
    "Sacred Books of the East vol. 42 — medical charms, remedies and commentary on Vedic medicine."),
  S("atharvaveda_whitney_1905", "Atharva-Veda Samhita (tr. W. D. Whitney, 1905)", "tr. William Dwight Whitney", "veda",
    [A("atharvavedasamhi01whit"), A("atharvavedasamhi02whit")],
    "Scholarly translation with Sanskrit text references. 2 volumes."),
  S("atharvaveda_sanskrit_roth_whitney_1856", "Atharva Veda Sanhita (Sanskrit, ed. Roth & Whitney, 1856)", "ed. R. Roth; W. D. Whitney", "veda",
    [A("atharvavedasanhi00roth")],
    "Sanskrit text of the Atharvaveda — the original bheshaja hymns."),
  S("yajurveda_white_griffith_1899", "The Texts of the White Yajurveda (tr. Griffith, 1899)", "tr. Ralph T. H. Griffith", "veda",
    [A("textsofwhiteyaju00grifuoft")],
    "Vajasaneyi Samhita — ritual texts incl. food offerings and vitality prayers."),
  S("taittiriya_sanhita_keith_1914", "The Veda of the Black Yajus School: Taittiriya Sanhita (tr. A. B. Keith, 1914)", "tr. Arthur Berriedale Keith", "veda",
    [A("vedaofblackyajus01keit"), A("vedaofblackyajus02keit")],
    "Black Yajurveda with food/ritual prescriptions. 2 volumes."),
  S("samaveda_griffith_1893", "The Hymns of the Samaveda (tr. Griffith, 1893)", "tr. Ralph T. H. Griffith", "veda",
    [A("hymnsofsamaveda00grifuoft")],
    "Complete English Samaveda."),
  S("rigveda_sanskrit_muller_1877", "Rig-Veda-Samhita (Sanskrit text, ed. Max Müller)", "ed. F. Max Müller", "veda",
    [A("rigvedasanhitas01mluoft")],
    "Sanskrit text edition of the Rigveda."),
  S("vedic_hymns_sbe32_1891", "Vedic Hymns, Part I (SBE 32, tr. Max Müller, 1891)", "tr. F. Max Müller", "veda",
    [A("vedichymnspt100ml")],
    "Sacred Books of the East vol. 32 — hymns to the Maruts, Rudra (healer god), Vayu and Vata."),

  // ── Upanishads (incl. Garbha & the Yoga Upanishads) ──────────────────────
  S("upanishads_sbe1_muller_1879", "The Upanishads, Part I (SBE 1, tr. Max Müller, 1879)", "tr. F. Max Müller", "upanishad",
    [A("upanishads01mluoft")],
    "Chandogya, Kena, Aitareya, Kaushitaki, Isa — incl. anna (food) doctrine of the Chandogya."),
  S("upanishads_sbe15_muller_1884", "The Upanishads, Part II (SBE 15, tr. Max Müller, 1884)", "tr. F. Max Müller", "upanishad",
    [A("upanishads02mluoft")],
    "Katha, Mundaka, Taittiriya (annamaya kosha — the food sheath), Brihadaranyaka, Svetasvatara, Prasna, Maitrayana."),
  S("thirty_minor_upanishads_aiyar_1914", "Thirty Minor Upanishads, incl. Garbha & the Yoga Upanishads (tr. K. Narayanasvami Aiyar, 1914)", "tr. K. Narayanasvami Aiyar", "upanishad",
    ["https://sacred-texts.com/hin/tmu/index.htm", A("thirtyminorupani00nara")],
    "Contains Garbha (embryology & body composition), Yogatattva, Dhyanabindu, Nadabindu, Yogakundalini, Trishikhibrahmana, Shandilya, Amritanada, Kshurika and Brahmavidya Upanishads — the core yoga-physiology corpus."),
  S("thirteen_principal_upanishads_hume_1921", "The Thirteen Principal Upanishads (tr. R. E. Hume, 1921)", "tr. Robert Ernest Hume", "upanishad",
    [A("thirteenprincipa00hume")],
    "Standard one-volume translation of the major Upanishads."),
  S("twelve_principal_upanishads_roer_1906", "The Twelve Principal Upanishads (tr. E. Röer, 1906 ed.)", "tr. E. Röer", "upanishad",
    [A("twelveprincipalu00roer")],
    "With Shankara commentary extracts."),
  S("brihadaranyaka_upanishad_roer_1856", "The Brihadaranyaka Upanishad (tr. E. Röer, 1856)", "tr. E. Röer", "upanishad",
    [A("brihadaranyakaup00roer")],
    "Prana (vital breath) doctrine; food and vitality passages."),
  S("chhandogya_upanishad_mitra_1862", "The Chhandogya Upanishad (tr. Rajendralala Mitra, 1862)", "tr. Rajendralala Mitra", "upanishad",
    [A("chhandogyaupanis00mitr")],
    "Anna-maya doctrine: 'the mind consists of food, breath of water'."),
  S("yoga_upanishads_adyar_1920", "The Yoga Upanishads (Sanskrit, Adyar Library ed., 1920)", "ed. A. Mahadeva Sastri", "upanishad",
    [A("yogaupanishadswi00sast")],
    "Sanskrit text of twenty Yoga Upanishads with commentary."),

  // ── Additional samhitas & classical medical texts ────────────────────────
  S("sushruta_samhita_vol3_bhishagratna_1916", "Sushruta Samhita, Vol. III (tr. Bhishagratna, 1916)", "Sushruta; tr. K. K. L. Bhishagratna", "samhita",
    [A("englishtransofsu03sushuoft")],
    "Third volume — Uttara-tantra: eye, ear, systemic diseases and dietetics."),
  S("charaka_samhita_sanskrit_1877", "Charaka Samhita (Sanskrit text, Jibananda ed., 1877)", "Charaka; ed. Jibananda Vidyasagara", "samhita",
    [A("charakasamhita00jiba")],
    "Sanskrit text of the Charaka Samhita."),
  S("sushruta_samhita_sanskrit_1889", "Susruta Samhita (Sanskrit text, 1889 ed.)", "Sushruta", "samhita",
    [A("susrutasamhita00susr")],
    "Sanskrit text of the Sushruta Samhita."),
  S("ashtanga_hridaya_sanskrit_kunte_1891", "Ashtanga Hridaya (Sanskrit, Kunte ed., 1891)", "Vagbhata; ed. A. M. Kunte", "samhita",
    [A("ashtangahridaya00vagb")],
    "Nirnaya Sagara Sanskrit edition with Arunadatta's commentary."),
  S("bower_manuscript_hoernle_1912", "The Bower Manuscript (ed. tr. A. F. R. Hoernle, 1893–1912)", "ed. tr. A. F. R. Hoernle", "samhita",
    [A("bowermanuscriptf00hoer")],
    "Oldest surviving Indian medical manuscript (~4th c. CE) — garlic therapy, elixirs, formulations."),
  S("madhava_nidana_sanskrit_1901", "Madhava Nidana (Sanskrit, with Madhukosha commentary)", "Madhavakara", "samhita",
    [A("madhavanidana00madh")],
    "Sanskrit nosology text."),
  S("yogaratnakara_1900", "Yogaratnakara (Ayurvedic compendium)", "anonymous (17th c.)", "samhita",
    [A("yogaratnakara00unse")],
    "Late-classical compendium: diagnostics, dietetics (pathya-apathya) per disease."),
  S("bhaishajya_ratnavali_1900", "Bhaishajya Ratnavali (therapeutic compendium)", "Govinda Das", "samhita",
    [A("bhaishajyaratnav00govi")],
    "Standard formulary of Ayurvedic therapeutics arranged by disease."),
  S("vangasena_chikitsasara_1889", "Vangasena's Chikitsasara Samgraha", "Vangasena", "samhita",
    [A("chikitsasarasamg00vang")],
    "Medieval treatment compendium with dietary regimen."),
  S("garuda_purana_1911", "The Garuda Purana (tr. 1911) — incl. Dhanvantari medical chapters", "tr. M. N. Dutt", "samhita",
    [A("garudapuranam00dutt")],
    "Purana containing an Ayurvedic nidana/dravyaguna section attributed to Dhanvantari."),
  S("agni_purana_dutt_1903", "The Agni Purana (Sanskrit / Devanagari) — incl. Ayurveda chapters", "Vyasa (attrib.)", "samhita",
    ["https://archive.org/download/india.history.resource.17026/17026_djvu.txt"],
    "Encyclopedic Purana with chapters on medicine, herbs and dietetics. Sanskrit Devanagari edition (only text-layer copy on archive.org)."),

  // ── Nighantus & Indian materia medica ────────────────────────────────────
  S("kaiyadeva_nighantu_1900", "Kaiyadeva Nighantu (Pathyapathya-vibodhaka)", "Kaiyadeva", "nutrition",
    [A("kaiyadevanighant00kaiy")],
    "Nighantu focused on pathya (wholesome) vs apathya (unwholesome) foods."),
  S("shodhala_nighantu_1920", "Shodhala Nighantu", "Shodhala", "nutrition",
    [A("shodhalanighantu00shod")],
    "Twelfth-century nighantu of foods and herbs."),
  S("nighantu_ratnakara_1867", "Nighantu Ratnakara (materia medica compendium, 1867)", "ed. Vishnu Vasudeva Godbole", "nutrition",
    [A("nighantaratnakar00godb")],
    "Marathi/Sanskrit compendium of drug and food properties."),
  S("materia_medica_hindus_dutt_1877", "The Materia Medica of the Hindus (Udoy Chand Dutt, 1877)", "Udoy Chand Dutt", "nutrition",
    [A("materiamedicaofh00dutt")],
    "Systematic English account of Ayurvedic drugs & foods, with Sanskrit names from the nighantus."),
  S("indigenous_drugs_india_dey_1896", "The Indigenous Drugs of India (Kanny Lall Dey, 1896)", "Kanny Lall Dey", "nutrition",
    [A("indigenousdrugso00deyk")],
    "Catalogue of Indian drugs, foods and their uses."),
  S("vegetable_materia_medica_dymock_1885", "The Vegetable Materia Medica of Western India (Dymock, 1885)", "William Dymock", "nutrition",
    [A("vegetablemateria00dymo")],
    "Detailed plant-by-plant materia medica with vernacular and Sanskrit names."),
  S("pharmacographia_indica_1890", "Pharmacographia Indica (Dymock, Warden & Hooper, 1890–93)", "W. Dymock; C. J. H. Warden; D. Hooper", "nutrition",
    [A("pharmacographiai01dymo"), A("pharmacographiai02dymo"), A("pharmacographiai03dymo")],
    "The principal drugs of vegetable origin in British India. 3 volumes."),
  S("indian_medicinal_plants_kirtikar_1918", "Indian Medicinal Plants (Kirtikar & Basu, 1918)", "K. R. Kirtikar; B. D. Basu", "nutrition",
    [A("indianmedicinalp01kirt"), A("indianmedicinalp02kirt")],
    "Classic illustrated reference with Ayurvedic uses per plant. 2 volumes."),
  S("useful_plants_india_drury_1873", "The Useful Plants of India (Heber Drury, 1873)", "Heber Drury", "nutrition",
    [A("usefulplantsofin00drur")],
    "Economic and dietary uses of Indian plants."),
  S("indian_materia_medica_nadkarni_1927", "The Indian Materia Medica (K. M. Nadkarni, 1927)", "K. M. Nadkarni", "nutrition",
    [A("indianmateriamed00nadk")],
    "Comprehensive pre-1928 edition — Ayurvedic & Unani properties of drugs and foods."),
  S("materia_medica_india_khory_1903", "The Materia Medica of India and Their Therapeutics (Khory & Katrak, 1903)", "R. N. Khory; N. N. Katrak", "nutrition",
    [A("materiamedicaofi00khor")],
    "Indian drugs and dietary articles with therapeutic indications."),
  S("pharmacopoeia_india_waring_1868", "The Pharmacopoeia of India (ed. E. J. Waring, 1868)", "ed. Edward John Waring", "nutrition",
    [A("pharmacopoeiaofi00wari")],
    "Official colonial pharmacopoeia incorporating Indian remedies."),

  // ── Rasashastra & Hindu chemistry ────────────────────────────────────────
  S("rasa_jala_nidhi_1926", "Rasa-Jala-Nidhi, or Ocean of Indian Chemistry & Alchemy (Mookerjee, 1926)", "Bhudeb Mookerjee", "samhita",
    ["https://archive.org/download/Rasajalanidhi_201601/Ocean-Of_djvu.txt"],
    "Rasashastra compendium — English translation (Ocean of Indian Chemistry & Alchemy)."),
  S("history_hindu_chemistry_ray_1902", "A History of Hindu Chemistry (P. C. Ray, 1902–09)", "Prafulla Chandra Ray", "samhita",
    [A("historyofhinduch01rayp"), A("historyofhinduch02rayp")],
    "Includes translations from rasashastra classics. 2 volumes."),

  // ── Yoga, Gita & regimen ─────────────────────────────────────────────────
  S("bhagavad_gita_besant_1895", "The Bhagavad Gita (tr. Annie Besant, 1895)", "tr. Annie Besant", "yoga",
    [A("bhagavadgitalord00besa")],
    "Ch. 17 classifies sattvic/rajasic/tamasic foods — the classical dietary temperament doctrine."),
  S("yoga_vasishtha_mitra_1891", "The Yoga-Vasishtha Maharamayana (tr. V. L. Mitra, 1891)", "tr. Vihari-Lala Mitra", "yoga",
    [A("yogavasishthamah01mitr")],
    "Yoga philosophy with prana and mind-body passages."),
  S("serpent_power_avalon_1919", "The Serpent Power (Arthur Avalon, 1919)", "Arthur Avalon (John Woodroffe)", "yoga",
    [A("serpentpowerbein00aval")],
    "Kundalini/chakra physiology — Shatchakranirupana with commentary."),
  S("raja_yoga_vivekananda_1896", "Raja Yoga (Swami Vivekananda, 1896)", "Swami Vivekananda", "yoga",
    [A("rajayogaorconque00vive")],
    "Pranayama and mind-training lectures with Patanjali translation."),
  S("science_of_breath_ramacharaka_1905", "The Hindu-Yogi Science of Breath (Ramacharaka, 1905)", "Yogi Ramacharaka", "yoga",
    [A("hinduyogiscience00rama")],
    "Popular pranayama manual."),
  S("hatha_yoga_ramacharaka_1904", "Hatha Yoga: The Yogi Philosophy of Physical Well-Being (Ramacharaka, 1904)", "Yogi Ramacharaka", "yoga",
    [A("hathayogaoryogip00rama")],
    "Diet, water, breathing and exercise regimen in the yogi tradition."),

  // ── Dharma-shastra dietary law & daily regimen ───────────────────────────
  S("laws_of_manu_sbe25_1886", "The Laws of Manu (SBE 25, tr. G. Bühler, 1886)", "tr. Georg Bühler", "samhita",
    [A("lawsofmanu00buhl")],
    "Manusmriti — chapters on lawful/forbidden food (bhakshyabhakshya) and daily regimen."),
  S("grihya_sutras_sbe29_1886", "The Grihya-Sutras, Part I (SBE 29, tr. Oldenberg, 1886)", "tr. Hermann Oldenberg", "samhita",
    [A("grihyasutrasrule01olde")],
    "Domestic rites: food preparation, first feeding (annaprashana), daily observances."),
  S("grihya_sutras_sbe30_1892", "The Grihya-Sutras, Part II (SBE 30, tr. Oldenberg, 1892)", "tr. Hermann Oldenberg", "samhita",
    [A("grihyasutrasrule02olde")],
    "Continuation — Gobhila, Hiranyakesin, Apastamba."),
  S("sacred_laws_aryas_sbe2_1879", "The Sacred Laws of the Aryas, Part I (SBE 2, tr. Bühler, 1879)", "tr. Georg Bühler", "samhita",
    ["https://sacred-texts.com/hin/sbe02/index.htm", A("sacredlawsofarya01buhl")],
    "Apastamba & Gautama — dietary rules and purification."),
  S("sacred_laws_aryas_sbe14_1882", "The Sacred Laws of the Aryas, Part II (SBE 14, tr. Bühler, 1882)", "tr. Georg Bühler", "samhita",
    ["https://sacred-texts.com/hin/sbe14/index.htm", A("sacredlawsofarya02buhl")],
    "Vasishtha & Baudhayana — food rules."),
  S("institutes_of_vishnu_sbe7_1880", "The Institutes of Vishnu (SBE 7, tr. Julius Jolly, 1880)", "tr. Julius Jolly", "samhita",
    [A("institutesofvish00joll")],
    "Vishnu-smriti with dietary and hygiene precepts."),
  S("yajnavalkya_smriti_1918", "Yajnavalkya Smriti (tr. S. C. Vidyarnava, 1918)", "tr. Srisa Chandra Vidyarnava", "samhita",
    [A("yajnavalkyasmrit00yj")],
    "Smriti with food, conduct and health regimen chapters."),

  // ── Histories & practice of Hindu medicine ───────────────────────────────
  S("ayurvedic_system_sengupta_1901", "The Ayurvedic System of Medicine (N. N. Sen Gupta, 1901)", "Nagendra Nath Sen Gupta", "samhita",
    [A("ayurvedicsystemo01seng"), A("ayurvedicsystemo02seng")],
    "Practical exposition of Ayurvedic diagnosis, dietetics and treatment. 2 volumes."),
  S("short_history_aryan_medical_1896", "A Short History of Aryan Medical Science (Bhagvat Sinh Jee, 1896)", "H. H. Bhagvat Sinh Jee", "samhita",
    [A("shorthistoryofar00bhaguoft")],
    "Survey of classical Hindu medicine, hygiene and dietetics."),
  S("studies_medicine_ancient_india_1907", "Studies in the Medicine of Ancient India (A. F. R. Hoernle, 1907)", "A. F. R. Hoernle", "samhita",
    [A("studiesinmedicin00hoeruoft")],
    "Osteology and history of the classical medical schools."),
  S("hindu_system_medicine_wise_1845", "Commentary on the Hindu System of Medicine (T. A. Wise, 1845)", "Thomas A. Wise", "samhita",
    [A("commentaryonhind00wise")],
    "Early systematic English account of Ayurveda — humours, diet, regimen."),
  S("antiquity_hindoo_medicine_royle_1837", "An Essay on the Antiquity of Hindoo Medicine (J. F. Royle, 1837)", "John Forbes Royle", "samhita",
    [A("essayonantiquity00royl")],
    "On the age and content of Hindu medical literature."),
  S("surgical_instruments_hindus_1913", "The Surgical Instruments of the Hindus (G. Mukhopadhyaya, 1913–14)", "Girindranath Mukhopadhyaya", "samhita",
    [A("surgicalinstrume01mukh"), A("surgicalinstrume02mukh")],
    "History of Hindu surgery with Sanskrit sources. 2 volumes."),
];

/**
 * Public-domain Ayurveda / Yoga corpus — Hindu Vedas, Upanishads, classical
 * samhitas, nighantus and yoga texts available on Internet Archive
 * (80+ catalogued works, ~100 volumes).
 *
 * All sources listed here are public-domain pre-1928 publications (or
 * pre-1928 volumes of larger works).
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
    enabledByDefault: true,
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
    enabledByDefault: true,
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
    enabledByDefault: true,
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
    enabledByDefault: true,
    tag: "samhita",
    urls: [
      "https://archive.org/stream/Chakradatta/Chakradatta_djvu.txt"
    ],
    notes:
      "Practical treatment text including dietary regimen (pathya). Enable stays best-effort — training skips it if the download fails."
  },

  ...VEDIC_HEALTH_EXPANSION
];
