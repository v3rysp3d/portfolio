import type { ExperienceInput } from '../models/Experience';
import type { ProjectInput } from '../models/Project';
import type { SkillInput } from '../models/Skill';
import type { WorkRecordInput } from '../models/WorkRecord';

/**
 * Nathan's record of his work at ICT, compiled 4 December 2026. The wording
 * and every number come from his own highlights document — edit the content
 * in the admin panel, not here, once it has been seeded.
 */

export const ICT_COMPANY = 'Integrated Control Technology (ICT)';

/** Category that ties the six case-study projects to the work record. */
export const ICT_PROJECT_CATEGORY = 'ICT';

export const ICT_LEDE =
  'One of four engineers in ICT’s AI-first Innovation team. I am the main developer of the ' +
  'Customer Portal, where ICT’s partners and installers order, and the creator of the Support ' +
  'Portal, ICT’s own ticketing system, which I designed and built from the ground up. Along the ' +
  'way I took on sign-in and onboarding, the MyICT retirement, AI agents and production releases.';

/**
 * How the role has grown, from the owner's CV. One timeline entry covers the
 * whole time at ICT rather than one entry per title.
 */
export const ICT_PROGRESSION =
  'Joined in August 2025 as Associate AI Software Engineer — Rust and AI-assisted development, ' +
  'including rewriting existing systems in Rust — moving from part-time to full-time. In the ' +
  'Innovation team from November 2025, and AI Implementation Specialist from April 2026: promoted ' +
  'within 8 months.';

/** The single ICT timeline entry: current title, progression, lede and the six CV bullets. */
export const ICT_EXPERIENCE: ExperienceInput = {
  kind: 'work',
  role: 'AI Implementation Specialist, Innovation team',
  company: ICT_COMPANY,
  location: 'Auckland, New Zealand',
  startDate: 'Aug 2025',
  endDate: null,
  summary: `${ICT_PROGRESSION}\n\n${ICT_LEDE}`,
  highlights: [
    'Main developer of ICT’s Customer Portal, taking it from early build to company-wide launch in 2026: orders straight into SAP, live stock and pricing, card payments across four selling companies, and an AI purchase-order reader.',
    'Designed and built ICT’s in-house support ticketing system from the ground up to replace Zendesk: web, WhatsApp and email channels, team inboxes, two-way Zendesk sync and AI-assisted triage.',
    'Delivered the customer-facing parts of retiring ICT’s legacy licensing server, plus the switch-off monitoring dashboard and the customer communications.',
    'Merged more than 1,000 pull requests across 22 codebases in nine months, as one of four engineers in an AI-first team.',
    'Stepped in as acting team lead, and own coordinated production releases of up to 12 services.',
    'Built new-company onboarding with live company-register checks in Australia, the UK, New Zealand and the EU.',
  ],
  url: null,
  sortOrder: 1,
};

