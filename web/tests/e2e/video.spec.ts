import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

// Runs only where video storage is configured (VIDEO_E2E=1): locally against the
// S3 emulator, or on the live site once R2 is switched on.
const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const ready = process.env.VIDEO_E2E === "1" && Boolean(T.email && T.password && S.email && S.password);
const video = path.join(__dirname, "fixtures", "lesson.webm");

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.fill("#f-email", who.email);
  await page.fill("#f-password", who.password);
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(/\/(teacher|student)$/);
}
async function logout(page: Page) {
  await page.getByRole("button", { name: "خروج" }).last().click();
  await page.waitForURL(/\/login$/);
}

test("teacher uploads a video in parts (with a pause and resume); paid student watches it; strangers cannot", async ({ page, browser }) => {
  test.skip(!ready, "set VIDEO_E2E=1 and E2E_* accounts");
  test.setTimeout(180_000);
  const stamp = Date.now();
  const className = `قسم الفيديو ${stamp}`;
  const lessonTitle = `درس الفيديو ${stamp}`;

  // --- teacher: class + published lesson
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  await expect(card).toBeVisible();
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.fill("#f-title", lessonTitle);
  await page.getByRole("button", { name: "أنشئ الدرس" }).click();
  await page.waitForURL(/\/teacher\/lessons\//);
  const lessonUrl = page.url();
  await page.getByLabel(/منشور للطلاب/).check();
  await page.getByRole("button", { name: "احفظ الدرس" }).click();
  await expect(page.locator("p[role=status]").first()).toContainText("منشور للطلاب");

  // --- upload, pause after the first part, resume by picking the same file
  await page.fill("#video-title", "شرح الدرس");
  let parts = 0;
  page.on("requestfinished", (r) => { if (r.method() === "PUT" && r.url().includes("partNumber=")) parts++; });
  // slow connection: part 2 hangs, so part 1 finishes and we pause during part 2
  await page.route(/partNumber=2/, async (route) => { await new Promise((r) => setTimeout(r, 8000)); await route.continue().catch(() => {}); });
  await page.getByLabel("ملف الفيديو").setInputFiles(video);
  await expect(page.getByRole("progressbar", { name: "تقدّم الرفع" })).toBeVisible();
  await expect.poll(() => parts, { timeout: 30_000 }).toBe(1);
  await page.getByRole("button", { name: "أوقف مؤقتًا" }).click();
  await page.unroute(/partNumber=2/);
  await expect(page.locator("p[role=alert]")).toContainText("أوقفت الرفع");
  await page.reload(); // the saved progress survives a reload
  await expect(page.getByText(/رفع غير مكتمل: lesson.webm/)).toBeVisible();
  await page.getByLabel("ملف الفيديو").setInputFiles(video);
  await expect(page.locator("p[role=status]", { hasText: "رُفع الفيديو" })).toBeVisible({ timeout: 60_000 });
  expect(parts).toBe(2); // 7.8 MB in 5 MB parts: the finished part was not sent twice
  await expect(page.getByText("استعملت")).toHaveCount(0); // quotas stay behind the scenes
  await logout(page);

  // --- student joins and watches (the video really plays)
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.getByRole("link", { name: new RegExp(lessonTitle) }).click();
  const player = page.locator("video");
  await expect(player).toHaveCount(1);
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => Math.round(v.duration)), { timeout: 30_000 }).toBe(4);
  await player.evaluate((v: HTMLVideoElement) => { v.muted = true; v.currentTime = 2; return v.play(); }); // seeking works
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(2);
  // watermark on our own player too; no way around it via picture-in-picture or native fullscreen
  await expect(page.getByTestId("watermark")).toContainText(/ · [0-9A-F]{8}$/);
  await expect(player).toHaveAttribute("disablepictureinpicture", "");
  await expect(player).toHaveAttribute("controlslist", /nofullscreen/);
  const src = await player.getAttribute("src");

  // --- a logged-out visitor with the same link gets nothing
  const stranger = await browser.newContext();
  const res = await (await stranger.newPage()).goto(new URL(src!, page.url()).toString());
  expect(res?.url()).toContain("/login");
  await stranger.close();
  await logout(page);

  // --- teacher deletes it
  await login(page, T);
  await page.goto(lessonUrl);
  await page.getByRole("button", { name: "حذف الفيديو" }).click();
  await page.getByRole("button", { name: "نعم، احذف الفيديو" }).click();
  await expect(page.locator("video")).toHaveCount(0);
});
