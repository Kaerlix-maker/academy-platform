import { expect, test, type Page } from "@playwright/test";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const P = { email: process.env.E2E_PARENT_EMAIL!, password: process.env.E2E_PARENT_PASSWORD! };
const ready = Boolean(T.email && T.password && S.email && S.password && P.email && P.password);

async function login(page: Page, who: { email: string; password: string }, landing = /\/(teacher|student|parent)$/) {
  await page.goto("/login");
  await page.fill("#f-email", who.email);
  await page.fill("#f-password", who.password);
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(landing);
}
async function logout(page: Page) {
  await page.getByRole("button", { name: "خروج" }).last().click();
  await page.waitForURL(/\/login$/);
}
const algiersLocal = (minutes: number) => new Date(Date.now() + minutes * 60_000 + 3600_000).toISOString().slice(0, 16);

test("parent links with the student's code and follows lessons, live attendance and payment; strangers cannot", async ({ page }) => {
  test.skip(!ready, "set E2E_PARENT_* (a confirmed parent account) and the other E2E_* accounts");
  test.setTimeout(150_000);
  const stamp = Date.now();
  const className = `قسم الوليّ ${stamp}`;
  const lesson = `درس الوليّ ${stamp}`;
  const session = `حصة الوليّ ${stamp}`;

  // --- teacher: class, one published lesson, a live session starting now
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.fill("#f-title", lesson);
  await page.getByRole("button", { name: "أنشئ الدرس" }).click();
  await page.waitForURL(/\/teacher\/lessons\//);
  await page.getByLabel(/منشور للطلاب/).check();
  await page.getByRole("button", { name: "احفظ الدرس" }).click();
  await expect(page.locator("p[role=status]").first()).toContainText("منشور");
  await page.getByRole("link", { name: className }).click();
  await page.getByText("حصة مباشرة جديدة").click();
  await page.fill("#live-title", session);
  await page.fill("#live-startsAt", algiersLocal(-5));
  await page.fill("#live-meetingUrl", `https://meet.jit.si/YahiaParent${stamp}`);
  await page.getByRole("button", { name: "أضف الحصة" }).click();
  await expect(page.locator("p[role=status]", { hasText: "أُضيفت الحصة" })).toBeVisible();
  await logout(page);

  // --- student: joins, opens the lesson, joins the live session (attendance), creates a parent code
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.waitForURL(/\/student\/classes\//);
  const classUrl = page.url();
  const join = page.locator("li", { hasText: session }).getByRole("link", { name: /ادخل/ });
  await expect(join).toHaveAttribute("href", /^\/live\//); // goes through the platform, not straight to the meeting
  const requested: string[] = [];
  page.context().on("request", (r) => requested.push(r.url()));
  const [meeting] = await Promise.all([page.waitForEvent("popup"), join.click()]);
  // the platform records attendance, then forwards the browser to the meeting
  await expect.poll(() => requested.some((u) => u.includes(`meet.jit.si/YahiaParent${stamp}`)), { timeout: 20_000 }).toBe(true);
  await meeting.close();
  await page.goto(classUrl);
  await page.getByRole("link", { name: new RegExp(lesson) }).click();
  await page.waitForURL(/\/student\/lessons\//);
  await page.goto("/student");
  await page.getByRole("button", { name: "أنشئ رمزًا لوليّي" }).click();
  const parentCode = (await page.getByTestId("parent-code").textContent())!.trim();
  expect(parentCode).toMatch(/^P[A-Z0-9]{9}$/);
  await logout(page);

  // --- parent: wrong code refused, right code links, report shows the activity
  await login(page, P, /\/parent$/);
  await page.fill("#child-code", "PWRONGCOD1");
  await page.getByRole("button", { name: "تابِع ابني" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("غير صحيح");
  await page.fill("#child-code", parentCode.toLowerCase());
  await page.getByRole("button", { name: "تابِع ابني" }).click();
  await expect(page.locator("p[role=status]")).toContainText("تمّ الربط");
  const report = page.locator("li", { hasText: className });
  await expect(report).toBeVisible();
  await expect(report).toContainText("1 من 1 (100%)"); // lessons opened
  await expect(report.getByText(/الحضور المباشر/)).toBeVisible();
  await expect(report).toContainText("1 من 1"); // live attendance
  await expect(report).toContainText("غير مدفوع");
  // a parent cannot open the student's pages
  await page.goto(classUrl);
  await expect(page).not.toHaveURL(/\/student\/classes\//);
  await page.goto("/parent");
  await page.getByRole("button", { name: "إيقاف المتابعة" }).first().click();
  await page.getByRole("button", { name: "نعم، أوقف المتابعة" }).click();
  await expect(page.locator("li", { hasText: className })).toHaveCount(0);
});