export const ICT_WORK_RECORD: WorkRecordInput = {
  title: 'Nathan Burr at ICT',
  meta: 'AI Implementation Specialist, Innovation team · in the team since November 2025',
  lede: ICT_LEDE,
  figures: [
    { value: '1,083', label: 'pull requests merged since March 2026' },
    { value: '22', label: 'codebases contributed to' },
    { value: '107', label: 'production deployment changes shipped' },
    { value: '12', label: 'services in my largest single release (Dec 2026)' },
  ],
  chartTitle: 'Output climbed all year, peaking at 229 merges in October',
  chartSubtitle: 'Pull requests merged per month, with what each month delivered',
  months: [
    { label: 'Mar', count: 7, caption: 'Portal orders go straight into SAP', partial: false },
    {
      label: 'Apr',
      count: 61,
      caption: 'Support Portal designed and started from scratch; AI reads customer POs',
      partial: false,
    },
    {
      label: 'May',
      count: 50,
      caption: 'Customer Portal live in production, with card payments',
      partial: false,
    },
    { label: 'Jun', count: 127, caption: 'WhatsApp support channel', partial: false },
    {
      label: 'Jul',
      count: 138,
      caption: 'Customer sign-up; AI agent hand-over to people',
      partial: false,
    },
    { label: 'Aug', count: 133, caption: 'Customer Portal 2.0 released', partial: false },
    {
      label: 'Sep',
      count: 145,
      caption: 'Company-wide launch: ordering moves to the portal',
      partial: false,
    },
    {
      label: 'Oct',
      count: 229,
      caption: 'MyICT switched off; trusted to merge and ship my own work',
      partial: false,
    },
    {
      label: 'Nov',
      count: 166,
      caption: 'Acting team lead; new Support Portal live for customers',
      partial: false,
    },
    { label: 'Dec', count: 27, caption: '12-service release (month to 4 Dec)', partial: true },
  ],
  chartNote:
    'Counted from Azure DevOps on 4 December 2026. Work on GitHub and anything before March 2026 ' +
    'is not included, so the real totals are higher.',
  builtIntro:
    'Six areas of ICT’s customer and staff platform, described by what they do for people rather ' +
    'than how the code works.',
  projectCategory: ICT_PROJECT_CATEGORY,
  beyondIntro: 'Ownership, leadership and work with the wider business.',
  beyondItems: [
    {
      title: 'Acting team lead',
      body: 'Stepped in to run the Innovation team while the lead was away: set the week’s priorities, directed teammates’ work and delivered the key deadline.',
    },
    {
      title: 'Trusted to ship on my own',
      body: 'Since October 2026 I merge, test and release my own work without waiting on the lead’s review.',
    },
    {
      title: 'Production releases',
      body: 'Run coordinated releases of up to 12 services at once, checking each one is the exact build already tested.',
    },
    {
      title: 'Reviewing and delegating',
      body: 'Review teammates’ designs, such as a new credential portal, and hand out clear, prioritised work lists.',
    },
    {
      title: 'Housekeeping',
      body: 'Swept the team’s documentation for secrets and personal data, and cleared 179 dead code branches.',
    },
    {
      title: 'Working with leadership',
      body: 'Work directly with the VP of Customer Operations, the VP and GM for the US, Finance and Tech Support on what they need.',
    },
    {
      title: 'Launch guide',
      body: 'Wrote the customer quick-start guide that went out with the US ordering-launch email in November 2026.',
    },
    {
      title: 'Research',
      body: 'Wrote the options paper on replacing ICT’s phone system, with a recommendation for the team lead.',
    },
    { title: 'Pricing analysis', body: 'Proposed a freight pricing model for Canada.' },
    {
      title: 'Access and roles',
      body: 'Set up production roles for team managers, compliance officers and admins, and helped agree the staff access matrix.',
    },
  ],
  sourceNote:
    'Compiled 4 December 2026 from Azure DevOps pull requests, the Innovation team’s work record ' +
    'and my own work notes.',
};

interface CaseStudy {
  slug: string;
  title: string;
  summary: string;
  role: string | null;
  period: string | null;
  bullets: string[];
}

