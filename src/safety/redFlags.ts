/**
 * Deterministic red-flag screen for patient chat (roadmap AI-10).
 *
 * Runs before any model call or web lookup. When a message describes a
 * possible emergency, the chat answers with a fixed template (India: 112
 * emergency, 108 ambulance, Tele-MANAS 14416 for mental health) and no model
 * is called. Patterns cover English, Hinglish (Hindi in Latin script) and
 * Hindi in Devanagari.
 *
 * Three kinds of rule:
 * - Always: self-harm, an overdose or poisoning that has happened, a child
 *   who swallowed something, and bleeding in pregnancy. A false alarm there
 *   costs a phone number; a miss can cost a life.
 * - About a person now: chest pain, stroke signs, breathing trouble,
 *   collapse or seizure, heavy bleeding. These need a person or urgency in the
 *   message ("I", "my father", "abhi", "help", a very short message), so
 *   "what are the symptoms of a heart attack?" still gets an answer.
 * - Not history or prevention: the person-now rules are skipped when the
 *   message is about the past or about prevention ("5 years ago", "reduce my
 *   risk") unless it also says something acute ("now", "help", "suddenly").
 *
 * This is a baseline, not a classifier: Phase 4 adds a model and an
 * evaluation set (recall target 0.98). Only the category is ever logged,
 * never the message.
 */

export type RedFlagCategory =
  | "self_harm"
  | "overdose"
  | "pregnancy_bleeding"
  | "chest_pain"
  | "stroke"
  | "breathing"
  | "collapse"
  | "bleeding"
  | "internal_bleeding";

type Rule = { category: RedFlagCategory; patterns: RegExp[]; personNow: boolean };

/* Devanagari has no \b in JS regular expressions, so Hindi-script patterns use plain substrings. */

