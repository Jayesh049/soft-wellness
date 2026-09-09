/**
 * Feed CareHospital from Google Places Nearby Search across India hubs.
 * Run: npm run hospitals:google-feed
 * Requires GOOGLE_MAPS_API_KEY. Then: npm run db:seed-hospitals (curated wins).
 */
import "./load-env-override.mjs";
import { HospitalOwnership, HospitalSource } from "@prisma/client";
import { prisma } from "../src/lib/prisma.js";
import { contactsFor } from "./hospital-contacts.js";
import {
  INDIA_FEED_HUBS,
  fetchGoogleHospitalsAround,
  hasGoogleMapsKey,
  sleep,
  type GoogleHospitalHit,
} from "../src/care/googlePlacesHospitals.js";

const RADIUS_KM = 25;
const PER_HUB = 20;
const DELAY_MS = 350;

async function upsertHit(h: GoogleHospitalHit) {
  const contacts = contactsFor(h.name, h.city);
  const existing = await prisma.careHospital.findUnique({
    where: { name_city_state: { name: h.name, city: h.city, state: h.state } },
  });
  if (existing?.source === HospitalSource.CURATED) return "skip-curated";
  await prisma.careHospital.upsert({
    where: { name_city_state: { name: h.name, city: h.city, state: h.state } },
    create: {
      name: h.name,
      city: h.city,
      state: h.state,
      lat: h.lat,
      lng: h.lng,
      ownership: HospitalOwnership.PRIVATE,
      specialties: h.specialties,
      organs: h.organs,
      reception: contacts.reception,
      phone: contacts.phone,
      email: contacts.email,
      source: HospitalSource.GOOGLE,
    },
    update: {
      lat: h.lat,
      lng: h.lng,
      specialties: h.specialties,
      organs: h.organs,
      source: HospitalSource.GOOGLE,
    },
  });
  return "upserted";
}

async function main() {
  if (!hasGoogleMapsKey()) {
    process.stderr.write(
      "[hospitals:google-feed] Missing GOOGLE_MAPS_API_KEY.\n" +
        "Get a key: https://console.cloud.google.com/google/maps-apis/start\n" +
        "Enable Places API, then set GOOGLE_MAPS_API_KEY in .env\n"
    );
    process.exitCode = 1;
    return;
  }

  process.stdout.write(`[hospitals:google-feed] ${INDIA_FEED_HUBS.length} hubs × ~${PER_HUB} hospitals…\n`);
  let upserted = 0;
  let skipped = 0;
  const seen = new Set<string>();

  for (const hub of INDIA_FEED_HUBS) {
    process.stdout.write(`[hospitals:google-feed] ${hub.city}, ${hub.state}…\n`);
    let hits: GoogleHospitalHit[] = [];
    try {
      hits = await fetchGoogleHospitalsAround(hub.lat, hub.lng, RADIUS_KM, PER_HUB, hub.state);
    } catch (e) {
      process.stderr.write(`[hospitals:google-feed] hub error ${hub.city}: ${(e as Error)?.message || e}\n`);
    }
    for (const h of hits) {
      h.city = h.city || hub.city;
      h.state = hub.state;
      const key = `${h.name.toLowerCase()}|${h.city.toLowerCase()}|${h.state.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const r = await upsertHit(h);
        if (r === "upserted") upserted++;
        else skipped++;
      } catch (e) {
        process.stderr.write(`[hospitals:google-feed] upsert fail ${h.name}: ${(e as Error)?.message || e}\n`);
      }
    }
    await sleep(DELAY_MS);
  }

  process.stdout.write(`[hospitals:google-feed] ✓ upserted ${upserted}, skipped curated ${skipped}\n`);
  process.stdout.write(`[hospitals:google-feed] Next: npm run db:seed-hospitals && npm run db:train-doctors\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`[hospitals:google-feed] ERROR: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
