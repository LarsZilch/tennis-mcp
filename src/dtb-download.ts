import fs from "node:fs/promises";
import { chromium } from "playwright";
import { config } from "./config.js";

export async function refreshMembersFromDtb(input: { headless?: boolean }) {
  const missing = [
    !config.dtbUsername ? "DTB_USERNAME" : undefined,
    !config.dtbPassword ? "DTB_PASSWORD" : undefined,
    !config.dtbMembersUrl ? "DTB_MEMBERS_URL" : undefined,
  ].filter(Boolean);

  if (missing.length > 0) {
    return {
      ok: false,
      message: `DTB-Refresh ist nicht konfiguriert. Bitte ${missing.join(", ")} in .env setzen.`,
    };
  }

  await fs.mkdir(config.downloadDir, { recursive: true });

  const browser = await chromium.launch({ headless: input.headless ?? true });
  try {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    await page.goto(config.dtbLoginUrl, { waitUntil: "domcontentloaded" });

    const usernameLocator = page
      .locator('input[name="username"], input[name="user"], input[type="email"], input[autocomplete="username"]')
      .first();
    const passwordLocator = page.locator('input[type="password"]').first();

    if ((await usernameLocator.count()) === 0 || (await passwordLocator.count()) === 0) {
      return {
        ok: false,
        message:
          "Login-Seite wurde geöffnet, aber Benutzername-/Passwort-Felder konnten nicht eindeutig erkannt werden. Bitte Selektoren in src/dtb-download.ts ergänzen.",
      };
    }

    await usernameLocator.fill(config.dtbUsername ?? "");
    await passwordLocator.fill(config.dtbPassword ?? "");

    return {
      ok: false,
      message:
        "Login-Felder wurden erkannt. Der automatische Submit/Download ist absichtlich noch deaktiviert, bis konkrete Portal-Selektoren ergänzt wurden.",
    };
  } finally {
    await browser.close();
  }
}
