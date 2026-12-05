import { config } from '../config';
import { Database } from './Database';
import { ProfileRepository } from '../repositories/ProfileRepository';
import { ExperienceRepository } from '../repositories/ExperienceRepository';
import { RESUME_PROFILE, RESUME_TIMELINE } from './resumeData';

/**
 * One-off loader: replaces the profile and the entire resume timeline (work,
 * education, certifications) with the canonical data in `resumeData.ts`.
 *
 * Unlike the seeder, this OVERWRITES existing content — run it to refresh the
 * live database after editing `resumeData.ts`. Projects and skills are left
 * untouched. Run with `npm run load:resume`.
 */
function loadResume(): void {
  const database = new Database(config.databasePath);

  const profiles = new ProfileRepository(database.connection);
  const experiences = new ExperienceRepository(database.connection);

  profiles.upsert(RESUME_PROFILE);
  console.log('[load-resume] Profile updated.');

  experiences.replaceAll(RESUME_TIMELINE);
  console.log(`[load-resume] Replaced timeline with ${RESUME_TIMELINE.length} entries.`);

  database.close();
  console.log('[load-resume] Done.');
}

loadResume();
