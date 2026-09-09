Download hospitals into this folder, then import:

  npm run hospitals:download
  npm run db:import-hospitals

`hospitals:download` pulls OpenStreetMap amenity/healthcare=hospital points for India
(chunked Overpass tiles) into osm-india-hospitals.csv. Curated majors from
india-major.json are always written first so the CSV is never empty when Overpass
is slow or unreachable; successful Overpass tiles merge on top.

Preferred real-source feed (Google Places — organ-tagged):

  # Key: https://console.cloud.google.com/google/maps-apis/start
  # Set GOOGLE_MAPS_API_KEY in root .env, enable Places API
  npm run hospitals:google-feed
  npm run db:seed-hospitals
  npm run db:train-doctors

Or one-shot Google path: npm run hospitals:feed:google

Optional: drop an official NHP / data.gov.in CSV or JSON here with columns
name, city (or district), state, lat, lng, ownership — then re-run db:import-hospitals.

Curated majors still win on the same name + city + state after:

  npm run db:seed-hospitals

Hospital card photos (Wikimedia façades for majors) + brand logos:

  npm run hospitals:images

Or one-shot OSM path: npm run hospitals:feed
