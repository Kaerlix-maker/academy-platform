import { expect, test, type Page } from "@playwright/test";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const haveAccounts = Boolean(T.email && T.password && S.email && S.password);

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

// datetime-local value, in Algeria time (UTC+1), `minutes` from now
function algiersLocal(minutes: number) {
  return new Date(Date.now() + minutes * 60_000 + 3600_000).toISOString().slice(0, 16);
}

test("teacher schedules a live lesson; only the enrolled student sees its link", async ({ page }) => {
  test.skip(!haveAccounts, "set E2E_* test account variables");
  const stamp = Date.now();
  const className = `قسم المباشر ${stamp}`;
  const title = `حصة مباشرة ${stamp}`;
  const url = `https://meet.jit.si/YahiaE2E${stamp}`;

  // --- teacher: class + session
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  await expect(card).toBeVisible();
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await expect(page.getByText("لا حصص قادمة")).toBeVisible();

  await page.getByText("حصة مباشرة جديدة").click();
  await page.fill("#live-title", title);
  await page.fill("#live-startsAt", algiersLocal(5));
  await page.fill("#live-meetingUrl", "https://evil.example/meet");
  await page.getByRole("button", { name: "أضف الحصة" }).click();
  await expect(page.locator("#live-meetingUrl-err")).toContainText("Google Meet");

  await page.fill("#live-meetingUrl", url);
  await page.getByRole("button", { name: "أضف الحصة" }).click();
  await expect(page.locator("p[role=status]")).toContainText("أُضيفت الحصة");
  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row.getByText("الآن")).toBeVisible(); // starts within 15 minutes
  await expect(row.getByRole("link", { name: "ادخل الحصة" })).toHaveAttribute("href", url);
  const ids = await page.locator("[id]").evaluateAll((els) => els.map((e) => e.id));
  expect(new Set(ids).size).toBe(ids.length);
  await logout(page);

  // --- student: before joining there is nothing; after joining the link shows
  await login(page, S);
  await expect(page.getByText(title)).toHaveCount(0);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  const srow = page.locator("li", { hasText: title });
  await expect(srow.getByRole("link", { name: "ادخل الحصة" })).toHaveAttribute("href", url);
  await expect(srow.getByRole("link", { name: "ادخل الحصة" })).toHaveAttribute("rel", /noopener/);
  await expect(srow.getByRole("button", { name: "حذف" })).toHaveCount(0);
  // the unified schedule shows it under "today" with a join button
  await page.getByRole("link", { name: "جدولي" }).last().click();
  await page.waitForURL(/\/student\/schedule$/);
  const today = page.locator("section", { has: page.getByRole("heading", { name: "اليوم" }) });
  await expect(today.locator("li", { hasText: title }).getByRole("link", { name: /ادخل/ })).toHaveAttribute("href", url);
  await logout(page);

  // --- teacher deletes it
  await login(page, T);
  await page.locator("li", { hasText: className }).getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.locator("li", { hasText: title }).getByRole("button", { name: "حذف" }).click();
  await page.getByRole("button", { name: "نعم، احذفها" }).click();
  await expect(page.locator("li", { hasText: title })).toHaveCount(0);
});
