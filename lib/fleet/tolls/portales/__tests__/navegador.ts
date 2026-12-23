import { existsSync } from "node:fs"
import { chromium } from "patchright"

/** El Chromium de Patchright (`npx patchright install chromium`) no viene con `npm ci`: sin él estas pruebas se omiten. */
export const conNavegador = existsSync(chromium.executablePath())
