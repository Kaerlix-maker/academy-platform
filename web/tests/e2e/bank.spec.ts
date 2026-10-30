import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const haveAccounts = Boolean(T.email && T.password && S.email && S.password);
const pdf = path.join(__dirname, "fixtures", "cours.pdf");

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

test("teacher fills the exercise bank; student downloads the statement, the solution only once revealed", async ({ page }) => {
  test.skip(!haveAccounts, "set E2E_* test account variables");
  const stamp = Date.now();
  const className = `قسم البنك ${stamp}`;
  const title = `تمرين البنك ${stamp}`;

  // --- teacher: class + bank item with statement and solution
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  await expect(card).toBeVisible();
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();

  await page.getByText("أضف تمرينًا أو موضوعًا").click();
  await page.fill("#bank-title", title);
  await page.fill("#bank-chapter", "الدوال الأسية");
  await page.fill("#bank-examYear", "19");
  await page.getByRole("button", { name: "أضف إلى البنك" }).click();
  await expect(page.locator("#bank-examYear-err")).toContainText("أربعة أرقام");
  await page.fill("#bank-examYear", "");
  await page.getByRole("button", { name: "أضف إلى البنك" }).click();
  await page.waitForURL(/\/teacher\/bank\//);

  await page.getByRole("button", { name: "انشر للطلاب" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("ارفع نص التمرين");

  await page.getByLabel("ملف نص التمرين").setInputFiles(pdf);
  await expect(page.locator("p[role=status]", { hasText: "رُفع نص التمرين" })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("ملف الحل").setInputFiles(pdf);
  await expect(page.locator("p[role=status]", { hasText: "رُفع الحل" })).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await page.getByRole("button", { name: "انشر للطلاب" }).click();
  await expect(page.locator("p[role=status]", { hasText: "نُشر" })).toBeVisible();
  const itemUrl = page.url();
  await logout(page);

  // --- student: statement yes, solution locked
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(page.getByRole("heading", { name: "الدوال الأسية" })).toBeVisible();
  await expect(row.getByText("الحل لاحقًا")).toBeVisible();

  const itemId = itemUrl.split("/").pop()!;
  const download = page.waitForEvent("download");
  await row.getByRole("link", { name: "النص" }).click();
  expect((await download).suggestedFilename()).toBe("statement.pdf");
  // guessing the solution URL does not work while it is hidden
  const hidden = await page.goto(`/student/bank/${itemId}/solution`);
  expect(hidden?.status()).toBe(404);
  await page.goBack();
  await logout(page);

  // --- teacher reveals the solution; now the student can download it
  await login(page, T);
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "أظهر الحل للطلاب" }).click();
  await expect(page.locator("p[role=status]", { hasText: "الحل ظاهر" })).toBeVisible();
  await logout(page);

  await login(page, S);
  await page.getByRole("link", { name: new RegExp(className) }).click();
  const solution = page.waitForEvent("download");
  await page.locator("li", { hasText: title }).getByRole("link", { name: "الحل" }).click();
  expect((await solution).suggestedFilename()).toBe("solution.pdf");
});
