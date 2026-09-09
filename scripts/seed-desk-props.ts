/** Seed DeskPropPlan / DeskPropAsset and today's DailyDeskScene. */
import { ensureDailyDeskScene, ensureDeskPropCatalog, listDeskPropPlans } from "../src/desk-props/deskProps.js";

async function main() {
  await ensureDeskPropCatalog();
  const scene = await ensureDailyDeskScene();
  const plans = await listDeskPropPlans();
  console.log(
    JSON.stringify(
      {
        plans: plans.length,
        assets: plans.reduce((n, p) => n + p.assetCount, 0),
        scene: {
          dayKey: scene.dayKey,
          pen: scene.pen.src,
          plant: scene.plant.src,
          leaf: scene.leaf.src,
          nameplate: scene.nameplateLeaf.src,
          source: scene.source,
        },
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
