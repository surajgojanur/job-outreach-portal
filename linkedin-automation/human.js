// Irregular pacing: varied waits, some scrolling, and an occasional longer break.
const rand = (a, b) => a + Math.random() * (b - a);

async function pause(page, seconds) {
  await page.waitForTimeout(seconds * rand(0.8, 1.8) * 1000);
  for (let i = 0, n = Math.floor(rand(0, 4)); i < n; i++) {
    await page.mouse.wheel(0, rand(150, 600));
    await page.waitForTimeout(rand(400, 1500));
  }
  if (Math.random() < 0.08) await page.waitForTimeout(rand(20, 45) * 1000);
}

module.exports = { pause };
