/**
 * Public-domain MBBS medical textbook corpus — sourced from Internet Archive.
 *
 * All sources are pre-1928 publications (US public domain) or openly licensed.
 * Sources cover every core MBBS subject:
 *   Anatomy · Physiology · Biochemistry · Pathology · Microbiology · Pharmacology
 *   Medicine · Surgery · Gynecology · Obstetrics · Pediatrics · Ophthalmology
 *   ENT · Dermatology · Psychiatry · Forensic Medicine · Community Medicine
 *   Cardiology · Neurology · Infectious Diseases · Lab Diagnosis
 *
 * Run `npm run db:train-medical` to download and index all sources.
 */

export type MedicalSourceLicense = "public_domain" | "cc0" | "open_access";

export type MedicalSourceCategory =
  | "anatomy"
  | "physiology"
  | "biochemistry"
  | "pathology"
  | "microbiology"
  | "pharmacology"
  | "medicine"
  | "surgery"
  | "gynecology"
  | "obstetrics"
  | "pediatrics"
  | "ophthalmology"
  | "ent"
  | "dermatology"
  | "psychiatry"
  | "forensic-medicine"
  | "community-medicine"
  | "cardiology"
  | "neurology"
  | "infectious-disease"
  | "lab-diagnosis"
  | "exercise-therapy";

export type MedicalSource = {
  id: string;
  title: string;
  author?: string;
  year?: number;
  license: MedicalSourceLicense;
  category: MedicalSourceCategory;
  urls: string[];
  enabledByDefault: boolean;
  notes?: string;
};

