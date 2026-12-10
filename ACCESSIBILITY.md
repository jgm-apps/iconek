# Accessibility

Conek aims to meet **WCAG 2.2 level AA** in the teacher, student and administrator pages. This file records how it was tested, what was fixed and what is still limited. It is the source for an accessibility statement your school can publish.

## How it was tested

1. **Automated audit** (`npm run a11y`). `scripts/a11y-audit.mjs` signs in as a teacher (desktop), a student (phone size) and an administrator, opens 32 pages and states (including a dialog, a tutorial step, the live presenter and the student workspace) in Chrome, and runs [axe-core](https://github.com/dequelabs/axe-core) with the WCAG 2.0/2.1/2.2 A and AA rules. It exits with an error if anything is found, so it can run in CI.
2. **Keyboard and display checks** in Chrome with Playwright: skip link, focus order, focus trap and focus return in dialogs and tutorials, arrow keys in radio groups, reflow at 320 px wide (with and without the largest text size), and display settings following the account to another device.
3. **Manual review** of the code for names, roles and live regions, and of screenshots at each display setting.

```bash
npm run build && npm start            # or a running server
TEACHER=teacher:teacher123 STUDENT=student1:student123 ADMIN=admin:<password> npm run a11y
```

`BASE_URL` (default `http://localhost:3001`) and `CHROME` (path to a Chrome or Chromium binary) can also be set.

## Latest automated result

| Page | Rules passed | Problems |
|---|---|---|
| Sign in | 25 | none |
| Teacher dashboard | 24 | none |
| My Classes | 24 | none |
| Class detail | 26 | none |
| Presentations | 25 | none |
| Live Classroom | 24 | none |
| Question Bank | 25 | none |
| Student Activities | 24 | none |
| Quizzes | 21 | none |
| Reports | 29 | none |
| Reports: students | 28 | none |
| Response Cards | 24 | none |
| Help & User Manual | 26 | none |
| Account settings | 26 | none |
| Question editor (modal) | 27 | none |
| Interactive tutorial | 25 | none |
| Presenter (live lesson) | 25 | none |
| Sign in | 25 | none |
| Student home (phone) | 22 | none |
| Join a session (phone) | 25 | none |
| My Activities (phone) | 22 | none |
| My Feedback (phone) | 21 | none |
| My Progress (phone) | 29 | none |
| Help (phone) | 26 | none |
| Activity workspace (phone) | 25 | none |
| Sign in | 25 | none |
| Admin overview | 23 | none |
| Users | 23 | none |
| Classes | 23 | none |
| Usage report | 23 | none |
| Activity log | 23 | none |
| School settings | 23 | none |

32 pages checked, 0 problems found.

"Rules passed" counts the axe rules that applied to the page and passed.

## Problems found and fixed in this audit

| Problem | WCAG | Fix |
|---|---|---|
| Grey secondary text (`#64748b`) on light-grey panels was 4.3:1 | 1.4.3 | Darkened to `#5b6577` (≥ 4.6:1 on every surface) |
| Counts in segmented controls used opacity, dropping below 4.5:1 | 1.4.3 | Solid colour instead of opacity |
| Absent students in the presenter roster were too faint on the dark panel | 1.4.3 | Lighter text colour |
| Links inside paragraphs were identified by colour alone | 1.4.1 | Links in running text are underlined |
| QR codes (join, pairing, quiz lobby) had no text alternative | 1.1.1 | Each QR code has a title saying what it opens; the PIN is shown as text beside it |
| Chart bars were focusable images without the right roles | 4.1.2 | Charts are a labelled group; each bar is an image with a full description and also listed in a table view |
| Workspace page tabs had a tab list containing non-tab buttons | 4.1.2 | Tab list contains only the page tabs, each named "Page n" (and "has teacher feedback") |
| Dialogs did not keep keyboard focus inside or return it on close | 2.4.3 | Focus moves in, Tab cycles inside, Esc closes, focus returns to the button that opened it; dialogs are named by their heading |
| No way to skip the menu | 2.4.1 | "Skip to main content" link as the first Tab stop on every page |
| Range buttons on My Progress overflowed a 320 px screen | 1.4.10 | Segmented controls wrap |

## WCAG 2.2 AA checklist

| Principle | Result |
|---|---|
| **Text alternatives** (1.1.1) | Icons are hidden from screen readers or labelled; icon-only buttons have names; slides converted from files carry the page number as a name (the original text is not extracted, see limitations). |
| **Time-based media** (1.2) | Teachers' own videos play with the browser's controls. The app does not add captions; teachers should upload captioned video. |
| **Adaptable** (1.3) | Landmarks (navigation, main), one h1 per page, labelled form fields and fieldsets, real tables with headers, lists as lists. |
| **Distinguishable** (1.4) | Text contrast ≥ 4.5:1; links underlined in text; results use icons and words as well as colour (✓ ✗, "Correct!"); reflow at 320 px; text spacing; optional high contrast. |
| **Keyboard** (2.1) | Every control works with a keyboard. The presenter and quiz screens have single-key shortcuts only while those full-screen views have focus; they do not fire while typing. |
| **Enough time** (2.2) | Live question timers are optional ("No time limit"). In quiz games the teacher chooses the time for each question and can add 15 seconds or wait on the results screen; self-paced challenges run until a deadline the teacher sets. Reduce motion turns off animations. |
| **Seizures** (2.3) | Nothing flashes. |
| **Navigable** (2.4) | Skip link, visible focus outline, logical focus order, headings and labels that describe purpose. |
| **Input modalities** (2.5) | Targets are at least 24 × 24 px; ordering answers can be changed with Move up / Move down buttons as well as by dragging; drawing has typed alternatives (see limitations). |
| **Readable / Predictable** (3.1–3.2) | Page language set; no change of context on focus; consistent navigation. |
| **Input assistance** (3.3) | Errors are described in words; nothing asks for the same information twice; no cognitive tests at sign-in (passwords can be pasted). |
| **Compatible** (4.1) | Valid roles, names and states; toasts and live counts use polite live regions. |

## Display settings

Every user can set, in **Account Settings → Display and accessibility**: text and button size (Standard, Large, Larger), high contrast, wider text spacing, always-underlined links and reduced motion. Settings are stored on the account, so they follow the user to any device, and are applied as soon as the app loads. The device's own "reduce motion" setting is followed by default.

## Interactive tutorials

Guided tours (6 for teachers, 1 for students, 1 for administrators) highlight the real controls. They are dialogs with a focus trap, Esc to stop, Back and Next, a text note when the highlighted item is not on screen, and nothing is created or changed. Completion is saved per user.

## Known limitations

- **PDF manuals are not tagged PDFs.** They have a title, language, bookmarks, a linked contents page and real text (searchable, copyable), but no structure tags, so a screen reader reads them as plain text. The same content is available as accessible HTML in **Help & User Manual**, which is the version to use with assistive technology.
- **Drawing, the graph tool and annotations need sight and fine pointer control.** Teachers can choose question types with typed or multiple-choice answers for students who need them; the workspace has a text tool, typed maths and typed graph equations.
- **Slides converted from PowerPoint, Word and PDF are images.** Their text is not exposed to screen readers. Teachers should share the original file or speaker notes with students who use one.
- **The live presenter and quiz host screens are dark, full-screen views** designed for projection. They pass the audit, but they do not follow the light high-contrast setting.
- **Quiz sounds** are not captioned. They are only on the host screen and carry no information that is not also on screen.
- **Camera scanning of response cards** requires sight to aim the camera; answers can also be entered on devices.
- Tested in Chrome with axe-core and keyboard checks. The app has not yet been tested by people who use screen readers (NVDA, JAWS, VoiceOver, TalkBack) or switch access; we recommend that before relying on it for a student who does.
