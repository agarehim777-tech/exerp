#!/usr/bin/env bash
set -euo pipefail

# Hosted runners usually have the native libraries. Don't refresh unrelated
# apt repositories unless the pinned browser actually fails to launch.
probe() {
  node --input-type=module -e '
    import { chromium } from "@playwright/test";
    const browser = await chromium.launch();
    await browser.close();
  '
}
npx playwright install chromium
if ! probe; then
  npx playwright install-deps chromium
  probe
fi
