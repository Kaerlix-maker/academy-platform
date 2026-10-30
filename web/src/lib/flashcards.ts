// Flashcards helpers shared by pages and tests.

// "front | back" per line (also accepts a tab). Empty lines are skipped.
export function parseCards(text: string): { cards: { front: string; back: string }[]; bad: number[] } {
  const cards: { front: string; back: string }[] = [];
  const bad: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const sep = line.includes("|") ? "|" : line.includes("\t") ? "\t" : null;
    const at = sep ? line.indexOf(sep) : -1;
    const front = at >= 0 ? line.slice(0, at).trim() : "";
    const back = at >= 0 ? line.slice(at + 1).trim() : "";
    if (!front || !back || front.length > 1000 || back.length > 1000) bad.push(i + 1);
    else cards.push({ front, back });
  });
  return { cards, bad };
}

// Same rules as public.sm2_next in the database (grade 0..3), used to label the buttons.
export function sm2Next(ease: number, interval: number, reps: number, grade: 0 | 1 | 2 | 3) {
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  let e = ease, i: number, r: number;
  if (grade === 0) { e = Math.max(1.3, ease - 0.2); i = 0.007; r = 0; }
  else if (grade === 1) { e = Math.max(1.3, ease - 0.15); i = reps === 0 ? 0.5 : Math.max(1, round3(interval * 1.2)); r = reps + 1; }
  else if (grade === 2) { i = reps === 0 ? 1 : reps === 1 ? 3 : round3(interval * ease); r = reps + 1; }
  else { e = Math.min(3.5, ease + 0.15); i = reps === 0 ? 3 : reps === 1 ? 6 : round3(interval * ease * 1.3); r = reps + 1; }
  return { ease: e, interval: Math.min(i, 365), reps: r };
}

export function intervalLabel(days: number): string {
  if (days < 0.05) return "بعد 10 دقائق";
  if (days < 1) return "بعد ساعات";
  if (days < 1.5) return "غدًا";
  if (days < 30) return `بعد ${Math.round(days)} أيام`;
  if (days < 365) return `بعد ${Math.round(days / 30)} شهر`;
  return "بعد سنة";
}
