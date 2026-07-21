import type { FoodGroup } from "./nutrition-kb";

export type FoodImage = {
  url: string;
  attributionUrl: string;
  attribution: string;
};

type ImageRecord = FoodImage & { pattern: RegExp };

const pexels = (id: number, description: string): FoodImage => ({
  url: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=320`,
  attributionUrl: `https://www.pexels.com/photo/${id}/`,
  attribution: `${description} photo on Pexels`
});

const SPECIFIC_IMAGES: ImageRecord[] = [
  { pattern: /spinach|leafy|greens|palak/i, ...pexels(2325843, "Leafy greens") },
  { pattern: /turmeric|haldi/i, ...pexels(4198023, "Turmeric and spices") },
  { pattern: /citrus|orange|lemon|amla/i, ...pexels(1132047, "Fresh fruit") },
  { pattern: /pomegranate/i, ...pexels(806457, "Fresh fruit") },
  { pattern: /nuts|almond|walnut|seeds|flax|chia/i, ...pexels(1295572, "Nuts and seeds") },
  { pattern: /milk|curd|paneer|dairy/i, ...pexels(248412, "Milk") },
  { pattern: /fish|salmon|sardine/i, ...pexels(3296279, "Fish") },
  { pattern: /egg/i, ...pexels(6294247, "Eggs") },
  { pattern: /water|coconut water/i, ...pexels(327090, "Water") },
  { pattern: /tea/i, ...pexels(1417945, "Tea") },
  { pattern: /berries|jamun/i, ...pexels(70862, "Berries") },
  { pattern: /apple/i, ...pexels(1510392, "Apple") },
  { pattern: /banana/i, ...pexels(1093038, "Banana") },
  { pattern: /oats|whole grain|barley|millet|ragi/i, ...pexels(543730, "Whole grains") },
  { pattern: /beans|legumes|pulses|moong|dal/i, ...pexels(958545, "Indian meal") }
];

const GROUP_IMAGES: Record<FoodGroup, FoodImage> = {
  fruit: pexels(1132047, "Fresh fruit"),
  vegetable: pexels(1640777, "Fresh vegetables"),
  grain: pexels(543730, "Whole-grain meal"),
  protein: pexels(958545, "Protein-rich meal"),
  drink: pexels(327090, "Healthy drink"),
  herb: pexels(606540, "Fresh herbs")
};

export function foodImage(name: string, group: FoodGroup): FoodImage {
  return SPECIFIC_IMAGES.find((image) => image.pattern.test(name)) ?? GROUP_IMAGES[group];
}
