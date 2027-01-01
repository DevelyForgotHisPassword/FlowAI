import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => console.error(e));
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(process.argv[2] || "http://localhost:5173");
  await page.waitForSelector(".chart, form");
  if (process.env.TEST_OWNER) {
    await page.fill("[type=password]", process.env.TEST_OWNER);
    await click("Sign in");
  } else if (await page.getByText("Explore demo").isVisible())
    await click("Explore demo");
  await page.waitForSelector(".chart");
  await click("New automation");
  const name = "Smoke " + Date.now();
  await page.fill('[aria-label="Flow name"]', name);
  await page.waitForSelector(".step");
  const node = page.locator(".step").first();
  await page.waitForTimeout(250);
  const start = await node.boundingBox();
  await page.mouse.move(start.x + 40, start.y + 30);
  await page.mouse.down();
  await page.mouse.move(start.x + 95, start.y + 50, { steps: 8 });
  await page.mouse.up();
  assert((await node.boundingBox()).x > start.x + 20);
  await click("Undo");
  await page.waitForTimeout(150);
  assert(Math.abs((await node.boundingBox()).x - start.x) < 2);
  await page.fill("textarea", "offer");
  await click("Simulate");
  await page.getByText("No match").waitFor();
  await page.fill('[placeholder="Mock text"]', "OFFER");
  assert.equal(await page.locator("aside article").count(), 4);
  await click("Save");
  await page.getByText(name).waitFor();
  await page.waitForSelector(".chart");
  await page.setViewportSize({ width: 375, height: 810 });
  assert(await page.evaluate(() => document.body.scrollWidth <= 375));
  await click("Menu");
  await click("Automations");
  await page.locator("[title=Duplicate]").first().click();
  await click("Save");
  await page.getByText(name + " copy").waitFor();
  console.log("UI passed");
} finally {
  await browser.close();
}
