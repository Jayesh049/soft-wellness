// Emoji, food group and meal role for every evidence bundle item, by keyword, with hand overrides.
"use strict";

const GO_EASY_FIRST = [
  [/\b(supplements?|pills|tablets|capsules|powders|tonics|remedies|antacids?|steroids|testosterone|products|extracts?|painkillers|laxatives|creatine|injections)\b/i, "💊", "herb"],
  [/\b(alcohol|beer|spirits)\b/i, "🍺", "drink"],
  [/\b(smoking|tobacco|bidi|smoke)\b/i, "🚭", "herb"],
  [/\b(tea|coffee|energy drinks)\b/i, "☕", "drink"],
  [/\b(cola|sugary drinks|soft drinks|juice)\b/i, "🥤", "drink"],
  [/\bsalt\b/i, "🧂", "herb"],
  [/\b(sugar|sweets|mithai)\b/i, "🍬", "grain"],
  [/\b(fried|vanaspati|ghee|butter|bakery|ultra-processed|processed|packaged)\b/i, "🍟", "protein"],
  [/\b(liquorice|mulethi)\b/i, "🌿", "herb"],
  [/\bbaking soda\b/i, "🧂", "herb"],
  [/\b(skipping|heavy meals|large, heavy)\b/i, "🍽️", "grain"],
  [/\burine\b/i, "🚽", "herb"],
  [/\bexercise\b/i, "🏋️", "herb"],
  [/\bovercooking\b/i, "🍳", "vegetable"],
  [/\b(raw, unwashed|street food)\b/i, "⚠️", "vegetable"],
  [/\bsudden big changes\b/i, "⚖️", "vegetable"]
];

const FOOD = [
  [/\b15 g of fast sugar\b/i, "🍬", "grain"],
  [/\bcoconut water\b/i, "🥥", "drink"],
  [/\b(buttermilk|chaas|lassi)\b/i, "🥛", "drink"],
  [/\blemon water\b/i, "🍋", "drink"],
  [/\bwater-rich\b/i, "🍉", "fruit"],
  [/\b(water|fluids|ors)\b/i, "💧", "drink"],
  [/\bsoups?\b/i, "🍲", "drink"],
  [/\bkhichdi\b/i, "🍲", "grain"],
  [/\b(milk|curd|paneer|cheese|dairy)\b/i, "🥛", "protein"],
  [/\beggs?\b/i, "🥚", "protein"],
  [/\begg yolk\b/i, "🥚", "protein"],
  [/\b(fish|sardine|mackerel|seafood)\b/i, "🐟", "protein"],
  [/\b(chicken|meat|liver)\b/i, "🍗", "protein"],
  [/\b(dals?|legumes|chana|rajma|moong|pulses|sprouts|soy|tofu)\b/i, "🫘", "protein"],
  [/\b(nuts|walnuts|almonds|peanuts)\b/i, "🥜", "protein"],
  [/\bseeds?\b/i, "🌱", "protein"],
  [/\b(ragi|millets?|grains?|oats|barley|roti|rice|poha|sooji|idli|wheat|jowar|bajra)\b/i, "🌾", "grain"],
  [/\b(leafy|greens|palak|spinach)\b/i, "🥬", "vegetable"],
  [/\btomato\b/i, "🍅", "vegetable"],
  [/\bpotato\b/i, "🥔", "vegetable"],
  [/\bmushrooms?\b/i, "🍄", "vegetable"],
  [/\b(carrot|orange and yellow vegetables)\b/i, "🥕", "vegetable"],
  [/\b(vegetables|cabbage|cauliflower|lauki|broccoli)\b/i, "🥦", "vegetable"],
  [/\bbanana\b/i, "🍌", "fruit"],
  [/\b(orange|mosambi|citrus)\b/i, "🍊", "fruit"],
  [/\b(amla|guava|lemon)\b/i, "🍋", "fruit"],
  [/\bpapaya\b/i, "🍈", "fruit"],
  [/\b(raisins|dried fruit)\b/i, "🍇", "fruit"],
  [/\bfruit\b/i, "🍎", "fruit"],
  [/\boils?\b/i, "🫒", "herb"],
  [/\bsalt\b/i, "🧂", "herb"],
  [/\bmeals?\b/i, "🍽️", "grain"]
];

function earliest(name, table) {
  let best = null;
  for (const [re, emoji, group] of table) {
    const m = re.exec(name);
    if (m && (best === null || m.index < best.index)) best = { index: m.index, emoji, group, re: String(re) };
  }
  return best;
}

function classify(name, side) {
  if (side === "goEasy") {
    for (const [re, emoji, group] of GO_EASY_FIRST) if (re.test(name)) return { emoji, group, re: String(re) };
  }
  const hit = earliest(name, FOOD);
  if (hit) return hit;
  return { emoji: "🍽️", group: "vegetable", re: "default" };
}

/** Meal role by the item's first food word (DESIGN 4.1), checked by hand through ROLE_OVERRIDE. */
function roleFor(name, cls) {
  if (/^15 g of fast sugar/i.test(name)) return "action";
  if (cls.group === "drink") return "drink";
  if (cls.emoji === "🥛" || cls.emoji === "🥚") return "breakfast";
  if (cls.group === "fruit" || cls.emoji === "🥜" || cls.emoji === "🌱") return "snack";
  if (cls.emoji === "🫒" || cls.emoji === "🧂") return "habit";
  return "main";
}

module.exports = { classify, roleFor };
