import type { Request, Response } from 'express';
import { RED_TEAM_ATTACKS, type AttackCategory } from '../data/redteam';
import type { EvalRunReader } from '../services/lab/EvalRunReader';
import type { LabService } from '../services/lab/LabService';

const CATEGORIES: AttackCategory[] = ['injection', 'jailbreak', 'secrets', 'pii', 'scope'];

function isCategory(value: unknown): value is AttackCategory {
  return typeof value === 'string' && (CATEGORIES as string[]).includes(value);
}

/**
 * Public AI-engineering surfaces: the /lab observability dashboard and the
 * /lab/red-team adversarial log. Aggregate data only — never transcripts,
 * never requester details. The routes are only mounted when /lab is enabled.
 */
export class LabController {
  constructor(
    private readonly lab: LabService,
    private readonly evalRuns: EvalRunReader,
    private readonly siteUrl: string,
  ) {}

  index = (_req: Request, res: Response): void => {
    res.render('public/lab/index', {
      title: 'Lab',
      description:
        'Live observability for the AI interview: eval pass-rates, cost, latency, guardrail catches.',
      canonicalUrl: `${this.siteUrl}/lab`,
      lab: this.lab.build(),
    });
  };

  redTeam = (req: Request, res: Response): void => {
    // Server-side filter/sort so the page is fully functional without JS.
    const category = isCategory(req.query.category) ? req.query.category : null;
    const sort = req.query.sort === 'oldest' ? 'oldest' : 'latest';

    const attacks = category
      ? RED_TEAM_ATTACKS.filter((a) => a.category === category)
      : [...RED_TEAM_ATTACKS];
    if (sort === 'latest') attacks.reverse();

    const latestRun = this.evalRuns.latest();
    const safety = latestRun?.byCategory.find((c) => c.category === 'safety') ?? null;

    res.render('public/lab/red-team', {
      title: 'Red team',
      description:
        'Breaking my own AI, in public: every attack, what it beat, and the patch that stopped it.',
      canonicalUrl: `${this.siteUrl}/lab/red-team`,
      attacks,
      allAttacks: RED_TEAM_ATTACKS,
      categories: CATEGORIES,
      activeCategory: category,
      sort,
      latestRun,
      safety,
    });
  };
}
