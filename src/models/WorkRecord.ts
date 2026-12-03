/** A headline number with its label, e.g. "22" / "codebases contributed to". */
export interface WorkFigure {
  value: string;
  label: string;
}

/** One month of the output chart. `partial` marks a month still in progress. */
export interface WorkMonth {
  label: string;
  count: number;
  caption: string;
  partial: boolean;
}

/** A titled contribution outside the code itself. */
export interface WorkNote {
  title: string;
  body: string;
}

/** Fields an admin can set on the work record. */
export interface WorkRecordInput {
  title: string;
  meta: string;
  lede: string;
  figures: WorkFigure[];
  chartTitle: string;
  chartSubtitle: string;
  months: WorkMonth[];
  chartNote: string;
  builtIntro: string;
  /** Projects in this category are listed on the record as "what I built". */
  projectCategory: string;
  beyondIntro: string;
  beyondItems: WorkNote[];
  sourceNote: string;
}

/** The in-depth record of the current role, rendered at /work. */
export interface WorkRecord extends WorkRecordInput {
  updatedAt: string;
}

export interface WorkRecordRow {
  id: number;
  title: string;
  meta: string;
  lede: string;
  figures: string;
  chart_title: string;
  chart_subtitle: string;
  months: string;
  chart_note: string;
  built_intro: string;
  project_category: string;
  beyond_intro: string;
  beyond_items: string;
  source_note: string;
  updated_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Parses a JSON array column, keeping only the items `pick` accepts. */
function parseList<T>(json: string, pick: (item: Record<string, unknown>) => T | null): T[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const picked = isRecord(item) ? pick(item) : null;
      return picked ? [picked] : [];
    });
  } catch {
    return [];
  }
}

export function mapWorkRecordRow(row: WorkRecordRow): WorkRecord {
  return {
    title: row.title,
    meta: row.meta,
    lede: row.lede,
    figures: parseList(row.figures, (item) =>
      typeof item.value === 'string' && typeof item.label === 'string'
        ? { value: item.value, label: item.label }
        : null,
    ),
    chartTitle: row.chart_title,
    chartSubtitle: row.chart_subtitle,
    months: parseList(row.months, (item) =>
      typeof item.label === 'string' && typeof item.count === 'number'
        ? {
            label: item.label,
            count: item.count,
            caption: typeof item.caption === 'string' ? item.caption : '',
            partial: item.partial === true,
          }
        : null,
    ),
    chartNote: row.chart_note,
    builtIntro: row.built_intro,
    projectCategory: row.project_category,
    beyondIntro: row.beyond_intro,
    beyondItems: parseList(row.beyond_items, (item) =>
      typeof item.title === 'string' && typeof item.body === 'string'
        ? { title: item.title, body: item.body }
        : null,
    ),
    sourceNote: row.source_note,
    updatedAt: row.updated_at,
  };
}

// ── Line formats used by the admin form ─────────────────────────────────────
// Each list is edited as plain text, one item per line, fields separated by
// " | ". The formatters and parsers below are exact inverses of each other.

export const PARTIAL_MARK = 'partial';

export function formatFigureLines(figures: WorkFigure[]): string {
  return figures.map((f) => `${f.value} | ${f.label}`).join('\n');
}

export function formatMonthLines(months: WorkMonth[]): string {
  return months
    .map((m) => [m.label, String(m.count), m.caption, ...(m.partial ? [PARTIAL_MARK] : [])])
    .map((parts) => parts.join(' | '))
    .join('\n');
}

export function formatNoteLines(notes: WorkNote[]): string {
  return notes.map((n) => `${n.title} | ${n.body}`).join('\n');
}

export type LineParse<T> = { ok: true; items: T[] } | { ok: false; error: string };

function parseLines<T>(text: string, parseLine: (fields: string[]) => T | string): LineParse<T> {
  const items: T[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (const [index, raw] of lines.entries()) {
    if (raw.trim() === '') continue;
    const result = parseLine(raw.split('|').map((field) => field.trim()));
    if (typeof result === 'string') return { ok: false, error: `Line ${index + 1}: ${result}` };
    items.push(result);
  }
  return { ok: true, items };
}

export function parseFigureLines(text: string): LineParse<WorkFigure> {
  return parseLines(text, (fields) => {
    const [value, ...rest] = fields;
    const label = rest.join(' | ');
    if (!value || !label) return 'expected "value | label"';
    return { value, label };
  });
}

export function parseMonthLines(text: string): LineParse<WorkMonth> {
  return parseLines(text, (fields) => {
    const [label, countText, caption = '', mark = ''] = fields;
    if (!label || countText === undefined) return 'expected "month | count | caption"';
    if (!/^\d{1,7}$/.test(countText)) return 'the count must be a whole number';
    if (fields.length > 4 || (mark !== '' && mark.toLowerCase() !== PARTIAL_MARK)) {
      return `the only allowed fourth field is "${PARTIAL_MARK}"`;
    }
    return { label, count: Number(countText), caption, partial: mark !== '' };
  });
}

export function parseNoteLines(text: string): LineParse<WorkNote> {
  return parseLines(text, (fields) => {
    const [title, ...rest] = fields;
    const body = rest.join(' | ');
    if (!title || !body) return 'expected "title | text"';
    return { title, body };
  });
}
