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
  await page.getByRole("button", { name: /خروج|تسجيل الخروج/ }).first().click();
  await page.waitForURL(/\/login$/);
}

test("protected pages redirect to login", async ({ page }) => {
  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/login\?next=%2Fteacher/);
});

test("the page and its query survive the login redirect", async ({ page }) => {
  await page.goto("/parent?x=1");
  await expect(page).toHaveURL(/\/login\?next=%2Fparent%3Fx%3D1/);
});

test("reset password without a valid link asks for a new link", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(page).toHaveURL(/\/forgot-password\?error=link/);
  await expect(page.locator("p[role=alert]")).toContainText("منتهي الصلاحية");
});

test("wrong password shows a clear Arabic error", async ({ page }) => {
  await page.goto("/login");
  await page.fill("#f-email", "nobody-e2e@example.com");
  await page.fill("#f-password", "wrong-password-123");
  await page.getByRole("button", { name: "دخول" }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("البريد أو كلمة السر غير صحيحة");
});

test("teacher creates a class, student joins it with the code", async ({ page }) => {
  test.skip(!haveAccounts, "set E2E_* test account variables");
  const className = `قسم اختبار ${Date.now()}`;

  // Teacher: make sure an academy exists, then add a class
  await login(page, T);
  await expect(page).toHaveURL(/\/teacher$/);
  await expect(page.getByText("تعذّر تحميل")).toHaveCount(0);
  if (await page.getByRole("button", { name: "أنشئ الأكاديمية" }).isVisible()) {
    await page.fill("#f-name", "أكاديمية الاختبار");
    await page.getByRole("button", { name: "أنشئ الأكاديمية" }).click();
    await expect(page.getByRole("heading", { name: "أكاديمية الاختبار" })).toBeVisible();
  }

  // Price below the platform fee is refused
  await page.fill("#f-name", className);
  await page.fill("#f-monthlyPrice", "300");
  await page.getByRole("button", { name: "أضف القسم" }).click();
  await expect(page.locator("#f-monthlyPrice-err")).toContainText("500");

  await page.fill("#f-monthlyPrice", "1500");
  await page.getByRole("button", { name: "أضف القسم" }).click();
  await expect(page.locator("p[role=status]")).toContainText(className);

  const card = page.locator("li", { hasText: className });
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  await logout(page);

  // Student: the page loads cleanly, a wrong code is refused, the right one works
  await login(page, S);
  await expect(page.getByText("تعذّر تحميل")).toHaveCount(0);
  await page.fill("#join-code", "ZZZZ-ZZZZ");
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("لا يوجد قسم");

  await page.fill("#join-code", code.toLowerCase());
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await expect(page.getByRole("heading", { name: className })).toBeVisible();

  // A student cannot open the teacher area
  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/student$/);
});
