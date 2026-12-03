import type { Request, Response } from 'express';
import {
  formatFigureLines,
  formatMonthLines,
  formatNoteLines,
  type WorkRecord,
} from '../../models/WorkRecord';
import type { WorkRecordService } from '../../services/WorkRecordService';
import { fieldErrors, workRecordSchema } from '../../utils/validation';
import { flash, formBody, NO_ERRORS, type FormErrors } from '../support';

/** Admin editing of the single work record shown at /work. */
export class WorkRecordAdminController {
  constructor(private readonly workRecord: WorkRecordService) {}

  form = (_req: Request, res: Response): void => {
    this.renderForm(res, 200, toForm(this.workRecord.get()));
  };

  update = (req: Request, res: Response): void => {
    const body = formBody(req);
    const parsed = workRecordSchema.safeParse(body);
    if (!parsed.success) {
      this.renderForm(res, 422, body, fieldErrors(parsed.error));
      return;
    }
    this.workRecord.save(parsed.data);
    flash(req, 'success', 'Work record updated.');
    res.redirect('/admin/work-record');
  };

  remove = (req: Request, res: Response): void => {
    this.workRecord.remove();
    flash(req, 'success', 'Work record removed. The /work page is now hidden.');
    res.redirect('/admin/work-record');
  };

  private renderForm(
    res: Response,
    status: number,
    form: Record<string, unknown>,
    errors: FormErrors = NO_ERRORS,
  ): void {
    res.status(status).render('admin/work-record', {
      title: 'Work record',
      exists: this.workRecord.get() !== null,
      form,
      errors,
    });
  }
}

/** The stored record as the plain-text fields the form edits. */
function toForm(record: WorkRecord | null): Record<string, unknown> {
  return {
    title: record?.title ?? '',
    meta: record?.meta ?? '',
    lede: record?.lede ?? '',
    figures: formatFigureLines(record?.figures ?? []),
    chartTitle: record?.chartTitle ?? '',
    chartSubtitle: record?.chartSubtitle ?? '',
    months: formatMonthLines(record?.months ?? []),
    chartNote: record?.chartNote ?? '',
    builtIntro: record?.builtIntro ?? '',
    projectCategory: record?.projectCategory ?? '',
    beyondIntro: record?.beyondIntro ?? '',
    beyondItems: formatNoteLines(record?.beyondItems ?? []),
    sourceNote: record?.sourceNote ?? '',
  };
}