export const MEDICAL_SOURCES: MedicalSource[] = [

  // ═══════════════════════════════════════════════════════════════════════════
  // ANATOMY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "grays_anatomy_1918",
    title: "Gray's Anatomy of the Human Body (20th edition)",
    author: "Henry Gray; ed. Warren H. Lewis",
    year: 1918,
    license: "public_domain",
    category: "anatomy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/anatomyofhumanbo00grayrich/anatomyofhumanbo00grayrich_djvu.txt"
    ],
    notes: "Definitive anatomy reference. Organ structure, blood supply, lymphatics, nerve supply for all body systems."
  },
  {
    id: "cunningham_anatomy_1921",
    title: "Cunningham's Manual of Practical Anatomy (7th edition)",
    author: "Daniel John Cunningham",
    year: 1921,
    license: "public_domain",
    category: "anatomy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/cunninghamsmanua00cunn/cunninghamsmanua00cunn_djvu.txt",
      "https://archive.org/stream/cunninghamsmanua01cunn/cunninghamsmanua01cunn_djvu.txt",
      "https://archive.org/stream/cunninghamsmanual00cunn/cunninghamsmanual00cunn_djvu.txt"
    ],
    notes: "Practical dissection guide. Upper limb, lower limb, thorax, abdomen, head & neck — used in Indian MBBS dissection labs."
  },
  {
    id: "quains_anatomy_1908",
    title: "Quain's Elements of Anatomy (11th edition)",
    author: "Edward Albert Sharpey-Schäfer",
    year: 1908,
    license: "public_domain",
    category: "anatomy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b2127079x_001/b2127079x_001_djvu.txt",
      "https://archive.org/stream/quainselementsof01scha/quainselementsof01scha_djvu.txt",
      "https://archive.org/stream/quainselementsofan01scha/quainselementsofan01scha_djvu.txt"
    ],
    notes: "Comprehensive anatomy of musculoskeletal, vascular, nervous, and visceral systems."
  },
  {
    id: "morris_anatomy_1893",
    title: "Morris's Human Anatomy",
    author: "Henry Morris",
    year: 1893,
    license: "public_domain",
    category: "anatomy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b20418097/b20418097_djvu.txt",
      "https://archive.org/stream/humananatotreat00morrgoog/humananatotreat00morrgoog_djvu.txt",
      "https://archive.org/stream/treatiseonhuman00morr/treatiseonhuman00morr_djvu.txt"
    ],
    notes: "General and special anatomy including osteology, myology, angiology, neurology, and splanchnology."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // PHYSIOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "howell_physiology_1911",
    title: "A Text-book of Physiology for Medical Students and Physicians",
    author: "William H. Howell",
    year: 1911,
    license: "public_domain",
    category: "physiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofphysio1911howe/textbookofphysio1911howe_djvu.txt"
    ],
    notes: "Normal organ function, blood composition, circulation, respiration, digestion, metabolism."
  },
  {
    id: "starling_physiology_1920",
    title: "Principles of Human Physiology (3rd edition)",
    author: "Ernest H. Starling",
    year: 1920,
    license: "public_domain",
    category: "physiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/principlesofhuma00star/principlesofhuma00star_djvu.txt"
    ],
    notes: "Cardiovascular, respiratory, renal physiology. Contains Starling's law of the heart."
  },
  {
    id: "foster_physiology_1891",
    title: "A Text Book of Physiology",
    author: "Michael Foster",
    year: 1891,
    license: "public_domain",
    category: "physiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofphysio1891fost/textbookofphysio1891fost_djvu.txt",
      "https://archive.org/stream/textbookofphysio00fostarich/textbookofphysio00fostarich_djvu.txt",
      "https://archive.org/stream/textbookofphysio00fostuoft/textbookofphysio00fostuoft_djvu.txt"
    ],
    notes: "Classical physiology — blood, muscle, nervous system, digestion."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // BIOCHEMISTRY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "hammarsten_physiological_chemistry_1914",
    title: "A Text-book of Physiological Chemistry (8th edition)",
    author: "Olof Hammarsten; tr. John Alfred Mandel",
    year: 1914,
    license: "public_domain",
    category: "biochemistry",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofphysio1914hamm/textbookofphysio1914hamm_djvu.txt"
    ],
    notes: "Proteins, carbohydrates, fats, blood chemistry, enzymes, metabolic processes."
  },
  {
    id: "hawk_practical_chemistry_1916",
    title: "Practical Physiological Chemistry",
    author: "Philip B. Hawk",
    year: 1916,
    license: "public_domain",
    category: "lab-diagnosis",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/physiolpractical00hawkrich/physiolpractical00hawkrich_djvu.txt"
    ],
    notes: "Lab methods for blood, urine, and clinical chemistry. Normal ranges and interpretation."
  },
  {
    id: "folin_biochemistry_1905",
    title: "Recent Biochemical Researches (Folin methods for blood/urine)",
    author: "Otto Folin",
    year: 1917,
    license: "public_domain",
    category: "biochemistry",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/recentbiochemica00folirich/recentbiochemica00folirich_djvu.txt",
      "https://archive.org/stream/lawsgoverningche00foli/lawsgoverningche00foli_djvu.txt"
    ],
    notes: "Urinary biochemistry — creatinine, urea, uric acid, ammonia. Folin colorimetric methods. Foundation for kidney function interpretation."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // PATHOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "hamilton_pathology_1889",
    title: "A Text-book of Pathology Systematic and Practical",
    author: "David James Hamilton",
    year: 1889,
    license: "public_domain",
    category: "pathology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofpathol01hamiuoft/textbookofpathol01hamiuoft_djvu.txt"
    ],
    notes: "Disease processes, cellular changes, organ pathology for all major organ systems."
  },
  {
    id: "delafield_pathology_1901",
    title: "A Handbook of Pathological Anatomy and Histology",
    author: "Francis Delafield; T. Mitchell Prudden",
    year: 1901,
    license: "public_domain",
    category: "pathology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/handbookofpathol00dela/handbookofpathol00dela_djvu.txt"
    ],
    notes: "Histopathology, general pathology, special organ pathology with microscopic descriptions."
  },
  {
    id: "virchow_cellular_pathology_1860",
    title: "Cellular Pathology (Die Cellularpathologie)",
    author: "Rudolf Virchow; tr. F. Chance",
    year: 1860,
    license: "public_domain",
    category: "pathology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/cellularpatholog00virc/cellularpatholog00virc_djvu.txt"
    ],
    notes: "Foundation of modern pathology — all disease arises from cell injury. Virchow's triad, inflammation, necrosis."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // MICROBIOLOGY / BACTERIOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "muir_bacteriology_1907",
    title: "Manual of Bacteriology (4th edition)",
    author: "Robert Muir; James Ritchie",
    year: 1907,
    license: "public_domain",
    category: "microbiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/manualofbacterio00muiruoft/manualofbacterio00muiruoft_djvu.txt",
      "https://archive.org/stream/manualofbacteri00muiruoft/manualofbacteri00muiruoft_djvu.txt"
    ],
    notes: "Bacteria, staining techniques, culture methods, specific pathogens (TB, typhoid, cholera, strep, staph, pneumococcus)."
  },
  {
    id: "vaughan_bacteriology_1900",
    title: "Ptomains, Leucomains, Toxins and Antitoxins",
    author: "Victor C. Vaughan; Frederick G. Novy",
    year: 1896,
    license: "public_domain",
    category: "microbiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/cu31924003221631/cu31924003221631_djvu.txt",
      "https://archive.org/stream/ptomainsleucomai00vaug/ptomainsleucomai00vaug_djvu.txt"
    ],
    notes: "Bacterial toxins, immunity, antitoxins — foundation of immunology and infection biology."
  },
  {
    id: "flugge_micro_organisms_1890",
    title: "Micro-Organisms with Special Reference to the Etiology of Infectious Diseases",
    author: "C. Flügge; tr. W. Watson Cheyne",
    year: 1890,
    license: "public_domain",
    category: "microbiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b22650805/b22650805_djvu.txt",
      "https://archive.org/stream/microorganismswi00flguoft/microorganismswi00flguoft_djvu.txt"
    ],
    notes: "Germ theory, pathogenic bacteria, infectious disease etiology — Koch's postulates era."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // PHARMACOLOGY & MATERIA MEDICA
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "merck_manual_1899",
    title: "Merck's 1899 Manual of the Materia Medica",
    author: "Merck & Co.",
    year: 1899,
    license: "public_domain",
    category: "pharmacology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/merks1899manualo0000unse/merks1899manualo0000unse_djvu.txt"
    ],
    notes: "First edition Merck Manual. Drug properties, therapeutic indications, dosages, treatment by organ system."
  },
  {
    id: "sollmann_pharmacology_1917",
    title: "A Manual of Pharmacology and its Applications to Therapeutics",
    author: "Torald Sollmann",
    year: 1917,
    license: "public_domain",
    category: "pharmacology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/manualofpharmaco00solluoft/manualofpharmaco00solluoft_djvu.txt",
      "https://archive.org/stream/amanualofpharmac00soll/amanualofpharmac00soll_djvu.txt",
      "https://archive.org/stream/manualofpharmacol00soll/manualofpharmacol00soll_djvu.txt"
    ],
    notes: "Comprehensive pharmacology — drug mechanisms, therapeutic uses, dosing, contraindications."
  },
  {
    id: "cushny_pharmacology_1910",
    title: "A Textbook of Pharmacology and Therapeutics",
    author: "Arthur R. Cushny",
    year: 1910,
    license: "public_domain",
    category: "pharmacology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofpharmac00cush/textbookofpharmac00cush_djvu.txt",
      "https://archive.org/stream/textbookofpharmacol00cush/textbookofpharmacol00cush_djvu.txt",
      "https://archive.org/stream/textbookofpharma00cush/textbookofpharma00cush_djvu.txt"
    ],
    notes: "Drug actions on nervous system, heart, kidney, digestive tract, blood — classic pharmacodynamics."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // MEDICINE / INTERNAL MEDICINE
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "osler_principles_medicine_1892",
    title: "The Principles and Practice of Medicine",
    author: "Sir William Osler",
    year: 1892,
    license: "public_domain",
    category: "medicine",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/principlespract00osle/principlespract00osle_djvu.txt"
    ],
    notes: "Foundational internal medicine. Diagnosis, treatment, and prognosis of all organ system diseases."
  },
  {
    id: "todd_clinical_diagnosis_1908",
    title: "A Manual of Clinical Diagnosis",
    author: "James Campbell Todd",
    year: 1908,
    license: "public_domain",
    category: "lab-diagnosis",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/amanualclinical00toddgoog/amanualclinical00toddgoog_djvu.txt"
    ],
    notes: "Blood examination, urine analysis, sputum, clinical interpretation of lab values."
  },
  {
    id: "allbutt_medicine_vol1_1905",
    title: "A System of Medicine (Vol 1 — General Pathology)",
    author: "T. Clifford Allbutt; Humphry Davy Rolleston",
    year: 1905,
    license: "public_domain",
    category: "medicine",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/cu31924012514414/cu31924012514414_djvu.txt",
      "https://archive.org/stream/systemmedicin01allt/systemmedicin01allt_djvu.txt",
      "https://archive.org/stream/systemofinterna01allb/systemofinterna01allb_djvu.txt"
    ],
    notes: "Multi-volume comprehensive internal medicine encyclopedia. General diseases, fevers, infectious diseases."
  },
  {
    id: "osler_cerebral_palsy_1889",
    title: "The Cerebral Palsies of Children",
    author: "Sir William Osler",
    year: 1889,
    license: "public_domain",
    category: "neurology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/cerebralpalsies00osle/cerebralpalsies00osle_djvu.txt",
      "https://archive.org/stream/cerebralpalsiesof00osle/cerebralpalsiesof00osle_djvu.txt",
      "https://archive.org/stream/cerebralpalsiesofc00osle/cerebralpalsiesofc00osle_djvu.txt"
    ],
    notes: "Neurological conditions in children — spasticity, athetosis, classification of cerebral palsy."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CARDIOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "mackenzie_diseases_heart_1908",
    title: "Diseases of the Heart",
    author: "James Mackenzie",
    year: 1908,
    license: "public_domain",
    category: "cardiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/diseasesofheart00mackuoft/diseasesofheart00mackuoft_djvu.txt"
    ],
    notes: "Heart failure, arrhythmias, valvular disease, angina. Contains foundational pulse analysis and cardiac auscultation."
  },
  {
    id: "stokes_heart_disease_1854",
    title: "The Diseases of the Heart and Aorta",
    author: "William Stokes",
    year: 1854,
    license: "public_domain",
    category: "cardiology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b21308433/b21308433_djvu.txt",
      "https://archive.org/stream/diseasesofhear00stok/diseasesofhear00stok_djvu.txt",
      "https://archive.org/stream/diseasesofheart00stok/diseasesofheart00stok_djvu.txt"
    ],
    notes: "Classic cardiology — Stokes-Adams attack, cardiac asthma, pericarditis, endocarditis."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // NEUROLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "gowers_nervous_system_vol1_1888",
    title: "A Manual of Diseases of the Nervous System (Vol 1)",
    author: "William Richard Gowers",
    year: 1888,
    license: "public_domain",
    category: "neurology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/manualofdiseases00gowe_0/manualofdiseases00gowe_0_djvu.txt",
      "https://archive.org/stream/manualdiseasesne01gowe/manualdiseasesne01gowe_djvu.txt",
      "https://archive.org/stream/manualofdisnervou01gowe/manualofdisnervou01gowe_djvu.txt"
    ],
    notes: "Spinal cord diseases, peripheral nerve disorders, epilepsy, motor neuron disease. Foundation of clinical neurology."
  },
  {
    id: "gowers_nervous_system_vol2_1888",
    title: "A Manual of Diseases of the Nervous System (Vol 2)",
    author: "William Richard Gowers",
    year: 1888,
    license: "public_domain",
    category: "neurology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/amanualdiseases00gowegoog/amanualdiseases00gowegoog_djvu.txt",
      "https://archive.org/stream/manualdiseasesne02gowe/manualdiseasesne02gowe_djvu.txt",
      "https://archive.org/stream/manualofdisnervou02gowe/manualofdisnervou02gowe_djvu.txt"
    ],
    notes: "Brain diseases, cerebral hemorrhage, meningitis, brain tumors, cranial nerve disorders."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // SURGERY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "treves_surgery_1895",
    title: "A System of Surgery (Treves)",
    author: "Frederick Treves",
    year: 1895,
    license: "public_domain",
    category: "surgery",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/systemofsurgery01trev/systemofsurgery01trev_djvu.txt",
      "https://archive.org/stream/manualofoperativ00trev/manualofoperativ00trev_djvu.txt",
      "https://archive.org/stream/manualofoperative00trev/manualofoperative00trev_djvu.txt"
    ],
    notes: "Operative techniques for all body regions. Amputations, hernias, abdominal operations, laparotomy approaches."
  },
  {
    id: "moynihan_abdominal_operations_1906",
    title: "Abdominal Operations (2nd edition)",
    author: "Berkeley Moynihan",
    year: 1906,
    license: "public_domain",
    category: "surgery",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/abdominaloperat06moyngoog/abdominaloperat06moyngoog_djvu.txt",
      "https://archive.org/stream/abdominalopert00moyn/abdominalopert00moyn_djvu.txt",
      "https://archive.org/stream/abdominalopert00moynuoft/abdominalopert00moynuoft_djvu.txt"
    ],
    notes: "Gastric ulcer surgery, appendectomy, cholecystectomy, bowel resection — abdominal surgery techniques."
  },
  {
    id: "godlee_surgery_1917",
    title: "Atlas of Human Anatomy (Applied to Surgery)",
    author: "Rickman John Godlee",
    year: 1880,
    license: "public_domain",
    category: "surgery",
    enabledByDefault: false,
    urls: [
      "https://archive.org/stream/anatlashumanana00godlgoog/anatlashumanana00godlgoog_djvu.txt",
      "https://archive.org/stream/atlasofsurgical00godl/atlasofsurgical00godl_djvu.txt"
    ],
    notes: "Surgical anatomy and access — surface landmarks, incision planning, anatomical relations. (optional — correct 1917 edition not found on archive.org)"
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // GYNECOLOGY & OBSTETRICS
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "williams_obstetrics_1903",
    title: "Obstetrics: A Text-book for the Use of Students and Practitioners",
    author: "J. Whitridge Williams",
    year: 1903,
    license: "public_domain",
    category: "obstetrics",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/obstetricstextbo00will/obstetricstextbo00will_djvu.txt"
    ],
    notes: "Normal labor, abnormal presentation, eclampsia, puerperal fever, obstetric complications. Classic 'Williams Obstetrics'."
  },
  {
    id: "eden_gynaecology_1912",
    title: "A Manual of Gynaecology",
    author: "Thomas Watts Eden",
    year: 1912,
    license: "public_domain",
    category: "gynecology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/manualofgynaecol00eden/manualofgynaecol00eden_djvu.txt",
      "https://archive.org/stream/manualofgynecol00eden/manualofgynecol00eden_djvu.txt",
      "https://archive.org/stream/manualgynaecology00eden/manualgynaecology00eden_djvu.txt"
    ],
    notes: "Uterine fibroids, ovarian cysts, cervical disease, pelvic inflammatory disease, menstrual disorders."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // PEDIATRICS
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "still_diseases_childhood_1909",
    title: "Common Disorders and Diseases of Childhood",
    author: "George Frederic Still",
    year: 1909,
    license: "public_domain",
    category: "pediatrics",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b28078184/b28078184_djvu.txt",
      "https://archive.org/stream/commondisorders00stil/commondisorders00stil_djvu.txt",
      "https://archive.org/stream/commondisordersdise00stil/commondisordersdise00stil_djvu.txt"
    ],
    notes: "Fevers, respiratory diseases in children, diarrhea, nutritional disorders, Still's disease (juvenile arthritis)."
  },
  {
    id: "holt_diseases_infancy_1897",
    title: "The Diseases of Infancy and Childhood",
    author: "Luther Emmett Holt",
    year: 1897,
    license: "public_domain",
    category: "pediatrics",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/diseasesofinfanc00holt/diseasesofinfanc00holt_djvu.txt"
    ],
    notes: "Neonatal conditions, infant nutrition, childhood infectious diseases, fever management in children."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // OPHTHALMOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "parsons_diseases_eye_1907",
    title: "Diseases of the Eye (2nd edition)",
    author: "John Herbert Parsons",
    year: 1907,
    license: "public_domain",
    category: "ophthalmology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b21641262/b21641262_djvu.txt",
      "https://archive.org/stream/diseasesoftheey00pars/diseasesoftheey00pars_djvu.txt",
      "https://archive.org/stream/diseasesofeye00pars/diseasesofeye00pars_djvu.txt"
    ],
    notes: "Glaucoma, cataract, retinal diseases, corneal disease, optic neuritis, squint, diabetic retinopathy."
  },
  {
    id: "nettleship_diseases_eye_1900",
    title: "Diseases of the Eye (Nettleship)",
    author: "Edward Nettleship",
    year: 1900,
    license: "public_domain",
    category: "ophthalmology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/diseasesofeye00nett_0/diseasesofeye00nett_0_djvu.txt",
      "https://archive.org/stream/guidetothestu00nett/guidetothestu00nett_djvu.txt",
      "https://archive.org/stream/guidetostudyofdis00nett/guidetostudyofdis00nett_djvu.txt"
    ],
    notes: "Clinical examination of the eye, retinal changes, fundoscopy, visual field disorders."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // ENT (EAR, NOSE, THROAT)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "moure_diseases_ear_1909",
    title: "Diseases of the Pharynx, Larynx, Ear and Throat",
    author: "E. J. Moure; M. Brindel",
    year: 1909,
    license: "public_domain",
    category: "ent",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/elementarypracti00mour/elementarypracti00mour_djvu.txt",
      "https://archive.org/stream/diseasesofearno00mour/diseasesofearno00mour_djvu.txt",
      "https://archive.org/stream/diseasesofear00mour/diseasesofear00mour_djvu.txt"
    ],
    notes: "Otitis media, sinusitis, laryngeal diseases, pharyngitis, tonsillar disease, nasal polyps."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // DERMATOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "morris_diseases_skin_1909",
    title: "Diseases of the Skin (Morris, 1903)",
    author: "Malcolm Morris",
    year: 1903,
    license: "public_domain",
    category: "dermatology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/diseasesskinano00morrgoog/diseasesskinano00morrgoog_djvu.txt",
      "https://archive.org/stream/diseasesskin00morruoft/diseasesskin00morruoft_djvu.txt",
      "https://archive.org/stream/diseasesoftheskin00morr/diseasesoftheskin00morr_djvu.txt"
    ],
    notes: "Eczema, psoriasis, urticaria, fungal infections, syphilitic skin manifestations, skin cancer."
  },
  {
    id: "crocker_skin_diseases_1888",
    title: "Diseases of the Skin: Their Description, Pathology, Diagnosis and Treatment",
    author: "Radcliffe Crocker",
    year: 1888,
    license: "public_domain",
    category: "dermatology",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/diseasesofskinth00croc/diseasesofskinth00croc_djvu.txt"
    ],
    notes: "Comprehensive dermatology — skin anatomy, eruptions, tropical skin diseases, leprosy."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // PSYCHIATRY & MENTAL HEALTH
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "mercier_insanity_1902",
    title: "A Textbook of Insanity and Other Mental Diseases",
    author: "Charles Arthur Mercier",
    year: 1902,
    license: "public_domain",
    category: "psychiatry",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofinsani00merc/textbookofinsani00merc_djvu.txt"
    ],
    notes: "Mania, depression, schizophrenia, neurasthenia, hysteria, dementia — classic psychiatric classifications."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // FORENSIC MEDICINE (MEDICAL JURISPRUDENCE)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "taylor_medical_jurisprudence_1905",
    title: "The Principles and Practice of Medical Jurisprudence (5th edition)",
    author: "Alfred Swaine Taylor; Thomas Stevenson",
    year: 1905,
    license: "public_domain",
    category: "forensic-medicine",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b21273467_002/b21273467_002_djvu.txt",
      "https://archive.org/stream/principlesandpra01tayl/principlesandpra01tayl_djvu.txt",
      "https://archive.org/stream/principlesandprac01tayl/principlesandprac01tayl_djvu.txt"
    ],
    notes: "Cause of death determination, wounds, poisons, hanging, drowning, sexual offences — forensic medicine."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // COMMUNITY MEDICINE / PREVENTIVE MEDICINE / PUBLIC HEALTH
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "newsholme_public_health_1913",
    title: "Public Health and Insurance — American Addresses",
    author: "Arthur Newsholme",
    year: 1920,
    license: "public_domain",
    category: "community-medicine",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/publichealthinsu00news/publichealthinsu00news_djvu.txt",
      "https://archive.org/stream/publichealthandins00news/publichealthandins00news_djvu.txt"
    ],
    notes: "Disease prevention, sanitation, vaccination, epidemiology, infant mortality reduction strategies."
  },
  {
    id: "parkes_hygiene_1891",
    title: "A Manual of Practical Hygiene",
    author: "Edmund A. Parkes; F. De Chaumont",
    year: 1873,
    license: "public_domain",
    category: "community-medicine",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/b21508409/b21508409_djvu.txt",
      "https://archive.org/stream/manualofpractich00park/manualofpractich00park_djvu.txt",
      "https://archive.org/stream/manualofpractical00park/manualofpractical00park_djvu.txt"
    ],
    notes: "Sanitation, water quality, food safety, ventilation, occupational health, disease prevention."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // INFECTIOUS DISEASE
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "manson_tropical_diseases_1898",
    title: "Tropical Diseases: A Manual of the Diseases of Warm Climates",
    author: "Patrick Manson",
    year: 1898,
    license: "public_domain",
    category: "infectious-disease",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/tropicaldiseases00mans/tropicaldiseases00mans_djvu.txt"
    ],
    notes: "Malaria, typhoid, cholera, plague, dysentery, filariasis — essential for Indian disease context."
  },
  {
    id: "flick_tuberculosis_1903",
    title: "Consumption: A Curable and Preventable Disease",
    author: "Lawrence F. Flick",
    year: 1903,
    license: "public_domain",
    category: "infectious-disease",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/consumptionacur00flicgoog/consumptionacur00flicgoog_djvu.txt",
      "https://archive.org/stream/consumptionitsna00flic/consumptionitsna00flic_djvu.txt",
      "https://archive.org/stream/consumptionitsnat00flic/consumptionitsnat00flic_djvu.txt"
    ],
    notes: "Tuberculosis — diagnosis, bacteriology, epidemiology, treatment, prevention. Directly relevant to TB predictor."
  },
  {
    id: "osler_typhoid_1892",
    title: "The Study of Typhoid Fever (Osler lecture)",
    author: "Sir William Osler",
    year: 1892,
    license: "public_domain",
    category: "infectious-disease",
    enabledByDefault: false,
    urls: [
      "https://archive.org/stream/studyoftyphoidfe00osle/studyoftyphoidfe00osle_djvu.txt"
    ],
    notes: "Typhoid fever — clinical features, diagnosis, complications, treatment."
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // ADDITIONAL LAB DIAGNOSIS / CLINICAL PATHOLOGY
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "cabot_clinical_examination_1914",
    title: "A Guide to the Clinical Examination of the Blood",
    author: "Richard C. Cabot",
    year: 1904,
    license: "public_domain",
    category: "lab-diagnosis",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/guidetoclinicale00cabo/guidetoclinicale00cabo_djvu.txt",
      "https://archive.org/stream/clinicalexaminat00cabo/clinicalexaminat00cabo_djvu.txt",
      "https://archive.org/stream/clinicalexaminationblood00cabo/clinicalexaminationblood00cabo_djvu.txt"
    ],
    notes: "Complete blood count interpretation, anemia classification, leukocyte differentials, platelets."
  },
  {
    id: "simon_urine_diagnosis_1877",
    title: "Clinical Diagnosis by the Aid of the Microscope",
    author: "John Simon",
    year: 1877,
    license: "public_domain",
    category: "lab-diagnosis",
    enabledByDefault: false,
    urls: [
      "https://archive.org/stream/clinicaldiagnosi00simo/clinicaldiagnosi00simo_djvu.txt",
      "https://archive.org/stream/clinicaldiagnosis00simo/clinicaldiagnosis00simo_djvu.txt"
    ],
    notes: "Urinalysis, blood microscopy, tissue examination — clinical interpretation of lab specimens. (optional — correct edition may not be on archive.org)"
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // EXERCISE THERAPY / PHYSICAL REHABILITATION
  // Doctors' recommended physical therapy, massage, and therapeutic gymnastics
  // for disease treatment and rehabilitation — pre-1928 public domain.
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "mcmillan_massage_therapeutic_exercise_1921",
    title: "Massage and Therapeutic Exercise",
    author: "Mary McMillan",
    year: 1921,
    license: "public_domain",
    category: "exercise-therapy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/massagetherapeut00mcmi/massagetherapeut00mcmi_djvu.txt"
    ],
    notes: "Pioneering physical therapy textbook — joint mobilisation, post-injury rehab, paralysis, muscle re-education, therapeutic massage for cardiac and neurological patients."
  },
  {
    id: "wide_medical_orthopedic_gymnastics_1902",
    title: "Handbook of Medical and Orthopedic Gymnastics",
    author: "Gustaf Wide",
    year: 1902,
    license: "public_domain",
    category: "exercise-therapy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/handbookmedical00widegoog/handbookmedical00widegoog_djvu.txt"
    ],
    notes: "Swedish medical gymnastics — corrective exercises for spine, posture, scoliosis, joint disease, obesity. Movement prescriptions for each condition."
  },
  {
    id: "mckenzie_exercise_education_medicine_1909",
    title: "Exercise in Education and Medicine",
    author: "R. Tait McKenzie",
    year: 1909,
    license: "public_domain",
    category: "exercise-therapy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/exerciseineducat00mcke/exerciseineducat00mcke_djvu.txt"
    ],
    notes: "Classic therapeutic exercise text — cardiac exercise tolerance, respiratory disease, diabetes, obesity, neuromuscular rehabilitation, sports medicine foundations."
  },
  {
    id: "despard_massage_remedial_gymnastics_1916",
    title: "Text-book of Massage and Remedial Gymnastics",
    author: "L. L. Despard",
    year: 1916,
    license: "public_domain",
    category: "exercise-therapy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/textbookofmassag00desprich/textbookofmassag00desprich_djvu.txt",
      "https://archive.org/stream/textbookofmassag00desp/textbookofmassag00desp_djvu.txt"
    ],
    notes: "Post-surgical rehabilitation, neuromuscular conditions, rheumatism, massage for circulation and joint mobility. Anatomy and physiology of therapeutic movement."
  },
  {
    id: "kellogg_rational_hydrotherapy_1918",
    title: "Rational Hydrotherapy",
    author: "John Harvey Kellogg",
    year: 1918,
    license: "public_domain",
    category: "exercise-therapy",
    enabledByDefault: true,
    urls: [
      "https://archive.org/stream/rationalhydrothe00kelluoft/rationalhydrothe00kelluoft_djvu.txt",
      "https://archive.org/stream/rationalhydrothe00kell/rationalhydrothe00kell_djvu.txt"
    ],
    notes: "Water therapy, heat and cold applications, exercise combined with hydrotherapy for fever, metabolic disease, skin conditions, circulation disorders, diabetes management."
  }

];

/**
 * Returns only the enabled (default) sources for standard training runs.
 * Pass includeDisabled=true in train-medical.ts to index all sources.
 */
export function getEnabledMedicalSources(): MedicalSource[] {
  return MEDICAL_SOURCES.filter((s) => s.enabledByDefault);
}

/**
 * Group sources by category for display in the setup guide.
 */
export function getMedicalSourcesByCategory(): Record<MedicalSourceCategory, MedicalSource[]> {
  const grouped: Partial<Record<MedicalSourceCategory, MedicalSource[]>> = {};
  for (const s of MEDICAL_SOURCES) {
    if (!grouped[s.category]) grouped[s.category] = [];
    grouped[s.category]!.push(s);
  }
  return grouped as Record<MedicalSourceCategory, MedicalSource[]>;
}
