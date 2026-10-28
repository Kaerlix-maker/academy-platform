import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const A = { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! };
const ready = Boolean(T.email && S.email && A.email && T.password && S.password && A.password);

async function login(page: Page, who: { email: string; password: string }, landing: RegExp) {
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

test("student pays by BaridiMob, admin rejects then confirms, teacher sees earnings, admin pays the teacher", async ({ page }) => {
  test.skip(!ready, "set E2E_* teacher, student and admin variables");
  const stamp = Date.now();
  const className = `قسم الدفع ${stamp}`;
  const receipt = path.join(__dirname, "fixtures", "solution.png");

  // admin: payment details must exist
  await login(page, A, /\/admin$/);
  await page.getByRole("link", { name: "الإعدادات" }).click();
  await page.fill("#f-rip", "0079 9999 0000 1234 5678");
  await page.fill("#f-name", "Yahia Academy (test)");
  await page.getByRole("button", { name: "احفظ الإعدادات" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("حُفظت الإعدادات.");
  await logout(page);

  // teacher: a class at 1500 DZD
  await login(page, T, /\/teacher$/);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1500");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await page.getByRole("link", { name: "مداخيلي" }).click();
  await page.waitForURL(/\/teacher\/earnings$/);
  await expect(page.locator("dd").first()).toBeVisible();
  const before = Number((await page.locator("dd").first().textContent())!.replace(/[^\d]/g, "")) || 0;
  await logout(page);

  // student: join, pay with a receipt
  await login(page, S, /\/student$/);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.waitForURL(/\/student\/classes\//);
  const classUrl = page.url();
  await expect(page.getByTestId("rip")).toHaveText("0079 9999 0000 1234 5678");
  await page.getByRole("button", { name: "أرسل الدفعة للمراجعة" }).click();
  await expect(page.locator("#pay-reference-err")).toBeVisible();
  await page.fill("#pay-reference", `BM-${stamp}`);
  await page.getByLabel("صورة الإيصال").setInputFiles(receipt);
  await page.getByRole("button", { name: "أرسل الدفعة للمراجعة" }).click();
  await expect(page.locator("p[role=status]")).toContainText("وصلت دفعتك", { timeout: 20_000 });
  await page.reload();
  await expect(page.getByText("قيد المراجعة").first()).toBeVisible();
  await logout(page);

  // admin: reject with a reason
  await login(page, A, /\/admin$/);
  let item = page.locator("li", { hasText: `BM-${stamp}` });
  await expect(item.getByRole("img")).toBeVisible();
  await item.getByRole("button", { name: "رفض…" }).click();
  await item.getByRole("button", { name: "ارفض الدفعة" }).click();
  await expect(item.getByText("اكتب سبب الرفض")).toBeVisible();
  await item.locator("input[name=reason]").fill("رقم العملية غير موجود في الحساب");
  await item.getByRole("button", { name: "ارفض الدفعة" }).click();
  await expect(item.locator("p[role=status]")).toContainText("رُفضت");
  await logout(page);

  // student: sees the reason, pays again
  await login(page, S, /\/student$/);
  await page.goto(classUrl);
  await expect(page.getByText("رقم العملية غير موجود في الحساب")).toBeVisible();
  await page.fill("#pay-reference", `BM2-${stamp}`);
  await page.getByLabel("صورة الإيصال").setInputFiles(receipt);
  await page.getByRole("button", { name: "أرسل الدفعة للمراجعة" }).click();
  await expect(page.locator("p[role=status]")).toContainText("وصلت دفعتك", { timeout: 20_000 });
  await logout(page);

  // admin: confirm
  await login(page, A, /\/admin$/);
  item = page.locator("li", { hasText: `BM2-${stamp}` });
  await item.getByRole("button", { name: "أكِّد الدفعة" }).click();
  await expect(item.locator("p[role=status]")).toHaveText("أُكِّدت الدفعة.");
  await logout(page);

  // student: confirmed
  await login(page, S, /\/student$/);
  await page.goto(classUrl);
  await expect(page.getByText(/: مؤكَّد/)).toBeVisible();
  await logout(page);

  // teacher: earned 1000 more (1500 - 500 platform fee)
  await login(page, T, /\/teacher$/);
  await page.getByRole("link", { name: "مداخيلي" }).click();
  await page.waitForURL(/\/teacher\/earnings$/);
  await expect(page.locator("dd").first()).toBeVisible();
  const after = Number((await page.locator("dd").first().textContent())!.replace(/[^\d]/g, ""));
  expect(after - before).toBe(1000);
  await logout(page);

  // admin: pays the teacher 1000, more than the balance is refused
  await login(page, A, /\/admin$/);
  await page.getByRole("link", { name: "مستحقات الأساتذة" }).click();
  const row = page.locator("li", { hasText: "أستاذ تجريبي" }).first();
  const balance = Number((await row.locator("dd").last().textContent())!.replace(/[^\d]/g, ""));
  await row.locator("input[name=amount]").fill(String(balance + 1));
  await row.locator("input[name=reference]").fill(`CCP-${stamp}`);
  await row.getByRole("button", { name: "سجّل التحويل" }).click();
  await expect(row.locator("p[role=alert]")).toContainText("أكبر من رصيد");
  await row.locator("input[name=amount]").fill("1000");
  await row.getByRole("button", { name: "سجّل التحويل" }).click();
  await expect(page.getByText("سُجِّل التحويل.")).toBeVisible();
  await page.getByRole("link", { name: "الإعدادات" }).click();
  await expect(page.getByText("تحويل لأستاذ").first()).toBeVisible();
});
