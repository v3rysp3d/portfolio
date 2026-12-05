import type { SqliteConnection } from '../db/Database';

/** Ledger of the one-off content packs the seeder has applied. */
export class ContentPackRepository {
  constructor(private readonly db: SqliteConnection) {}

  isApplied(name: string): boolean {
    return this.db.prepare('SELECT 1 FROM content_packs WHERE name = ?').get(name) !== undefined;
  }

  markApplied(name: string): void {
    this.db.prepare('INSERT OR IGNORE INTO content_packs (name) VALUES (?)').run(name);
  }
}
