#!/usr/bin/env node
/**
 * Automated accessibility check (WCAG 2.2 A and AA rules from axe-core) of the main pages for each role.
 *
 *   npm run seed:demo && npm start            # in one terminal
 *   node scripts/a11y-audit.mjs               # in another
 *
 * Options (environment): BASE_URL (default http://localhost:3000), CHROME (path to a Chrome/Chromium binary,
 * otherwise Playwright's own browser), TEACHER / STUDENT / ADMIN as "login:password".
 * Automated checks find roughly a third of accessibility problems; see ACCESSIBILITY.md for the manual checks.
 */
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const base = process.env.BASE_URL ?? 'http://localhost:3000';
const creds = (v, d) => (process.env[v] ?? d).split(':');
const [tLogin, tPass] = creds('TEACHER', 'teacher:teacher123');
const [sLogin, sPass] = creds('STUDENT', 'student1:student123');
const [aLogin, aPass] = creds('ADMIN', 'admin:admin12345');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const results = [];

async function check(page, label) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  results.push({ label, url: page.url().replace(base, ''), violations: r.violations, passes: r.passes.length });
}

async function session(login, pass, mobile = false) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await check(page, 'Sign in');
  await page.fill('#login', login);
  await page.fill('#password', pass);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return page;
}

const visit = async (page, path, label) => {
  await page.goto(base + path);
  await check(page, label);
};

// Teacher
{
  const p = await session(tLogin, tPass);
  const classes = await (await p.request.get(`${base}/api/classes`)).json();
  const docs = await (await p.request.get(`${base}/api/documents`)).json();
  for (const [path, label] of [
    ['/teacher', 'Teacher dashboard'],
    ['/teacher/classes', 'My Classes'],
    [`/teacher/classes/${classes.classes[0]?.id}`, 'Class detail'],
    ['/teacher/library', 'Presentations'],
    ['/teacher/live', 'Live Classroom'],
    ['/teacher/questions', 'Question Bank'],
    ['/teacher/activities', 'Student Activities'],
    ['/teacher/tools', 'Classroom Tools'],
    ['/teacher/quizzes', 'Quizzes'],
    ['/teacher/reports', 'Reports'],
    ['/teacher/reports?tab=students', 'Reports: students'],
    ['/teacher/cards', 'Response Cards'],
    ['/help', 'Help & User Manual'],
    ['/account', 'Account settings'],
  ])
    await visit(p, path, label);
  // A modal and the tutorial overlay.
  await p.goto(`${base}/teacher/questions`);
  await p.getByRole('button', { name: /new question/i }).first().click();
  await check(p, 'Question editor (modal)');
  await p.keyboard.press('Escape');
  // Classroom tools, full screen.
  await p.goto(`${base}/teacher/tools`);
  await p.getByRole('button', { name: /^Timer/ }).click();
  await p.waitForSelector('.ct-ring');
  await check(p, 'Tools: timer');
  await p.locator('.ct-tabs button', { hasText: 'Points' }).click();
  await p.waitForSelector('.ct-pcard');
  await check(p, 'Tools: points');
  await p.locator('.ct-tabs button', { hasText: 'Random picker' }).click();
  await check(p, 'Tools: random picker');
  await p.goto(`${base}/help`);
  await p.getByRole('button', { name: /^start$/i }).first().click();
  await p.waitForSelector('.tour-card');
  await check(p, 'Interactive tutorial');
  await p.keyboard.press('Escape');
  // A live lesson, presenter view.
  if (classes.classes[0] && docs.documents[0]) {
    const s = await (await p.request.post(`${base}/api/sessions`, { data: { classId: classes.classes[0].id, documentId: docs.documents[0].id } })).json();
    if (s.session) {
      await visit(p, `/session/${s.session.id}`, 'Presenter (live lesson)');
      await p.request.post(`${base}/api/sessions/${s.session.id}/end`);
    }
  }
}

// Student (phone size)
{
  const p = await session(sLogin, sPass, true);
  for (const [path, label] of [
    ['/student', 'Student home (phone)'],
    ['/join', 'Join a session (phone)'],
    ['/student/activities', 'My Activities (phone)'],
    ['/student/feedback', 'My Feedback (phone)'],
    ['/student/progress', 'My Progress (phone)'],
    ['/help', 'Help (phone)'],
  ])
    await visit(p, path, label);
  const mine = await (await p.request.get(`${base}/api/my/assignments`)).json();
  if (mine.assignments?.[0]) {
    await p.goto(`${base}/student/activities/${mine.assignments[0].id}`);
    await p.waitForSelector('.wp-page');
    await check(p, 'Activity workspace (phone)');
  }
}

// Administrator
{
  const p = await session(aLogin, aPass);
  for (const [path, label] of [
    ['/admin', 'Admin overview'],
    ['/admin/users', 'Users'],
    ['/admin/classes', 'Classes'],
    ['/admin/reports', 'Usage report'],
    ['/admin/activity', 'Activity log'],
    ['/admin/settings', 'School settings'],
  ])
    await visit(p, path, label);
}

await browser.close();

let total = 0;
console.log('| Page | Rules passed | Problems |\n|---|---|---|');
for (const r of results) {
  const n = r.violations.reduce((k, v) => k + v.nodes.length, 0);
  total += n;
  console.log(`| ${r.label} | ${r.passes} | ${n ? r.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length})`).join(', ') : 'none'} |`);
}
for (const r of results)
  for (const v of r.violations) {
    console.log(`\n## ${r.label}: ${v.id} (${v.impact})\n${v.help}\n${v.helpUrl}`);
    for (const n of v.nodes.slice(0, 5)) console.log(`- ${n.target.join(' ')}\n  ${n.failureSummary?.split('\n').slice(1).join(' ')}`);
  }
console.log(`\n${results.length} pages checked, ${total} problem${total === 1 ? '' : 's'} found.`);
process.exit(total ? 1 : 0);
