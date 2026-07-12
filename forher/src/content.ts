// ════════════════════════════════════════════════════════════════════
//  💖  EVERYTHING PERSONAL LIVES HERE  💖
//  Edit any text below — it's all in Hindi (Devanagari). Save and the
//  site updates instantly while `npm run dev` is running.
// ════════════════════════════════════════════════════════════════════
import manifestJson from "./photo-manifest.json";

export interface Photo {
  id: number;
  tile: string;
  full: string;
  color: [number, number, number];
  w: number;
  h: number;
}

export const photos = ((manifestJson as any).photos as Photo[]) ?? [];

export interface Reason {
  front: string;
  back: string;
}

export const content = {
  herName: "संगीता जी",
  // shown at the very end of the letter — change to your own name if you like
  yourSignoff: "— हमेशा तुम्हारा",

  hero: {
    kicker: "मेरी प्यारी · ",
    title: "तुम मेरी दुनिया हो",
    subtitle: "हमारी हर याद… एक ही आसमान के नीचे ✨",
    scrollHint: "नीचे आओ — चलें यादों के सफ़र पर ↓",
  },

  heart: {
    title: "सौ यादें, एक दिल",
    caption:
      "ये दिल हमारी हर तस्वीर से बना है — ठीक वैसे ही जैसे मेरा दिल तुमसे बना है। किसी भी तस्वीर पर छुओ ❤",
  },

  mosaic: {
    title: "एक चेहरा, हज़ार यादें",
    caption:
      "दूर से — तुम्हारी एक तस्वीर। पास से — हमारी सारी यादें, जो मिलकर 'तुम' बनती हैं।",
    targetIndex: 0, // which photo (0-based) the mosaic re-creates
    far: "दूर से देखो",
    near: "पास से देखो",
  },

  reel: {
    title: "हमारी कहानी — चलती-फिरती यादें",
    captions: [
      "हर पल, तुम्हारे साथ…",
      "ये लम्हे — हमेशा के लिए।",
      "तुम और मैं ❤",
      "मेरी सबसे प्यारी यादें।",
      "तुम्हारे साथ हर दिन, एक नई कहानी।",
    ],
  },

  letter: {
    title: "तुम्हारे नाम, एक खत",
    paragraphs: [
      "संगीता जी, जब से तुम मेरी ज़िंदगी में आई हो, हर दिन पहले से थोड़ा और ख़ूबसूरत हो गया है।",
      "तुम्हारी हँसी मेरी सबसे पसंदीदा आवाज़ है, और तुम्हारा साथ — मेरी सबसे प्यारी जगह।",
      "ये छोटी-सी दुनिया मैंने सिर्फ़ तुम्हारे लिए बनाई है — हमारी हर तस्वीर, हर याद, और हर वो वजह जो तुम्हें मेरा बनाती है।",
      "वादा है — हर आने वाले कल में तुम्हें आज से भी ज़्यादा चाहूँगा।",
    ],
  },

  reasons: {
    title: "कुछ वजहें — क्यों मैं तुमसे प्यार करता हूँ",
    cards: [
      { front: "तुम्हारी मुस्कान", back: "जो पल भर में मेरी हर थकान मिटा देती है।" },
      { front: "तुम्हारा दिल", back: "इतना बड़ा और नेक, कि उसमें सबके लिए जगह है।" },
      { front: "तुम्हारा साथ", back: "जिसमें दुनिया की हर मुश्किल आसान लगती है।" },
      { front: "तुम्हारी आँखें", back: "जिनमें मुझे अपना पूरा कल नज़र आता है।" },
      { front: "तुम्हारी बातें", back: "जो रात की सबसे ख़ूबसूरत आवाज़ हैं।" },
      { front: "बस… तुम", back: "क्योंकि तुम्हारे जैसा इस दुनिया में कोई और है ही नहीं।" },
    ] as Reason[],
  },

  countdown: {
    enabled: true,
    title: "हमारे साथ का सफ़र",
    // ⬇️ EDIT to the day you two got together (YYYY-MM-DD)
    togetherSince: "2023-02-14",
    togetherLabel: "दिन, जो हमने साथ बिताए",
    // optional upcoming special day — set to a date string to show, or null to hide
    specialDate: null as string | null, // e.g. "2026-12-01"
    specialLabel: "हमारे ख़ास दिन में बाक़ी",
  },

  surprise: {
    button: "एक आख़िरी सरप्राइज़ है… यहाँ छुओ 💝",
    lines: [
      "संगीता जी,",
      "तुम मेरी मंज़िल भी हो, और मेरा रास्ता भी।",
      "हमेशा के लिए — बस तुम और मैं। ❤",
      "I love you, हमेशा।",
    ],
  },

  music: {
    // drop a soft song at:  forher/public/audio/music.mp3
    file: "audio/music.mp3",
  },
};

export type Content = typeof content;
