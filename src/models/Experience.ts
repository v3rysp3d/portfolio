/** Which timeline a row belongs to. */
export type ExperienceKind = 'work' | 'education' | 'certification';

export const EXPERIENCE_KINDS: ExperienceKind[] = ['work', 'education', 'certification'];

/** A work, education, or certification entry in the resume timeline. */
export interface Experience {
  id: number;
  kind: ExperienceKind;
  company: string;
  role: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  summary: string | null;
  /** CV bullets shown under the entry, in order. */
  highlights: string[];
  url: string | null;
  sortOrder: number;
}

export interface ExperienceRow {
  id: number;
  kind: string;
  company: string;
  role: string;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  summary: string | null;
  highlights: string;
  url: string | null;
  sort_order: number;
}

export interface ExperienceInput {
  kind: ExperienceKind;
  company: string;
  role: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  summary: string | null;
  highlights: string[];
  url: string | null;
  sortOrder: number;
}

/** Highlights are stored as text, one bullet per line. */
export function splitHighlights(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function normaliseKind(value: string): ExperienceKind {
  return (EXPERIENCE_KINDS as string[]).includes(value) ? (value as ExperienceKind) : 'work';
}

export function mapExperienceRow(row: ExperienceRow): Experience {
  return {
    id: row.id,
    kind: normaliseKind(row.kind),
    company: row.company,
    role: row.role,
    location: row.location,
    startDate: row.start_date,
    endDate: row.end_date,
    summary: row.summary,
    highlights: splitHighlights(row.highlights),
    url: row.url,
    sortOrder: row.sort_order,
  };
}
