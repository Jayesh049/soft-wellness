/** Indian states/UTs for All India Care Team, with OSM bounding boxes (W,S,E,N). */

export type IndiaState = {
  name: string;
  bbox: [number, number, number, number];
};

export const INDIA_STATES: IndiaState[] = [
  { name: "Andhra Pradesh", bbox: [76.75, 12.6, 84.75, 19.2] },
  { name: "Arunachal Pradesh", bbox: [91.55, 26.65, 97.42, 29.45] },
  { name: "Assam", bbox: [89.7, 24.13, 96.02, 27.97] },
  { name: "Bihar", bbox: [83.32, 24.28, 88.3, 27.52] },
  { name: "Chhattisgarh", bbox: [80.25, 17.78, 84.4, 24.1] },
  { name: "Goa", bbox: [73.68, 14.89, 74.35, 15.8] },
  { name: "Gujarat", bbox: [68.16, 20.12, 74.48, 24.71] },
  { name: "Haryana", bbox: [74.48, 27.65, 77.6, 30.93] },
  { name: "Himachal Pradesh", bbox: [75.57, 30.38, 79.05, 33.22] },
  { name: "Jharkhand", bbox: [83.32, 21.97, 87.98, 25.35] },
  { name: "Karnataka", bbox: [74.05, 11.59, 78.59, 18.45] },
  { name: "Kerala", bbox: [74.86, 8.27, 77.41, 12.8] },
  { name: "Madhya Pradesh", bbox: [74.03, 21.07, 82.81, 26.87] },
  { name: "Maharashtra", bbox: [72.65, 15.6, 80.9, 22.03] },
  { name: "Manipur", bbox: [93.03, 23.83, 94.78, 25.68] },
  { name: "Meghalaya", bbox: [89.82, 25.03, 92.8, 26.12] },
  { name: "Mizoram", bbox: [92.25, 21.94, 93.44, 24.52] },
  { name: "Nagaland", bbox: [93.33, 25.2, 95.25, 27.04] },
  { name: "Odisha", bbox: [81.39, 17.78, 87.53, 22.57] },
  { name: "Punjab", bbox: [73.88, 29.55, 76.94, 32.5] },
  { name: "Rajasthan", bbox: [69.48, 23.03, 78.27, 30.2] },
  { name: "Sikkim", bbox: [88.01, 27.08, 88.92, 28.13] },
  { name: "Tamil Nadu", bbox: [76.23, 8.07, 80.35, 13.58] },
  { name: "Telangana", bbox: [77.27, 15.83, 81.78, 19.92] },
  { name: "Tripura", bbox: [91.15, 22.95, 92.33, 24.53] },
  { name: "Uttar Pradesh", bbox: [77.08, 23.87, 84.63, 30.41] },
  { name: "Uttarakhand", bbox: [77.57, 28.71, 81.03, 31.45] },
  { name: "West Bengal", bbox: [85.82, 21.45, 89.89, 27.22] },
  { name: "Delhi", bbox: [76.84, 28.4, 77.35, 28.88] },
  { name: "Chandigarh", bbox: [76.72, 30.66, 76.84, 30.76] },
  { name: "Puducherry", bbox: [79.75, 11.9, 79.87, 12.03] },
  { name: "Jammu and Kashmir", bbox: [73.55, 32.28, 79.77, 35.17] },
  { name: "Ladakh", bbox: [75.95, 32.3, 80.05, 36.05] },
  { name: "Andaman and Nicobar Islands", bbox: [92.2, 6.75, 94.0, 13.55] },
  { name: "Dadra and Nagar Haveli and Daman and Diu", bbox: [72.85, 20.18, 73.2, 20.45] },
  { name: "Lakshadweep", bbox: [72.0, 8.2, 74.0, 12.5] },
];

export const STATE_NAMES = INDIA_STATES.map((s) => s.name);

export function stateByName(name: string) {
  const n = name.trim().toLowerCase();
  return INDIA_STATES.find((s) => s.name.toLowerCase() === n) || null;
}
