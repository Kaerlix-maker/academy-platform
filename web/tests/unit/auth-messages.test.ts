import { describe, expect, it } from "vitest";
import { GENERIC_ERROR, toArabicError } from "@/lib/errors";
import { emailSchema, passwordSchema } from "@/lib/validation";

describe("sign-up and login messages", () => {
  it.each([
    [{ code: "weak_password", message: "Password should contain at least one character of each: abc, 0123" }, /ضعيفة/],
    [{ code: "email_address_not_authorized", message: 'Email address "a@b.dz" cannot be used as it is not authorized' }, /راسل إدارة/],
    [{ code: "email_address_invalid", message: 'Email address "a@b.dz" is invalid' }, /غير مقبول/],
    [{ code: "over_email_send_rate_limit", message: "email rate limit exceeded" }, /بعد ساعة/],
    [{ code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 51 seconds." }, /انتظر دقيقة/],
    [{ code: "otp_expired", message: "Email link is invalid or has expired" }, /منتهي الصلاحية/],
    [{ name: "AuthRetryableFetchError", message: "{}" }, /تعذّر الاتصال/],
  ])("%o", (error, expected) => {
    expect(toArabicError(error)).toMatch(expected);
    expect(toArabicError(error)).not.toBe(GENERIC_ERROR);
  });
});

describe("credentials", () => {
  it("ignores invisible direction marks around the email", () => {
    expect(emailSchema.parse("\u200fUser@Example.com\u200e ")).toBe("user@example.com");
  });
  it("limits the password in bytes, like Supabase", () => {
    expect(passwordSchema.safeParse("a".repeat(72)).success).toBe(true);
    expect(passwordSchema.safeParse("ك".repeat(36)).success).toBe(true);
    expect(passwordSchema.safeParse("ك".repeat(37)).success).toBe(false);
  });
});
