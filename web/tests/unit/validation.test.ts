import { describe, expect, it } from "vitest";
import {
  academySchema,
  classSchema,
  fieldErrors,
  joinCodeSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation";
import { GENERIC_ERROR, toArabicError } from "@/lib/errors";

describe("signUpSchema", () => {
  const valid = { fullName: "  يحيى  ", email: " Yahia@Example.COM ", password: "secret123", accountType: "teacher" };

  it("accepts valid input and normalises name and email", () => {
    const r = signUpSchema.parse(valid);
    expect(r.fullName).toBe("يحيى");
    expect(r.email).toBe("yahia@example.com");
  });

  it("rejects an admin account type", () => {
    const r = signUpSchema.safeParse({ ...valid, accountType: "admin" });
    expect(r.success).toBe(false);
  });

  it("rejects short passwords with an Arabic message", () => {
    const r = signUpSchema.safeParse({ ...valid, password: "123" });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).password).toMatch(/8 أحرف/);
  });

  it("rejects bad emails and one-letter names", () => {
    const r = signUpSchema.safeParse({ ...valid, email: "not-an-email", fullName: "a" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const e = fieldErrors(r.error);
      expect(e.email).toBeTruthy();
      expect(e.fullName).toBeTruthy();
    }
  });
});

describe("signInSchema", () => {
  it("requires a password", () => {
    expect(signInSchema.safeParse({ email: "a@b.dz", password: "" }).success).toBe(false);
  });
});

describe("classSchema", () => {
  it("coerces the price from a form string", () => {
    expect(classSchema.parse({ name: "رياضيات", monthlyPrice: "1500" }).monthlyPrice).toBe(1500);
  });
  it("rejects a price below the 500 DZD platform fee", () => {
    expect(classSchema.safeParse({ name: "رياضيات", monthlyPrice: "400" }).success).toBe(false);
  });
  it("rejects a price above the maximum", () => {
    expect(classSchema.safeParse({ name: "رياضيات", monthlyPrice: "60000" }).success).toBe(false);
  });
  it("rejects decimal and non-numeric prices", () => {
    expect(classSchema.safeParse({ name: "رياضيات", monthlyPrice: "1500.5" }).success).toBe(false);
    expect(classSchema.safeParse({ name: "رياضيات", monthlyPrice: "abc" }).success).toBe(false);
  });
});

describe("academySchema", () => {
  it("requires at least 3 characters", () => {
    expect(academySchema.safeParse({ name: "ab" }).success).toBe(false);
    expect(academySchema.parse({ name: "أكاديمية النور" }).description).toBe("");
  });
});

describe("joinCodeSchema", () => {
  it("normalises case, spaces and dashes", () => {
    expect(joinCodeSchema.parse(" abcd-efgh ")).toBe("ABCDEFGH");
  });
  it("rejects ambiguous characters and wrong lengths", () => {
    expect(joinCodeSchema.safeParse("ABCDEFG0").success).toBe(false); // 0 not allowed
    expect(joinCodeSchema.safeParse("ABCDEFGI").success).toBe(false); // I not allowed
    expect(joinCodeSchema.safeParse("ABC").success).toBe(false);
  });
});

describe("toArabicError", () => {
  it("maps known auth errors", () => {
    expect(toArabicError({ message: "Invalid login credentials" })).toMatch(/غير صحيحة/);
    expect(toArabicError({ message: "Error sending confirmation email" })).toMatch(/تعذّر إرسال رسالة البريد/);
    expect(toArabicError({ message: "User already registered" })).toMatch(/مسجّل/);
  });
  it("maps our database errors", () => {
    expect(toArabicError({ message: "too many attempts, try again later" })).toMatch(/ساعة/);
    expect(toArabicError({ message: "you were removed from this class" })).toMatch(/أخرجك/);
    expect(toArabicError({ message: 'duplicate key value violates unique constraint "academies_owner_id_key"' })).toMatch(/أكاديمية/);
  });
  it("never leaks unknown internals", () => {
    expect(toArabicError({ message: "relation public.secret does not exist" })).toBe(GENERIC_ERROR);
    expect(toArabicError(null)).toBe(GENERIC_ERROR);
  });
});

import { lessonSchema, schoolCodeSchema } from "@/lib/validation";

describe("schoolCodeSchema", () => {
  it("normalises and requires the T prefix", () => {
    expect(schoolCodeSchema.parse(" tabc-defgh2 ")).toBe("TABCDEFGH2");
    expect(schoolCodeSchema.safeParse("ABCDEFGH").success).toBe(false); // a class code
  });
});

describe("lessonSchema", () => {
  it("accepts a lesson without video", () => {
    expect(lessonSchema.parse({ title: "الدوال", body: "نص" }).videoUrl).toBe("");
  });
  it("rejects unsafe video links", () => {
    expect(lessonSchema.safeParse({ title: "الدوال", videoUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(lessonSchema.safeParse({ title: "الدوال", videoUrl: "https://youtu.be/abcdefgh" }).success).toBe(true);
  });
});
