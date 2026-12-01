import { chromium } from "@playwright/test"
const BASE = "http://127.0.0.1:3175"
async function main() {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)) })
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" })
    console.log("login form fields:", await page.$$eval("input", (is) => is.map((i) => `${i.getAttribute("type")}:${i.getAttribute("name")}`)))
    await page.fill('input[name="email"]', "admin.audit@chome.cl")
    await page.fill('input[name="password"]', "chome2026")
    await page.click('button[type="submit"]')
    await page.waitForTimeout(8000)
    console.log("after login:", page.url())
    const err = await page.$$eval('[role="alert"], .text-\\[var\\(--color-danger-ink\\)\\]', (els) => els.map((e) => (e.textContent ?? "").trim().slice(0, 120)))
    console.log("alerts:", JSON.stringify(err))
  } finally { await browser.close() }
}
main()
