export function fmtTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const due = new Date(iso + "T23:59:59");
  const diff = due.getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function dueLabel(iso: string | null, text: string | null): string {
  if (iso) {
    const n = daysUntil(iso);
    if (n === null) return text ?? "";
    if (n < 0) return `Overdue by ${Math.abs(n)}d`;
    if (n === 0) return "Due today";
    if (n === 1) return "Due tomorrow";
    return `Due in ${n}d`;
  }
  return text ?? "";
}
