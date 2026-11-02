import { describe, expect, it } from "vitest";
import { checkReceipt, fitWithin, MAX_RECEIPT, receiptExtension } from "@/lib/receipt";

const file = (name: string, type: string, size = 1000) => new File([new Uint8Array(size)], name, { type });

describe("fitWithin", () => {
  it("shrinks a tall phone screenshot to 1600 px on the long side, keeping the ratio", () => {
    expect(fitWithin(1170, 2532)).toEqual({ width: 739, height: 1600 });
  });
  it("shrinks a wide image by its width", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
  });
  it("never enlarges a small image", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("never returns a zero side", () => {
    expect(fitWithin(10000, 1)).toEqual({ width: 1600, height: 1 });
  });
});

describe("checkReceipt", () => {
  it("requires a file", () => expect(checkReceipt(null)).toBe("أرفق صورة الإيصال."));
  it("accepts images and PDFs", () => {
    expect(checkReceipt(file("r.jpg", "image/jpeg"))).toBeNull();
    expect(checkReceipt(file("r.png", "image/png"))).toBeNull();
    expect(checkReceipt(file("r.pdf", "application/pdf"))).toBeNull();
  });
  it("refuses other types", () => expect(checkReceipt(file("r.heic", "image/heic"))).toMatch(/فقط/));
  it("refuses files over 5 MB", () => expect(checkReceipt(file("r.jpg", "image/jpeg", MAX_RECEIPT + 1))).toMatch(/5 ميغابايت/));
});

describe("receiptExtension", () => {
  it("uses jpg for compressed images and pdf for PDFs", () => {
    expect(receiptExtension(file("x.png", "image/jpeg"))).toBe("jpg");
    expect(receiptExtension(file("x", "application/pdf"))).toBe("pdf");
    expect(receiptExtension(file("Shot.PNG", "image/png"))).toBe("png");
  });
});
