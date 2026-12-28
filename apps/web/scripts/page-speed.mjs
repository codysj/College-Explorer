/**
 * First-visit speed on a slow phone: node scripts/page-speed.mjs [http://localhost:3000]
 * Uses Lighthouse's mobile settings (150 ms round trips, 1.6 Mbps, CPU slowed 4x) and an empty cache.
 * Point it at a production build. The median of five visits is printed for each page.
 */
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:3000";
const PAGES = ["/", "/start", "/explore", "/schools/204796-ohio-state-university"];
const VISITS = 5;
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

const browser = await chromium.launch();
for (const path of PAGES) {
  const visits = [];
  for (let visit = 0; visit < VISITS; visit++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    let bytes = 0;
    cdp.on("Network.loadingFinished", ({ encodedDataLength }) => { bytes += encodedDataLength; });
    await page.addInitScript(() => {
      window.speed = { lcp: 0, cls: 0 };
      new PerformanceObserver((list) => { window.speed.lcp = list.getEntries().at(-1).startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.speed.cls += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    visits.push({ ...(await page.evaluate(() => window.speed)), kb: bytes / 1024 });
    await context.close();
  }
  const of = (key) => median(visits.map((visit) => visit[key]));
  console.log(`${path.padEnd(40)} LCP ${(of("lcp") / 1000).toFixed(1)} s   CLS ${of("cls").toFixed(3)}   ${Math.round(of("kb"))} KB`);
}
await browser.close();