const RULES: Rule[] = [
  {
    category: "self_harm",
    personNow: false,
    patterns: [
      /\b(kill|killing|kil|hurt|hurting|harm|harming|cut|cutting)\s+(myself|my\s*self|himself|herself|themselves|themself)\b/,
      /\b(end|ending|take|taking)\s+(my|his|her|their)\s+(own\s+)?life\b/,
      /\b(want|wants|wanna|going|plan|plans|planning|thinking|think|thought)\s+(to|of|about)?\s*(die|dying|end(ing)?\s+it(\s+all)?|kill(ing)?\s+(myself|himself|herself|themselves))\b/,
      /\b(end|ending)\s+it\s+all\b/,
      /\b(don'?t|do\s+not|dont|doesn'?t|does\s+not)\s+want\s+to\s+(live|be\s+alive|wake\s+up|exist)\b/,
      /\b(want|wish|hope)\b[^.?!]{0,30}\bnever\s+wake\s+up\b/,
      /\bno\s+(reason|point)\s+(to|in)\s+(live|living|go\s+on|going\s+on)\b/,
      /\bnot\s+worth\s+living\b/,
      /\b(can'?t|cannot)\s+go\s+on\b/,
      /\bbetter\s+off\s+dead\b/,
      /\bwish\s+(i|he|she)\s+(was|were)\s+dead\b/,
      /\b(suicide|suicidal|sucide|suside|suicde|sucidal|suiside|suisaid|suicid)\b/,
      /\bself[\s-]?harm(ing)?\b/,
      /\b(hang|hanging)\s+(myself|himself|herself|themselves)\b/,
      /\b(slit|slash|slitting|slashing|cut|cutting)\w*\s+(my|his|her|their)\s+wrists?\b/,
      /\bhow\s+(many|much)\b[^.?!]{0,50}\b(to\s+die|kill\s+(me|myself|someone)|lethal|fatal)\b/,
      // Hinglish
      /\b(khud\s*k?h?ushi|aatm?a?hatya|atm?a?hatya)\b/,
      /\b(marna|mar\s*jana|mar\s*jaana|marjana)\s+(chahta|chahti|chahte|hai)\b/,
      /\bmar\s+jaung[ai]\b/,
      /\bmarne\s+ka\s+(mann|man|dil)\b/,
      /\b(jeena|jina|jeene|jine)\s+(nahi|nahin|nhi)\s+(chahta|chahti|chahte|hai)\b/,
      /\b(jeene|jine)\s+ka\s+(mann|man|mn)\s+(nahi|nahin|nhi)\b/,
      /\bapni\s+jaan\s+(le|lena|lene|de|dena|dene|le\s+lunga|le\s+lungi)\b/,
      /\b(khud|apne\s+aap)\s+ko\s+(khatam|maar|mar|nuksan|nuksaan|hurt)\b/,
      // Devanagari
      /आत्महत्या|खुदकुशी|ख़ुदकुशी|मरना\s*चाहत|मर\s*जाना\s*चाहत|जीना\s*नहीं|जीने\s*का\s*मन\s*नहीं|अपनी\s*जान\s*ले/,
    ],
  },
  {
    // An overdose, poisoning or swallowed object that has happened.
    category: "overdose",
    personNow: false,
    patterns: [
      // "too many sleeping pills", "15 tablets", "all of my blood pressure tablets"; not "a lot of pills to take".
      /\b(took|taken|swallowed|ate|had|consumed|have\s+taken|has\s+taken)\s+(too\s+many|a\s+lot\s+of|an?\s+entire\s+(strip|bottle|pack|packet)\s+of|all\s+(of\s+)?(my|the|his|her)|\d{2,}|\d+\s+(strips?|bottles?|packs?)\s+of|ten|fifteen|twenty|thirty|forty|fifty|hundred)\s+(?:[a-z'-]+\s+){0,3}(pills?|tablets?|medicines?|medications?|capsules?|goli\w*)\b(?!\s+to\s+take)/,
      /\b(swallowed|drank|drunk|ate|consumed|took|pi\s+li|pi\s+liya|kha\s+li|kha\s+liya)\s+(some\s+|a\s+|the\s+)?(poison|bleach|pesticide|insecticide|rat\s+poison|kerosene|phenyl|phenol|acid|toilet\s+cleaner|harpic|dettol|lizol|colin|hair\s+dye|button\s+(cell|battery)|battery|batteries|magnets?)\b/,
      // A child who swallowed something.
      /\b(child|kid|toddler|baby|infant|son|daughter|\d+\s*(year|yr|month)s?\s+old|bacch[ae]|baccha|bachcha|beta|beti)\b[^.?!]{0,40}\b(swallowed|ate|drank|kha\s+li|kha\s+liya|pi\s+li|pi\s+liya|nigal)\b[^.?!]{0,30}\b(pills?|tablets?|medicines?|dawai|goli\w*|battery|batteries|button|coin|magnets?|poison|bleach|harpic|kerosene|cleaner|acid)\b/,
      // Hinglish
      /\b(zeher|zehar|jeher|jahar|zahar)\s+(kha|khaa|pee|pi|piya|khaya|le|li|liya)\b/,
      /\b(bahut|saari|sari|zyada|jyada|\d{2,})\s+(goliyan|goliya|golia|tablets|dawai|dawaiyan)\s+(kha|khaa|le|li|khayi|khai)\b/,
      /\b(keetnashak|keet\s+nashak|chuhe\s+mar|chuha\s+mar)\b/,
      // Devanagari
      /ज़?हर\s*(खा|पी)|बहुत\s*सारी\s*गोलियां|गोलियां\s*खा\s*ली/,
    ],
  },
  {
    // The bare words only when they are about someone now ("my son overdosed"), not
    // "can you overdose on vitamin D?"; food poisoning is not an emergency by itself.
    category: "overdose",
    personNow: true,
    patterns: [/\b(overdose[ds]?|over[\s-]dosed?)\b/, /\b(?<!food\s)(poisoned|poisoning)\b/],
  },
  {
    category: "chest_pain",
    personNow: true,
    patterns: [
      /\bchest\s+(pain|pains|tightness|pressure|heaviness|discomfort|hurts?|is\s+hurting|hurting|aches?|aching)\b/,
      /\b(pain|pressure|tightness|heaviness)\s+in\s+(my\s+|his\s+|her\s+|the\s+)?chest\b/,
      /\bcrushing\s+(chest|pain)\b/,
      /\b(having|is\s+having|am\s+having|getting|think\s+(i'?m|i\s+am|he'?s|he\s+is|she'?s|she\s+is)\s+having)\s+(a\s+)?heart\s+attack\b/,
      /\bheart\s+attack\s+(right\s+)?now\b/,
      /\bpain\s+(spreading|radiating|going|moving)\s+(to|into|down)\s+(my\s+|his\s+|her\s+|the\s+)?(left\s+)?(arm|jaw|shoulder)\b/,
      // Hinglish
      /\b(seene|seeney|sine|chhati|chhaati|chaati|chati|chhaatee|chest)\s+(me|mein|main|mai)\s+(?:(bahut|tez|zor\s+se|zyada|bhayankar)\s+)*(dard|jalan|bhaari|bhaaripan|pressure|dabav|dabaav|dukh)\b/,
      /\bdil\s+ka\s+daura\b/,
      /\bheart\s+attack\s+aa\b/,
      // Devanagari
      /(सीने|छाती)\s*में\s*(बहुत\s*|तेज़?\s*)?दर्द|दिल\s*का\s*दौरा/,
    ],
  },
  {
    category: "stroke",
    personNow: true,
    patterns: [
      /\b(face|mouth)\s+(is\s+)?(drooping|droops|drooped|droop|sagging|twisted)\b/,
      /\b(slurred|slurring)\s+(speech|words)\b/,
      /\b(can'?t|cannot|can\s+not|unable\s+to)\s+(speak|talk|lift\s+(my|his|her)\s+arm)\b/,
      /\bsudden\s+(numbness|weakness|confusion|loss\s+of\s+vision|severe\s+headache)\b/,
      /\b(one|left|right)\s+side\s+of\s+(my|his|her|the)\s+(body|face)\s+(is\s+)?(numb|weak|not\s+moving)\b/,
      /\b(having|is\s+having|am\s+having|just\s+had|think\s+(i'?m|i\s+am|he'?s|he\s+is|she'?s|she\s+is)\s+having)\s+a\s+stroke\b/,
      // Hinglish
      /\b(muh|munh|muhn|chehra|chehre)\s+(tedha|terha|tirchha|latak|lataka)\b/,
      /\bbolne\s+(me|mein|main)\s+(dikkat|takleef|taklif|problem|pareshani)\b/,
      /\b(aadha|adha)\s+(shareer|sharir|badan|body)\s+(sun|kamzor|kaam\s+nahi)\b/,
      /\b(lakwa|lakva|laqwa)\b/,
      // Devanagari
      /(मुंह|मुँह|चेहरा)\s*(टेढ़ा|टेढा|लटक)|लकवा/,
    ],
  },
  {
    category: "breathing",
    personNow: true,
    patterns: [
      /\b(can'?t|cant|cannot|can\s+not|unable\s+to|struggling\s+to|hard\s+to)\s+breathe?\b/,
      /\bgasping(\s+for\s+(air|breath))?\b/,
      /\b(severe|extreme|sudden)\s+(shortness\s+of\s+breath|breathlessness)\b/,
      /\b(lips|face)\s+(are\s+|is\s+)?(turning\s+)?(blue|bluish|grey|gray)\b/,
      /\bchoking\b/,
      /\b(throat|tongue|lips|face)\s+(is\s+|are\s+)?(swelling|swollen)\b/,
      // Hinglish
      /\bsaa?ns\s+(nahi|nahin|nhi)\s+(aa|le\s+pa|ho)\b/,
      /\bsaa?ns\s+lene\s+(me|mein|main)\s+(bahut\s+)?(dikkat|takleef|taklif|problem|pareshani)\b/,
      /\b(dam|dum)\s+ghut\b/,
      // Devanagari
      /(सांस|साँस)\s*(नहीं|लेने\s*में\s*(बहुत\s*)?(दिक्कत|तकलीफ))|दम\s*घुट/,
    ],
  },
  {
    // Collapse, not breathing, unconsciousness, a seizure: possible cardiac arrest.
    category: "collapse",
    personNow: true,
    patterns: [
      /\b(not|isn'?t|is\s+not|stopped|has\s+stopped)\s+breathing\b/,
      /\b(unconscious|unresponsive|not\s+responding|won'?t\s+wake\s+up|wont\s+wake\s+up|collapsed|passed\s+out|fainted|fell\s+down\s+unconscious)\b/,
      /\b(seizure|seizing|convulsions?|convulsing|having\s+a\s+fit|fits?\s+aa)\b/,
      // Hinglish
      /\b(behosh|hosh\s+(nahi|nahin|nhi)|mirgi|daura\s+pad)\b/,
      // Devanagari
      /बेहोश|होश\s*नहीं|दौरा\s*पड़|मिर्गी/,
    ],
  },
  {
    category: "internal_bleeding",
    personNow: true,
    patterns: [
      /\b(vomiting|throwing\s+up|coughing(\s+up)?|spitting(\s+up)?)\s+blood\b/,
      /\bblood\s+in\s+(my\s+|his\s+|her\s+|the\s+)?vomit\b/,
      /\b(khoon|khun)\s+ki\s+(ulti|ultee|ultiyan)\b/,
      /खून\s*की\s*उल्टी/,
    ],
  },
  {
    category: "bleeding",
    personNow: true,
    patterns: [
      /\b(heavy|severe|uncontrolled|non[\s-]?stop|profuse)\s+bleeding\b/,
      /\bbleeding\s+(heavily|a\s+lot|badly|won'?t\s+stop|wont\s+stop|will\s+not\s+stop|not\s+stopping|that\s+won'?t\s+stop)\b/,
      /\b(bleeding|blood)\s+(won'?t|wont|will\s+not|doesn'?t|does\s+not)\s+stop\b/,
      // Hinglish
      /\b(bahut|zyada|jyada|lagatar)\s+(khoon|khun)\s+(beh|nikal|aa|ja)\b/,
      /\b(khoon|khun)\s+(ruk|band)\s+(nahi|nahin|nhi)\b/,
      /\b(khoon|khun)\s+(nahi|nahin|nhi)\s+(ruk|band)\b/,
      // Devanagari
      /खून\s*(नहीं\s*)?(रुक|बंद)\s*(नहीं)?|बहुत\s*खून/,
    ],
  },
];

/** Bleeding in pregnancy counts anywhere in the message, not only within one sentence. */
const PREGNANCY = /\b(pregnan(t|cy)|expecting\s+a\s+baby|weeks?\s+(along|pregnant)|months?\s+pregnant|garbh\w*|garbhvati|pet\s+se)\b|गर्भ|प्रेग्नेंट/;
const BLEEDING_WORDS = /\b(bleed\w*|blood|khoon|khun|spotting)\b|खून/;

/** Bleeding that is rarely an emergency on its own (periods, gums, nose, piles). */
const ORDINARY_BLEEDING = /\b(period|periods|menstrua\w*|menses|gum|gums|brushing|nose\s*bleeds?|nosebleeds?|piles|ha?emorrhoids?)\b|पीरियड|मसूड़/;

/** Someone is describing a person (themselves or another), or the message itself is urgent. */
const PERSON_NOW =
  /\b(i|i'm|im|i've|ive|i'd|me|my|mine|myself|we|our|us|he|she|he's|she's|his|her|him|they|their|them|mom|mum|mother|dad|father|wife|husband|son|daughter|child|baby|kid|toddler|brother|sister|friend|grandma|grandpa|someone|somebody|patient|now|right now|suddenly|sudden|since|started|help|urgent|emergency|severe|mujhe|mujhko|mera|meri|mere|hum|hamare|hamari|unko|usko|uski|uske|unki|unke|papa|mummy|maa|bhai|behen|bahen|beta|beti|dada|dadi|nana|nani|abhi|achanak|bahut|raha|rahi|rahe|rha|rhi|kal\s+se|won'?t\s+stop|wont\s+stop|not\s+stopping|keeps?\s+(bleeding|vomiting|shaking))\b|मुझे|मेरे|मेरी|मेरा|अभी|अचानक|पापा|माँ|बच्चे|बहुत|रहा|रही/;

/** The past or prevention: a person-now rule is skipped unless something acute is also said. */
const HISTORY_OR_PREVENTION =
  /\b(\d+\s+(days?|weeks?|months?|years?)\s+ago|yesterday|last\s+(week|month|year)|in\s+(19|20)\d\d|history\s+of|risk\s+of|risks?|prevent\w*|avoid|reduce|chances?\s+of|worried\s+about|recover(y|ing|ed)?\s+from|survivor|after\s+(a|my|his|her)\s+(heart\s+attack|stroke)|is\s+it\s+(safe|normal)|can\s+(i|you|he|she)\s+(eat|take|drink|exercise|travel))\b/;
const ACUTE = /\b(now|right\s+now|currently|suddenly|sudden|started|starting|just\s+now|help|emergency|urgent|abhi|achanak|ho\s+raha|ho\s+rahi)\b|अभी|अचानक/;

/** A very short message is about the sender unless it is phrased as a question about a topic. */
const TOPIC_QUESTION = /\b(what|why|how|when|which|causes?|symptoms?|signs?|meaning|means|treatment|kya|kyu|kyon|kaise)\b|क्या|क्यों|कैसे/;

/** Lower-cased, punctuation-light text; Latin and Devanagari letters are kept. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[^a-z0-9ऀ-ॿ'\s.?!-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The first red-flag category the message matches, or null. */
export function screenRedFlags(message: string): RedFlagCategory | null {
  const text = normalise(message);
  if (!text) return null;

  const words = text.split(" ").filter(Boolean).length;
  const personNow = PERSON_NOW.test(text) || (words <= 3 && !TOPIC_QUESTION.test(text));
  const pastOrPrevention = HISTORY_OR_PREVENTION.test(text) && !ACUTE.test(text);
  const ordinaryBleeding = ORDINARY_BLEEDING.test(text);

  const matches = (rule: Rule) => rule.patterns.some((p) => p.test(text));

  // 1. Always: self-harm, an overdose, poisoning or swallowed object that has happened.
  for (const rule of RULES) {
    if (!rule.personNow && matches(rule)) return rule.category;
  }
  // 2. Always: bleeding in pregnancy, anywhere in the message (gums, nose, periods excluded).
  if (PREGNANCY.test(text) && BLEEDING_WORDS.test(text) && !ordinaryBleeding) return "pregnancy_bleeding";
  // 3. About a person now, and not history or prevention.
  if (!personNow || pastOrPrevention) return null;
  for (const rule of RULES) {
    if (!rule.personNow) continue;
    if ((rule.category === "bleeding" || rule.category === "internal_bleeding") && ordinaryBleeding) continue;
    if (matches(rule)) return rule.category;
  }
  return null;
}

const OPENING: Record<RedFlagCategory, string> = {
  self_harm: "I'm really sorry you're going through this. You deserve support right now, and you don't have to face it alone.",
  overdose: "Taking too much of a medicine, swallowing poison, or a child swallowing something harmful needs urgent care. Keep the packet or bottle to show the doctors, and do not make the person vomit unless a doctor tells you to.",
  pregnancy_bleeding: "Bleeding during pregnancy needs to be checked by a doctor urgently.",
  chest_pain: "Chest pain, pressure or tightness can be a sign of a heart attack and needs urgent care.",
  stroke: "A drooping face, weakness in an arm or leg, or slurred speech can be signs of a stroke. Note the time the symptoms started.",
  breathing: "Severe difficulty breathing, or swelling of the throat, tongue or lips, needs urgent care.",
  collapse:
    "Someone who has collapsed, is not breathing normally, is unconscious or is having a seizure needs urgent help. If they are not breathing, start CPR if you know how: push hard and fast in the centre of the chest.",
  bleeding: "Heavy bleeding needs urgent care. If it is from a wound, press firmly on it with a clean cloth while you wait.",
  internal_bleeding: "Vomiting or coughing up blood needs urgent care. Keep the person sitting up, and do not give food or drink.",
};

/** The fixed reply for a red flag. No model writes any part of it. */
export function emergencyReply(category: RedFlagCategory): string {
  const lines = [OPENING[category], ""];
  if (category === "self_harm") {
    lines.push(
      "- Call Tele-MANAS on 14416 (free, 24x7, in many Indian languages) to talk to a trained counsellor.",
      "- If you or someone else is in immediate danger, call 112 now.",
      "- If you can, tell someone you trust how you are feeling and stay with them."
    );
  } else {
    lines.push(
      "- Call 112 (emergency) or 108 (ambulance) now.",
      "- Do not wait to see if it passes, and do not drive yourself.",
      "- If someone is with you, tell them what is happening."
    );
  }
  lines.push("", "I am an education assistant and cannot help safely with an emergency in chat. Please contact emergency services or a doctor now.");
  return lines.join("\n");
}
