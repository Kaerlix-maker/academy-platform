"use client";

import { useState } from "react";
import { Copy, Receipt } from "lucide-react";
import { submitPayment } from "../../actions";
import { FormMessage, type FormState } from "@/components/form";
import { createClient } from "@/lib/supabase/client";
import { formatPeriod, groupRip } from "@/lib/period";

const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_RECEIPT = 5 * 1024 * 1024;
const dzd = new Intl.NumberFormat("ar-DZ");

export function PayForm({ classId, userId, price, periods, payee }: {
  classId: string;
  userId: string;
  price: number;
  periods: string[];
  payee: { name: string | null; rip: string | null; ccp: string | null };
}) {
  const [period, setPeriod] = useState(periods[0]);
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<FormState>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!payee.rip) {
    return <p className="text-ink-soft">لم تُضبط بعد معلومات الدفع للمنصة. تواصل مع الإدارة.</p>;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const fields: Record<string, string> = {};
    if (reference.trim().length < 3) fields.reference = "اكتب رقم العملية كما في الإيصال.";
    if (!file) fields.receipt = "أرفق صورة الإيصال.";
    else if (!RECEIPT_TYPES.includes(file.type)) fields.receipt = "صورة (JPG، PNG) أو PDF فقط.";
    else if (file.size > MAX_RECEIPT) fields.receipt = "حجم الإيصال أكبر من 5 ميغابايت.";
    if (Object.keys(fields).length) return setState({ fields });

    setBusy(true);
    setState(null);
    const ext = (file!.name.match(/\.([a-zA-Z0-9]{1,5})$/)?.[1] ?? "jpg").toLowerCase();
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from("payment-receipts").upload(path, file!, { contentType: file!.type });
    if (error) {
      setBusy(false);
      return setState({ error: "تعذّر رفع صورة الإيصال. تحقق من الإنترنت وأعد المحاولة." });
    }
    const result = await submitPayment({ classId, period, reference, receiptPath: path });
    setBusy(false);
    setState(result);
  }

  if (state?.success) return <FormMessage state={state} />;

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <FormMessage state={state} />

      <ol className="space-y-4">
        <li className="space-y-2">
          <p className="font-medium">1. حوّل <span dir="ltr" className="font-display text-lg">{dzd.format(price)} دج</span> عبر BaridiMob إلى:</p>
          <div className="space-y-1 rounded-2xl border border-white/10 bg-black/25 p-4">
            {payee.name ? <p className="text-sm text-ink-soft">{payee.name}</p> : null}
            <div className="flex flex-wrap items-center gap-3">
              <span dir="ltr" data-testid="rip" className="text-lg font-bold tracking-wider">{groupRip(payee.rip)}</span>
              <button
                type="button"
                className="btn btn-quiet py-1 text-sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(payee.rip!);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Copy aria-hidden className="h-4 w-4" /> {copied ? "نُسخ" : "نسخ RIP"}
              </button>
            </div>
            {payee.ccp ? <p className="text-sm text-ink-soft">أو CCP: <span dir="ltr">{payee.ccp}</span></p> : null}
          </div>
        </li>

        <li className="space-y-2">
          <label htmlFor="pay-period" className="block font-medium">2. الشهر الذي تدفع له</label>
          <select id="pay-period" value={period} onChange={(e) => setPeriod(e.target.value)} className="field w-auto">
            {periods.map((p) => <option key={p} value={p}>{formatPeriod(p)}</option>)}
          </select>
        </li>

        <li className="space-y-2">
          <label htmlFor="pay-reference" className="block font-medium">3. رقم العملية (من إيصال BaridiMob)</label>
          <input
            id="pay-reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            dir="ltr"
            maxLength={100}
            className="field"
            aria-invalid={state?.fields?.reference ? true : undefined}
            aria-describedby={state?.fields?.reference ? "pay-reference-err" : undefined}
          />
          {state?.fields?.reference ? <p id="pay-reference-err" className="text-sm text-pen">{state.fields.reference}</p> : null}
        </li>

        <li className="space-y-2">
          <span className="block font-medium">4. صورة الإيصال</span>
          <label className="btn btn-quiet cursor-pointer">
            <Receipt aria-hidden className="h-4 w-4" />
            {file ? file.name : "اختر صورة الإيصال"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="sr-only"
              aria-label="صورة الإيصال"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {state?.fields?.receipt ? <p className="text-sm text-pen">{state.fields.receipt}</p> : null}
        </li>
      </ol>

      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "جارٍ الإرسال…" : "أرسل الدفعة للمراجعة"}</button>
    </form>
  );
}
