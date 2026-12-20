const DHAKA_TZ = 'Asia/Dhaka';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnNumber(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatMoney(amount: number, symbol = '৳', useBnDigits = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
  const str = useBnDigits ? toBnNumber(formatted) : formatted;
  return `${symbol}${str}`;
}

/**
 * Returns YYYY-MM-DD in Asia/Dhaka timezone for reliable storage/filtering.
 */
export function getDhakaDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Formats YYYY-MM-DD or ISO timestamp strictly as DD-MM-YYYY in Asia/Dhaka.
 */
export function formatDateDDMMYYYY(input?: string | Date): string {
  if (!input) return '—';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const [y, m, d] = input.split('-');
    return `${d}-${m}-${y}`;
  }
  const dateObj = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dateObj.getTime())) return String(input);
  const key = getDhakaDateKey(dateObj);
  const [y, m, d] = key.split('-');
  return `${d}-${m}-${y}`;
}

/**
 * Formats ISO timestamp as DD-MM-YYYY hh:mm AM/PM in Asia/Dhaka.
 */
export function formatDateTimeDhaka(input?: string | Date): string {
  if (!input) return '—';
  const dateObj = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dateObj.getTime())) return String(input);
  const d = formatDateDDMMYYYY(dateObj);
  const t = new Intl.DateTimeFormat('en-US', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dateObj);
  return `${d}, ${t}`;
}

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateReceiptNo(prefix: string): string {
  const key = getDhakaDateKey().replace(/-/g, '').slice(2); // YYMMDD
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${key}-${rand}`;
}

export function getStartOfWeekKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat (Bangladesh week often starts Sat/Sun; use Sat=6)
  const diff = (day + 1) % 7;
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}

export function getPastDateKeys(days: number): string[] {
  const today = getDhakaDateKey();
  const [y, m, d] = today.split('-').map(Number);
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - i);
    keys.push(dt.toISOString().slice(0, 10));
  }
  return keys;
}

export function downloadCSV(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (cell: string | number) => {
    const s = String(cell ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  // UTF-8 BOM ensures Excel renders Bengali text properly
  const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
  }
  result.push(current.trim());
  return result;
}

export function readImageAsDataURL(file: File, maxDim = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('ছবি প্রসেস করা যায়নি।'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('অবৈধ ছবির ফাইল।'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

export function safeNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}
