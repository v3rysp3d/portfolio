import type { SqliteConnection } from '../db/Database';
import {
  mapWorkRecordRow,
  type WorkRecord,
  type WorkRecordInput,
  type WorkRecordRow,
} from '../models/WorkRecord';

/** Data-access for the single-row work record. */
export class WorkRecordRepository {
  constructor(private readonly db: SqliteConnection) {}

  get(): WorkRecord | null {
    const row = this.db.prepare('SELECT * FROM work_record WHERE id = 1').get() as
      WorkRecordRow | undefined;
    return row ? mapWorkRecordRow(row) : null;
  }

  /** Inserts the record if missing, otherwise replaces its fields. */
  upsert(input: WorkRecordInput): WorkRecord {
    this.db
      .prepare(
        `INSERT INTO work_record
           (id, title, meta, lede, figures, chart_title, chart_subtitle, months, chart_note,
            built_intro, project_category, beyond_intro, beyond_items, source_note, updated_at)
         VALUES
           (1, @title, @meta, @lede, @figures, @chartTitle, @chartSubtitle, @months, @chartNote,
            @builtIntro, @projectCategory, @beyondIntro, @beyondItems, @sourceNote, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           title = @title, meta = @meta, lede = @lede, figures = @figures,
           chart_title = @chartTitle, chart_subtitle = @chartSubtitle, months = @months,
           chart_note = @chartNote, built_intro = @builtIntro,
           project_category = @projectCategory, beyond_intro = @beyondIntro,
           beyond_items = @beyondItems, source_note = @sourceNote, updated_at = datetime('now')`,
      )
      .run({
        title: input.title,
        meta: input.meta,
        lede: input.lede,
        figures: JSON.stringify(input.figures),
        chartTitle: input.chartTitle,
        chartSubtitle: input.chartSubtitle,
        months: JSON.stringify(input.months),
        chartNote: input.chartNote,
        builtIntro: input.builtIntro,
        projectCategory: input.projectCategory,
        beyondIntro: input.beyondIntro,
        beyondItems: JSON.stringify(input.beyondItems),
        sourceNote: input.sourceNote,
      });
    const saved = this.get();
    if (!saved) throw new Error('Failed to load the work record immediately after saving');
    return saved;
  }

  delete(): boolean {
    return this.db.prepare('DELETE FROM work_record WHERE id = 1').run().changes > 0;
  }
}
