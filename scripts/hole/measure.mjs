// What Hole Island draws from the start spot of each map, at hole levels 1, 4, 8, 12 and 15.
//
//   npm run dev:noreload                      (in another shell)
//   node scripts/hole/measure.mjs [base] [maps] [extraQuery]
//   node scripts/hole/measure.mjs http://localhost:3000 city,toy '&quality=low'
//
// Per level: draw calls and thousands of triangles with the shadow pass, then the items drawn and their triangles
// in the camera pass. Set PLAYWRIGHT_MODULE when `playwright` is not installed in the repo. Frame times come from
// the game itself: `?bench=1`.
const { chromium } = (
  await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright')
).default;

const base = process.argv[2] || 'http://localhost:3000';
const maps = (process.argv[3] || 'city,toy,animal,construction').split(',');
const extra = process.argv[4] || '';

const browser = await chromium.launch({
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--mute-audio',
  ],
});
for (const map of maps) {
  const context = await browser.newContext({
    viewport: { width: 1080, height: 810 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 0; // no game loop: frames are drawn below
  });
  await page.goto(
    `${base}/games/hole/?mute=1&quality=high&seed=1&map=${map}&difficulty=medium${extra}`,
    { timeout: 300000 },
  );
  await page.waitForFunction(() => window.__hole?.sim, null, {
    timeout: 300000,
  });
  const result = await page.evaluate(() => {
    const { game, sim } = window.__hole;
    game.state = 'paused';
    // runs may start anywhere: measure from the map's own start
    const start = sim.map?.start ?? game.map.start;
    if (start) {
      sim.hole.x = start.x;
      sim.hole.z = start.z;
    }
    const info = game.renderer.info;
    info.autoReset = false; // count the shadow pass too
    let vertices = 0;
    for (const batch of game.instances.batches)
      vertices += batch.geometry.getAttribute('position').count;
    const out = { items: sim.world.n, batchVerts: vertices };
    for (const level of [1, 4, 8, 12, 15]) {
      sim.setLevel(level);
      sim.hole.diameter = sim.targetDiameter;
      sim.drainEvents();
      game.prev = { x: sim.hole.x, z: sim.hole.z, d: sim.hole.diameter };
      game.syncHole(1);
      game.rig.snap();
      game.updateRig(0);
      game.tick(0, true);
      info.reset();
      game.tick(0, true); // as a real frame: the shadow camera follows the view
      let items = 0;
      let triangles = 0;
      for (const batch of game.instances.batches) {
        items += batch._multiDrawCount;
        for (let i = 0; i < batch._multiDrawCount; i++)
          triangles += batch._multiDrawCounts[i] / 3;
      }
      out['L' + level] = {
        calls: info.render.drawCalls ?? info.render.calls,
        ktris: Math.round(info.render.triangles / 1000),
        mainItems: items,
        mainKtris: Math.round(triangles / 1000),
      };
    }
    return out;
  });
  console.log(map, JSON.stringify(result));
  await context.close();
}
await browser.close();
