/**
 * Seed CareHospital from data/hospitals/india-major.ts
 * Run: npm run db:seed-hospitals
 */
import "./load-env-override.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HospitalOwnership, HospitalSource } from "@prisma/client";
import { prisma } from "../src/lib/prisma.js";
import { INDIA_MAJOR_HOSPITALS } from "../data/hospitals/india-major.js";
import { contactsFor } from "./hospital-contacts.js";

function specList(spec: string, organs: string[]) {
  const extra: string[] = [];
  if (organs.includes("liver")) extra.push("Hepatology", "Gastroenterology");
  if (organs.includes("diabetes") || organs.includes("thyroid")) extra.push("Endocrinology");
  if (organs.includes("heart")) extra.push("Cardiology");
  if (organs.includes("kidney")) extra.push("Nephrology");
  if (organs.includes("reproductive")) extra.push("Urology", "Andrology", "Gynecology");
  if (organs.includes("lungs")) extra.push("Pulmonology");
  if (organs.includes("brain")) extra.push("Neurology");
  if (organs.includes("bone")) extra.push("Orthopedics");
  if (organs.includes("pancreas")) extra.push("Endocrinology", "Gastroenterology");
  if (organs.includes("blood")) extra.push("Hematology");
  if (organs.includes("immune")) extra.push("Immunology", "Rheumatology");
  return [...new Set([spec, ...extra])];
}

async function main() {
  const jsonPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/hospitals/india-major.json");
  fs.writeFileSync(jsonPath, `${JSON.stringify(INDIA_MAJOR_HOSPITALS, null, 2)}\n`);
  process.stdout.write(`[seed-hospitals] ${INDIA_MAJOR_HOSPITALS.length} curated hospitals…\n`);
  let upserted = 0;
  for (const h of INDIA_MAJOR_HOSPITALS) {
    const contacts = contactsFor(h.name, h.city);
    await prisma.careHospital.upsert({
      where: { name_city_state: { name: h.name, city: h.city, state: h.state } },
      create: {
        name: h.name,
        city: h.city,
        state: h.state,
        lat: h.lat,
        lng: h.lng,
        ownership: h.ownership === "GOVT" ? HospitalOwnership.GOVT : HospitalOwnership.PRIVATE,
        specialties: specList(h.spec, h.organs),
        organs: h.organs,
        reception: contacts.reception,
        phone: contacts.phone,
        email: contacts.email,
        source: HospitalSource.CURATED,
      },
      update: {
        lat: h.lat,
        lng: h.lng,
        ownership: h.ownership === "GOVT" ? HospitalOwnership.GOVT : HospitalOwnership.PRIVATE,
        specialties: specList(h.spec, h.organs),
        organs: h.organs,
        reception: contacts.reception,
        phone: contacts.phone,
        email: contacts.email,
        source: HospitalSource.CURATED,
      },
    });
    upserted++;
  }
  process.stdout.write(`[seed-hospitals] ✓ ${upserted} upserted\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`[seed-hospitals] ERROR: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
