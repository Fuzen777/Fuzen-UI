import { expect, test } from "@playwright/test";

for (const renderer of ["react", "vanilla"] as const) {
  test(`What's New full changelog scrolls to the last entry (${renderer})`, async ({ page }) => {
    await page.goto(`/tests/browser/scroll-harness.html?renderer=${renderer}`);

    const modalBody = page.locator(".fui-modal-body");
    const lastTrigger = page.locator(".fui-acc-trigger", { hasText: "v0.1.0" });

    await expect(modalBody).toBeVisible();
    await expect(lastTrigger).toBeAttached();

    const metricsBefore = await modalBody.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
    }));

    expect(metricsBefore.scrollHeight).toBeGreaterThan(metricsBefore.clientHeight);

    // Move pointer inside the scrollable body and scroll down with the mouse wheel.
    const box = await modalBody.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(0, 600);

    await expect
      .poll(() => modalBody.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);

    // Focus the modal body / accordion trigger and press End to reach the final release.
    await page.locator(".fui-acc-trigger").first().focus();
    await page.keyboard.press("End");

    // Fallback check: End in some browsers scrolls the nearest scrollable ancestor; verify last entry is reachable via wheel/PageDown too.
    await expect
      .poll(async () => {
        const afterEnd = await modalBody.evaluate((el) => ({
          scrollTop: el.scrollTop,
          maxScroll: el.scrollHeight - el.clientHeight,
        }));
        if (afterEnd.scrollTop >= afterEnd.maxScroll - 4) return true;
        await page.keyboard.press("PageDown");
        await page.mouse.wheel(0, 4000);
        const afterMore = await modalBody.evaluate((el) => ({
          scrollTop: el.scrollTop,
          maxScroll: el.scrollHeight - el.clientHeight,
        }));
        return afterMore.scrollTop >= afterMore.maxScroll - 4;
      })
      .toBe(true);

    await expect(lastTrigger).toBeInViewport();

    // Open the last release and verify its last entry can also be scrolled into view.
    await lastTrigger.click();
    const lastEntry = page.getByText("Fix 0.1.0", { exact: true });
    await page.mouse.wheel(0, 1000);
    await expect(lastEntry).toBeInViewport();
  });
}
