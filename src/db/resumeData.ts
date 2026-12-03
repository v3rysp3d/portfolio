import type { ProfileInput } from '../models/Profile';
import type { ExperienceInput } from '../models/Experience';
import { ICT_EXPERIENCE } from './ictContent';

/**
 * Nathan's real profile + resume timeline (work, education, certifications).
 * The current role comes from `ictContent.ts`.
 * Shared by the seeder and the `load-resume` script so they never drift.
 */

export const RESUME_PROFILE: ProfileInput = {
  name: 'Nathan Burr',
  headline: 'AI Software Engineer',
  location: 'Auckland, New Zealand',
  email: 'nateyburr@gmail.com',
  bio:
    'I build LLM agents and the platforms around them, and put them into production. At Integrated ' +
    'Control Technology (ICT) I’m an AI Implementation Specialist in the AI-first Innovation team: ' +
    'the main developer of the Customer Portal and the creator of the Support Portal.\n\n' +
    'I’m based in Auckland, New Zealand, and graduated from Massey University in 2025 with a Bachelor ' +
    'of Science in Computer Science, finishing my final year with an A− average. In my own time I ' +
    'build across the stack — desktop and mobile apps, game mods, and systems software — in ' +
    'everything from TypeScript and Kotlin to Rust and C++.',
  githubUrl: 'https://github.com/v3rysp3d',
  linkedinUrl: 'https://www.linkedin.com/in/nathan-burr-028233193/',
  websiteUrl: null,
  resumeUrl: null,
};

export const RESUME_TIMELINE: ExperienceInput[] = [
  // ── Work ──────────────────────────────────────────────────────────────────
  ICT_EXPERIENCE,
  {
    kind: 'work',
    role: 'Bartender',
    company: 'New Brew Bar & Restaurant',
    location: 'Auckland, New Zealand',
    startDate: 'Apr 2022',
    endDate: 'Mar 2023',
    summary: 'Customer service and bartending.',
    highlights: [],
    url: null,
    sortOrder: 2,
  },
  // ── Education ───────────────────────────────────────────────────────────────
  {
    kind: 'education',
    role: 'BSc, Computer Science',
    company: 'Massey University',
    location: 'New Zealand',
    startDate: 'Feb 2023',
    endDate: 'Oct 2025',
    summary: 'Bachelor of Science majoring in Computer Science. Final-year average: A−.',
    highlights: [],
    url: null,
    sortOrder: 1,
  },
  {
    kind: 'education',
    role: 'NCEA Level 3',
    company: 'Kristin School',
    location: 'Auckland, New Zealand',
    startDate: '2017',
    endDate: '2021',
    summary: 'Secondary education with a focus on computer science.',
    highlights: [],
    url: null,
    sortOrder: 2,
  },
  // ── Certifications ──────────────────────────────────────────────────────────
  // (none yet — add via the admin panel)
];
