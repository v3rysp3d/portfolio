import type { Project } from '../models/Project';
import type { WorkMonth, WorkRecord, WorkRecordInput } from '../models/WorkRecord';
import type { ProjectRepository } from '../repositories/ProjectRepository';
import type { WorkRecordRepository } from '../repositories/WorkRecordRepository';

/** A chart month with its bar length worked out against the busiest month. */
export interface ChartMonth extends WorkMonth {
  /** Bar length as a percentage of the peak month, 0–100, one decimal place. */
  percent: number;
  /** True for the single busiest month. */
  peak: boolean;
}

/** Everything the public pages need to render the record. */
export interface WorkRecordView {
  record: WorkRecord;
  chart: ChartMonth[];
  /** Visible projects filed under the record's category, in display order. */
  projects: Project[];
}

/** Scales each month against the busiest one; the first maximum is the peak. */
export function buildChart(months: WorkMonth[]): ChartMonth[] {
  const max = Math.max(0, ...months.map((month) => month.count));
  const peakIndex = max > 0 ? months.findIndex((month) => month.count === max) : -1;
  return months.map((month, index) => ({
    ...month,
    percent: max > 0 ? Math.round((month.count / max) * 1000) / 10 : 0,
    peak: index === peakIndex,
  }));
}

/** Business logic for the in-depth record of the current role. */
export class WorkRecordService {
  constructor(
    private readonly records: WorkRecordRepository,
    private readonly projects: ProjectRepository,
  ) {}

  get(): WorkRecord | null {
    return this.records.get();
  }

  /** The record with its chart and projects, or null if none has been written. */
  getView(): WorkRecordView | null {
    const record = this.records.get();
    if (!record) return null;
    const category = record.projectCategory.trim().toLowerCase();
    const projects = category
      ? this.projects
          .findVisible()
          .filter((project) => (project.category ?? '').trim().toLowerCase() === category)
      : [];
    return { record, chart: buildChart(record.months), projects };
  }

  save(input: WorkRecordInput): WorkRecord {
    return this.records.upsert(input);
  }

  remove(): boolean {
    return this.records.delete();
  }
}
