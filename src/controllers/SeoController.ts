import type { Request, Response } from 'express';
import type { ProjectService } from '../services/ProjectService';
import type { WorkRecordService } from '../services/WorkRecordService';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Crawler infrastructure: robots.txt and a dynamic sitemap built from the
 * static public pages plus every visible project slug. Admin and interview
 * session/approval URLs are excluded — those are private by design.
 */
export class SeoController {
  constructor(
    private readonly projects: ProjectService,
    private readonly workRecord: WorkRecordService,
    private readonly siteUrl: string,
    private readonly labEnabled: boolean,
    private readonly interviewEnabled = true,
  ) {}

  robots = (_req: Request, res: Response): void => {
    res
      .type('text/plain')
      .send(
        [
          'User-agent: *',
          'Allow: /',
          'Disallow: /admin',
          'Disallow: /interview/review/',
          'Disallow: /interview/s/',
          'Disallow: /interview/chat',
          '',
          `Sitemap: ${this.siteUrl}/sitemap.xml`,
          '',
        ].join('\n'),
      );
  };

  sitemap = (_req: Request, res: Response): void => {
    const staticPaths = ['/', '/cv', '/projects'];
    if (this.interviewEnabled) staticPaths.push('/interview');
    if (this.workRecord.get()) staticPaths.splice(1, 0, '/work');
    if (this.labEnabled) staticPaths.push('/lab', '/lab/red-team');

    const entry = (path: string, lastmod?: string): string =>
      `  <url><loc>${escapeXml(this.siteUrl + path)}</loc>` +
      (lastmod ? `<lastmod>${escapeXml(lastmod)}</lastmod>` : '') +
      `</url>`;

    const urls = staticPaths.map((path) => entry(path));
    for (const project of this.projects.listVisible()) {
      urls.push(entry(`/projects/${project.slug}`, project.updatedAt.slice(0, 10) || undefined));
    }

    res
      .type('application/xml')
      .set('Cache-Control', 'public, max-age=3600')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          urls.join('\n') +
          `\n</urlset>\n`,
      );
  };
}
