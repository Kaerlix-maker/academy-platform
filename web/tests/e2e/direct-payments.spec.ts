import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const ready = Boolean(T.email && T.password && S.email && S.password);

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
async function setCollection(page: Page, direct: boolean) {
  await page.goto("/teacher/earnings");
  const box = page.locator("section", { has: page.getByRole("heading", { name: "استلام دفعات الطلاب" }) });
  await box.getByRole("radio", { name: direct ? /لي مباشرة/ : /للمنصة/ }).check();
  await box.locator("#col-name").fill("أستاذ تجريبي");
  await box.locator("#col-rip").fill("0079 9999 0000 5555 6666");
  await box.getByRole("button", { name: "احفظ" }).click();
  await expect(box.locator("p[role=status]")).toContainText("حُفظ");
}

test("a teacher who collects directly: students pay his RIP, he confirms, and owes the platform 500 DZD", async ({ page }) => {
  test.skip(!ready, "set E2E_* test account variables");
  test.setTimeout(150_000);
  const stamp = Date.now();
  const className = `قسم الدفع المباشر ${stamp}`;
  const receipt = path.join(__dirname, "fixtures", "solution.png");

  await login(page, T);
  try {
    // RIP is required for direct collection
    await page.goto("/teacher/earnings");
    const box = page.locator("section", { has: page.getByRole("heading", { name: "استلام دفعات الطلاب" }) });
    await box.getByRole("radio", { name: /لي مباشرة/ }).check();
    await box.locator("#col-rip").fill("");
    await box.getByRole("button", { name: "احفظ" }).click();
    await expect(box.locator("#col-rip-err")).toContainText("RIP");
    await setCollection(page, true);
    const feesBefore = Number(((await page.getByTestId("fees-balance").textContent()) ?? "0").replace(/[^\d]/g, "")) || 0;

    await page.goto("/teacher");
    const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
    await newClass.locator("#f-name").fill(className);
    await newClass.locator("#f-monthlyPrice").fill("2000");
    await newClass.getByRole("button", { name: "أضف القسم" }).click();
    const code = (await page.locator("li", { hasText: className }).locator(".ticket").textContent())!.replace("-", "").trim();
    await logout(page);

    // --- student pays the teacher's RIP
    await login(page, S);
    await page.fill("#join-code", code);
    await page.getByRole("button", { name: "انضم" }).click();
    await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
    await page.getByRole("link", { name: new RegExp(className) }).click();
    await page.waitForURL(/\/student\/classes\//);
    const classUrl = page.url();
    await expect(page.getByText("إلى حساب أستاذك")).toBeVisible();
    await expect(page.getByTestId("rip")).toHaveText("0079 9999 0000 5555 6666");
    await page.fill("#pay-reference", `DIR-${stamp}`);
    await page.getByLabel("صورة الإيصال").setInputFiles(receipt);
    await page.getByRole("button", { name: "أرسل الإيصال لأستاذك" }).click();
    await expect(page.locator("p[role=status]")).toContainText("وصل إيصالك إلى أستاذك", { timeout: 20_000 });
    await logout(page);

    // --- teacher: notified on the home page, confirms with the receipt in view
    await login(page, T);
    await expect(page.getByRole("link", { name: /تنتظر تأكيدك/ })).toBeVisible();
    await page.getByRole("link", { name: /تنتظر تأكيدك/ }).click();
    await page.waitForURL(/\/teacher\/earnings/);
    const item = page.locator("li", { hasText: `DIR-${stamp}` });
    await expect(item.getByRole("img")).toBeVisible();
    await item.getByRole("button", { name: "أكِّد الدفعة" }).click();
    await expect(item.locator("p[role=status]")).toContainText("أُكِّدت الدفعة");
    await page.reload();
    const feesAfter = Number(((await page.getByTestId("fees-balance").textContent()) ?? "0").replace(/[^\d]/g, ""));
    expect(feesAfter - feesBefore).toBe(500);
    await expect(page.getByTestId("platform-rip")).toBeVisible(); // where to send the fee
    await logout(page);

    // --- student: confirmed
    await login(page, S);
    await page.goto(classUrl);
    await expect(page.getByText(/: مؤكَّد/)).toBeVisible();
    await logout(page);
    await login(page, T);
  } finally {
    // the shared test teacher goes back to platform collection for the other tests
    await setCollection(page, false);
  }
});
