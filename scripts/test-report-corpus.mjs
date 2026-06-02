import fs from "fs";
import path from "path";

const aggPath = path.join("data", "report", "corpus-organ-aggregate.json");
if (!fs.existsSync(aggPath)) {
  console.error("Missing", aggPath, "— run npm run train:report:download && npm run train:report:corpus");
  process.exit(1);
}

const agg = JSON.parse(fs.readFileSync(aggPath, "utf8"));
const minReports = Number(process.env.CORPUS_TEST_MIN_REPORTS ?? 50);

if (!agg.totalReports || agg.totalReports < minReports) {
  console.error(`FAIL totalReports ${agg.totalReports} < ${minReports}`);
  process.exit(1);
}

const requiredOrgans = ["liver", "kidney", "heart", "blood"];
let failed = 0;
for (const slug of requiredOrgans) {
  const o = agg.organs?.find((x) => x.organSlug === slug);
  if (!o?.reportCount) {
    console.error(`FAIL organ ${slug} has no reportCount`);
    failed++;
  } else if (!o.elements?.length) {
    console.error(`FAIL organ ${slug} has no element stats`);
    failed++;
  } else {
    console.log(`OK ${slug}: ${o.reportCount} reports, ${o.elements.length} elements`);
  }
}

if (failed) process.exit(1);
console.log(`\nCorpus OK: ${agg.totalReports} reports, ${agg.totalRows} rows`);
