import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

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

async function expectUniqueIds(page: Page) {
  const dupes = await page.evaluate(() => {
    const seen = new Map<string, number>();
    document.querySelectorAll("[id]").forEach((el) => seen.set(el.id, (seen.get(el.id) ?? 0) + 1));
    return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  });
  expect(dupes, "duplicate element ids on the page").toEqual([]);
}

function tomorrowLocal() {
  const d = new Date(Date.now() + 26 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}

test("teacher assigns, student submits text and a photo, teacher grades, student sees the grade", async ({ page }) => {
  test.skip(!haveAccounts, "set E2E_* test account variables");
  const stamp = Date.now();
  const className = `قسم الواجبات ${stamp}`;
  const title = `واجب ${stamp}`;

  // teacher: class + published assignment
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  await expect(card).toBeVisible();
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await expectUniqueIds(page);
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.waitForURL(/\/teacher\/classes\//);
  await expectUniqueIds(page);

  await page.getByText("واجب جديد").click();
  await page.fill("#a-title", title);
  await page.fill("#a-instructions", "حل المعادلة 2x = 4");
  await page.fill("#a-dueAt", tomorrowLocal());
  await page.fill("#a-maxScore", "20");
  await page.getByLabel(/منشور للطلاب/).check();
  await page.getByRole("button", { name: "أنشئ الواجب" }).click();
  await page.waitForURL(/\/teacher\/assignments\//);
  const assignmentUrl = page.url();
  await expectUniqueIds(page);
  await expect(page.getByText("لم يسلّم أي طالب بعد.")).toBeVisible();
  await logout(page);

  // student: join, open the assignment, submit text + photo
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.waitForURL(/\/student\/classes\//);
  const row = page.getByRole("link", { name: new RegExp(title) });
  await expect(row).toContainText("للإنجاز");
  await row.click();
  await page.waitForURL(/\/student\/assignments\//);
  await expect(page.getByText("حل المعادلة 2x = 4")).toBeVisible();

  // empty submission is refused
  await page.getByRole("button", { name: "سلّم الواجب" }).click();
  await expect(page.locator("#f-content-err")).toContainText("أرفق صورة");

  await page.locator("input[type=file]").setInputFiles(path.join(__dirname, "fixtures", "solution.png"));
  await expect(page.locator("p[role=status]").last()).toContainText("solution.png", { timeout: 20_000 });
  await page.fill("#f-content", "x = 2");
  await page.getByRole("button", { name: /سلّم الواجب|حدّث إجابتي/ }).click();
  await expect(page.locator("p[role=status]").first()).toContainText("سُلِّمت إجابتك");
  await page.reload();
  await expect(page.getByAltText("solution.png")).toBeVisible();
  await logout(page);

  // teacher: sees the submission and photo, grades it
  await login(page, T);
  await page.goto(assignmentUrl);
  const subCard = page.locator("article", { hasText: "x = 2" });
  await expect(subCard).toBeVisible();
  await expect(subCard.getByAltText("solution.png")).toBeVisible();
  await subCard.locator("input[name=score]").fill("25");
  await subCard.getByRole("button", { name: "صحّح" }).click();
  await expect(subCard.locator("p[role=alert]")).toContainText("أكبر من العلامة القصوى");
  await subCard.locator("input[name=score]").fill("17.5");
  await subCard.locator("input[name=feedback]").fill("عمل جيد، انتبه للتبرير");
  await subCard.getByRole("button", { name: "صحّح" }).click();
  await expect(subCard.locator("p[role=status]")).toHaveText("حُفظت العلامة.");
  await logout(page);

  // student: sees the grade, can no longer edit
  await login(page, S);
  await page.goto(assignmentUrl.replace("/teacher/", "/student/"));
  await expect(page.getByText("17.5")).toBeVisible();
  await expect(page.getByText("عمل جيد، انتبه للتبرير")).toBeVisible();
  await expect(page.getByRole("button", { name: /سلّم الواجب|حدّث إجابتي/ })).toHaveCount(0);
  await expect(page.getByText("أرفق صورة الحل")).toHaveCount(0);
});