const CASE_STUDIES: CaseStudy[] = [
  {
    slug: 'ict-customer-portal',
    title: 'Customer Portal',
    summary: 'ICT’s online ordering site for partners and installers',
    role: 'Main developer',
    period: null,
    bullets: [
      'Took it from early build to production in May 2026, version 2.0 in August, and the company-wide launch in September, when customer ordering moved off email.',
      'Orders go straight into SAP, with live stock, pricing, order history and one-click reorder.',
      'AI purchase-order reader: drop a customer’s PO and the order fills itself in.',
      'Card payments across four ICT selling companies, with sales tax, receipts, payment links and records Finance can reconcile.',
      'Dispatch workspace for the warehouse, freight rules, drop-ship, collection and US own-carrier shipping.',
      'Deal registration linked to Salesforce, a guided tour for new users, and company owners managing their own people.',
    ],
  },
  {
    slug: 'ict-support-portal',
    title: 'Support Portal',
    summary: 'ICT’s own ticketing system, built to replace Zendesk',
    role: 'Designed and built from the ground up',
    period: null,
    bullets: [
      'Designed it in April 2026 and built it from scratch. I own it end to end, from product decisions to production.',
      'WhatsApp support with regional desks, photos and voice notes, and hand-over between AI and people.',
      'One ticket for every channel: web, WhatsApp, email and Zendesk, with two-way Zendesk sync.',
      'Redesigned customer experience, live in November 2026.',
      'Team inboxes, global search, solved-ticket emails, response-time policies and canned replies.',
      'Escalation paths to R&D, the Cyber team’s compliance queue and a Dispatch queue for Customer Operations.',
    ],
  },
  {
    slug: 'ict-sign-in-and-onboarding',
    title: 'Sign-in and onboarding',
    summary: 'ICT Identity, the single sign-on behind every portal',
    role: null,
    period: null,
    bullets: [
      'New-company onboarding with live company-register checks in Australia, the UK, New Zealand and the EU, and an approvals queue for Finance.',
      'Account requests, owner invites and owner requests, so customers can get access without emailing staff.',
      'Teams, company hierarchy and a full audit trail of who changed what.',
      'Non-trading accounts for Canadian architects and engineers, in production by the agreed date.',
      'A read-only Tech Support role, now used by 11 support staff.',
    ],
  },
  {
    slug: 'ict-myict-retirement',
    title: 'MyICT retirement',
    summary: 'Switching off ICT’s legacy licensing server, October 2026',
    role: null,
    period: 'October 2026',
    bullets: [
      'Built the customer serial-number view and the installer and certification admin in the new Product Portal, both on the critical path.',
      'Built the cutover monitoring dashboard and ran the shift roster for switch-off day.',
      'Wrote the customer communications ourselves when no marketing help was available.',
      'Followed up with licence reports, care-plan visibility, named staff roles and a guided tour.',
    ],
  },
  {
    slug: 'ict-ai-agents',
    title: 'AI agents',
    summary: 'Robby (orders), Tony (support) and Ask Jarvis (Teams)',
    role: null,
    period: null,
    bullets: [
      'My unit tests for Robby, ICT’s order-capture agent, were the first merged pull request in the team’s repositories (December 2025).',
      'Brought Robby into the Customer Portal as a chat assistant that builds carts and quotes, and hands over to a person when it should.',
      'Wired Tony, the support agent, into tickets so staff can accept or reject its suggested replies.',
      'Deployed the Ask Jarvis Teams bot to the development environment.',
    ],
  },
  {
    slug: 'ict-data-and-integrations',
    title: 'Data and integrations',
    summary: 'Connecting the portals to SAP, Salesforce, Stripe and Zendesk',
    role: null,
    period: null,
    bullets: [
      'Secure service-to-service links so portals read SAP and Salesforce data without direct database access.',
      'Salesforce opportunities and partner tiers shown in the portals, so service matches partner level.',
      'A safe write path into Zendesk for the Support Portal.',
      'Fixes to the SAP data sync that stopped stale and missing order data.',
    ],
  },
];

/** The six "What I built" areas as projects; `sortOrder` is assigned by the caller. */
export const ICT_PROJECTS: Array<Omit<ProjectInput, 'sortOrder'>> = CASE_STUDIES.map((study) => ({
  slug: study.slug,
  title: study.title,
  summary: study.summary,
  description: study.bullets.map((bullet) => `- ${bullet}`).join('\n'),
  role: study.role,
  period: study.period,
  techStack: [],
  category: ICT_PROJECT_CATEGORY,
  repoUrl: null,
  demoUrl: null,
  imageUrl: null,
  // Not "featured": they are shown under the work record, which leaves the
  // featured slots on the home page and CV to personal projects.
  featured: false,
  visible: true,
}));

/**
 * The skills list from the highlights. Skills already present under the same
 * name are left alone; "TypeScript and React" is covered by the two existing
 * entries, which are created here too if either is missing.
 */
export const ICT_SKILLS: Array<Omit<SkillInput, 'sortOrder'>> = [
  { name: 'Rust', category: 'Languages' },
  { name: 'TypeScript', category: 'Languages' },
  { name: 'React', category: 'Frameworks & Libraries' },
  { name: 'PostgreSQL', category: 'Data & Embedded' },
  { name: 'AWS', category: 'Cloud & DevOps' },
  { name: 'SAP integration', category: 'AI & Integrations' },
  { name: 'Salesforce', category: 'AI & Integrations' },
  { name: 'Stripe', category: 'AI & Integrations' },
  { name: 'Zendesk', category: 'AI & Integrations' },
  { name: 'WhatsApp Business', category: 'AI & Integrations' },
  { name: 'AI agents', category: 'AI & Integrations' },
  { name: 'Claude Code', category: 'AI & Integrations' },
  { name: 'Spec-first design', category: 'Practices' },
];
