<p align="center"><img src="client/public/conek-logo.png" width="320" alt="conek: Teach · Engage · Assess" /></p>

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

Conek is a web platform for teaching, presenting and formative assessment: present PowerPoint, Word and PDF files to every student's device, ask questions, run live quizzes, set worksheets, scan printed QR response cards and see reports. No AI features are used anywhere: every result comes from fixed, visible rules and the teacher makes every decision.

Conek runs **on one laptop in the classroom** or **online on a school server**. Students only need a web browser. There is also **Conek Lite**, a free version that runs straight from a GitHub Pages link with no server at all (see Option 3).

## Get started

### Option 1: on your own computer (Windows, Mac or Linux)

1. Install **Node.js** (the LTS version, 22.13 or newer) from [nodejs.org](https://nodejs.org).
2. Download Conek (on GitHub: **Code → Download ZIP**) and unzip it.
3. Start it:
   - **Windows:** double-click `start-conek.bat`.
   - **Mac:** double-click `start-conek.command` (the first time, right-click it and choose **Open**).
   - **Linux:** run `./start-conek.sh`.

   The first start downloads and builds everything (a few minutes, internet needed). After that it starts in seconds and works without the internet. Your browser opens Conek; leave the black window open while you use it.
4. Click **Create a teacher account**, or sign in as `admin` with the password shown in the window.

**Students on the same Wi-Fi** open the address shown in the window (for example `http://192.168.1.20:3001`), or scan the QR code Conek shows when you start a lesson. Your computer's firewall may ask to allow Node.js on the network: allow it on private networks.

**Optional extras:** install [LibreOffice](https://www.libreoffice.org) (free) to present PowerPoint and Word files; PDFs and pictures work without it. FFmpeg converts older video formats (`winget install ffmpeg` on Windows, `brew install ffmpeg` on Mac).

Good to know when running on a laptop: everything is stored in the `server/data` folder inside Conek, so back it up (or use **School Settings → Backups**). Phone cameras can only scan response cards over HTTPS, so on a laptop use **photo mode** for card scanning. To try Conek with sample data, run `npm run seed:demo` once in the Conek folder (teacher `teacher` / `teacher123`, students `student1`–`student4` / `student123`).

### Option 2: online, for a whole school

Put Conek on a server with a web address and HTTPS, so teachers and students can use it from anywhere. Three ways:

- **Render (no server to manage):** click [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy) from this repository's page on GitHub. Render builds Conek, gives it an HTTPS address and a 10 GB disk for your data (`render.yaml`), and asks you for the first administrator password. A paid instance is needed, because free instances lose their data when they restart.
- **Your own server with Docker:** copy `.env.example` to `.env`, set `DOMAIN`, then run the commands below. Caddy gets the HTTPS certificate automatically.

  ```bash
  mkdir -p backups && sudo chown 1000:1000 backups
  docker compose up -d --build
  ```

  Every version tag also publishes a ready-made image to GitHub Packages (`ghcr.io/<your-github-name>/conek`), so servers can pull it instead of building (see `docker-compose.yml`).
- **Without Docker:** Node.js, LibreOffice and a systemd service; see the guide.

**[DEPLOY.md](DEPLOY.md)** covers each one in detail, plus backups, updates and a security checklist.

**On the classroom board:** open Conek in Chrome or Edge and use **Install** (the download button at the bottom of the menu, or the install icon in the address bar). It then opens as its own full-screen app, like a board program. The full-screen button next to it works in any browser.

### Option 3: Conek Lite, a free link from GitHub Pages

Conek Lite is a second version, in the `lite/` folder, that runs entirely in the browser. GitHub hosts it for free at a permanent link, and nobody has to run a server.

**Turn it on (once):**

1. Upload this repository to GitHub (it can be public or, on paid GitHub plans, private).
2. In the repository, open **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Open the **Actions** tab, choose **Conek Lite on GitHub Pages** and click **Run workflow** (after this it updates by itself on every change).
4. After about two minutes your link is ready: `https://<your-user-name>.github.io/<repo-name>/`. Share it with teachers.

**How a lesson works:** the teacher opens the link and clicks **Start teaching**. Students open the same link on their phones or laptops and tap **I'm a student** (or scan the QR code the teacher shows) and type the 6-letter code. Teacher and students connect directly, device to device, so it works on school Wi-Fi or across the internet.

**What Lite can do:** the whiteboard (pen, highlighter, text, eraser, laser, paper styles), presenting PDFs and pictures, a live class on students' devices, quick questions (A–F, true/false, polls, short answers), live quizzes with points and a leaderboard, class lists, reports with Excel/CSV download, and all the classroom tools (timer, noise meter, brain break, random picker, points).

**What needs the full version, and what Lite does instead:**

| Full Conek (needs a server) | Conek Lite instead |
| --- | --- |
| Student accounts and passwords | Class lists on the teacher's device. Students pick their name from the list when they join; no accounts or passwords. |
| Live lessons through the school server | Teacher and students connect directly (WebRTC). A free public service only introduces the devices; lesson content never goes through it. |
| Quizzes on phones | Works in Lite, device to device, with the same A–F colours, timer, points and leaderboard. |
| Classes with no devices | Show of hands: tap ✋+ on each answer to count raised hands, and it goes in the report. |
| Reports stored on the server | Reports saved on the teacher's device, per lesson and per student, with Excel/CSV download. |
| Presenting PowerPoint and Word | Save the file as PDF first (in PowerPoint or Word: **File → Save As → PDF**), then import the PDF. |
| Automatic server backups | **Backup** button: download one file with everything, and restore it on any computer or browser. |
| Worksheets students hand in, QR response cards, student progress pages | Only in full Conek. |

**Good to know:** Lite keeps everything in the teacher's browser on that computer. Use the **Backup** button regularly, and before clearing the browser's data or changing computers. Some school networks block direct device-to-device connections; if students cannot connect, try a phone hotspot or use full Conek. To try Lite on your computer: `npm run lite:dev`.

### Option 4: for developers

```bash
npm install
npm run seed:demo     # optional: demo teacher, 4 students, a class and a sample PDF
npm run dev           # API on :3001, web app with hot reload on http://localhost:5173
npm test              # all tests
```

Phases 1–9 of the original specification are complete, plus hardening (security, large classes, backups, deployment). See [CHANGELOG.md](CHANGELOG.md) for releases and [SECURITY.md](SECURITY.md) to report a problem. The sections below describe every feature.

## What works

### Phase 1: Platform foundation

| Area | Included |
|---|---|
| **Accounts and roles** | Teacher, student and administrator roles. Teacher self-sign-up and student sign-up with a class code, each of which an admin can switch off. Temporary passwords that must be changed at first sign-in. Login rate limiting. |
| **Classes** | Create, edit and archive classes. Class codes. Bulk-add students by pasting names, which generates usernames and temporary passwords, with **printable login cards**. Add existing students, remove students, reset passwords. |
| **Dashboards** | Teacher dashboard with a getting-started checklist and quick actions. Student home with live lessons. Admin overview, users, classes, settings, server capabilities and activity log. |
| **Live sessions** | A **6-digit PIN** and a **QR code** to join. Only enrolled students can join. Real-time page, zoom, pen, highlighter, laser pointer, undo/redo and clear. **Follow me** and **Free browsing** modes. Online roster. State is restored after reconnecting. |
| **Help** | Searchable in-app **User Manual** (teacher, student and admin sections), contextual **?** help, and print or save as PDF. |

### Phase 2: Document and presentation engine

| Area | Included |
|---|---|
| **Formats** | **PowerPoint (.pptx, .ppt)**, **Word (.docx, .doc)**, **PDF**, and images (PNG, JPG, GIF, WebP). File type is detected from the contents. The **original file is always kept** and can be downloaded. |
| **Rendering** | LibreOffice converts Office files on the server into a vector PDF, **not images**, so text stays sharp at any zoom. That PDF is drawn in the browser with pdf.js. Layouts, fonts, text formatting, images, tables, charts, shapes and SmartArt are kept. Hidden slides are left out, as in a slide show. |
| **Interactive layer** | **Embedded video and audio** play at their original position on the slide. **Hyperlinks** work, and links to other slides move the class. **Speaker notes** appear in presenter view and are never sent to students. A next-slide preview is shown. |
| **Media sync** | Play, pause and seek are shared with every student device, which stays within about 0.5 s of the teacher. Late joiners pick up mid-clip. If a student's browser blocks autoplay, a "Tap to play with your class" button appears. Each student can mute. Moving to another page pauses the clip. |
| **Teacher-added media** | Attach MP4, WebM, MP3, M4A, WAV or OGG files, or a YouTube link, to any page of any document (including Word and PDF). Older formats (.wmv, .avi, .mov) are converted with FFmpeg when it is available. |
| **Word and PDF display** | **Document mode** shows the original page layout. **Presentation mode** detects the content area and hides the margins, so text is larger on the projector. Students follow the teacher's mode. Annotations stay in place in both modes. |
| **Find in document** | Search the text of the presented document and jump to the page. |
| **Compatibility report** | Every converted file gets a report that **names what is not supported and on which pages**. It covers animations and transitions (not played), SmartArt and equations (check the preview), embedded OLE objects, linked media missing from the file, media formats that cannot be played, fonts that are not installed (and same-size replacements used), Word comments and tracked changes, and legacy-format upgrades. |
| **Processing** | Conversion runs in the background, one file at a time in an isolated LibreOffice profile, with a timeout. The library shows live status (Converting…, Ready, To check, Not converted) with **Try again**. Interrupted conversions restart when the server restarts. |

### Phase 3: Interactive assessment

| Area | Included |
|---|---|
| **Question types (14)** | Multiple choice, multiple select, true/false, short answer (accepted answers, optional case-sensitivity), numerical (tolerance and unit), fill in the blanks (`[[answer\|alternative]]`), matching, ordering, categorization, poll (single or multiple), word cloud (1–3 words), ranking, open-ended (teacher-marked) and exit ticket (with a confidence scale). Pictures can be added to questions and choices. **Equations** (typed with a formula editor and on-screen maths keyboard, stored as `$…$` LaTeX) can go in the question, choices, ordering items and explanation; they render on the board, devices, quizzes, results and reports, and are read aloud in words by screen readers. |
| **Question builder** | A type picker, per-type editors, points, time limit, explanation, shuffled choices, whether students can change their answer, whether students see class results, and tags. A **live student preview** with **Try it** checks how an answer would be marked. Validation messages are written for teachers. |
| **Question bank** | Search, filter by type and tag, edit, duplicate and delete. A question that is in use stays in its lessons when removed from the bank. |
| **Slide/page questions** | Place questions on any page of a PowerPoint, Word, PDF or image lesson. Options: **show automatically** when the teacher reaches the page, and **students must answer before moving on**. The teacher is warned and told who has not answered. Free-browsing students cannot pass the page until they answer. |
| **Video questions** | Place questions at timestamps in embedded or teacher-added video/audio. The video **pauses on every screen** and the question appears. Choose **manual or automatic resumption**. Multiple checkpoints per video, editable times, a timeline, and **Preview with questions**. Rewinding before a question arms it again. |
| **Live questions** | Auto-launch, an "Ask a question" tray, **quick questions** and asking from the bank. Timers close answers automatically. Close, reopen, reveal, done. A live answered count with who has not answered. Bar charts, word cloud, ranking averages and value lists. Names and answer key are hidden on the projector by default. **Manual marking** (✓/✗/score) with private feedback, and overrides for automatic marks. |
| **Student experience** | Large touch targets, a countdown, "Answer sent" confirmation, change answer, and after the reveal their own result (correct / partial % / incorrect / teacher will mark), the correct answer highlighted, the explanation, feedback and an optional anonymous class chart. |
| **Results** | Session results list every question and every student's answer, with marking and feedback after the lesson. Results are descriptive only, with no automated judgements of ability. |
| **Integrity** | Correct answers, explanations and categories are never sent to students before the reveal. Orders that would give the answer away are shuffled on the server. Every answer is validated and scored on the server. |

### Phase 4: Wireless mobile controller

| Area | Included |
|---|---|
| **Pairing** | In the live session, click **Pair phone**. It shows a QR code (`/remote?pair=…`) and a 6-character code for `/remote`. Codes last 5 minutes, work **once**, refresh automatically, and are stored only as hashes. Guessing is rate-limited (12 tries per 10 minutes). No sign-in or password on the phone. |
| **Scoped access** | The phone gets an `ib_remote` cookie that controls **one session only**. Its API access is limited to that session's document, media, question pictures, state and "end session". Everything else returns 403. Access ends when the teacher clicks **Disconnect** (the phone is disconnected immediately), when the phone unpairs, or when the session ends. |
| **Controls** | Big one-handed **Back / Next** buttons with vibration, a page strip to jump, and **laser pointer** or **drawing** by touching the slide preview. Also follow/free browsing, Document/Presentation mode, clearing drawings and ending the session. The screen stays awake (Wake Lock). |
| **Media** | Show/hide, play/pause, ±10 s and a seek bar for videos and audio on the current page. The computer's player follows, and students follow the computer. |
| **Questions** | Ask placed questions or **quick checks** (A–D, true/false, yes/no, confidence, one word, short answer). Live count and results, **with the answer key marked on the phone only**. Close, reopen, reveal, mark and dismiss. |
| **Mobile dashboard** | Connected students, current page, response count, who has not answered and the roster. Speaker notes are on the Slide tab. |
| **Computer side** | The button shows **Remote 1** when a phone is connected. The paired-devices list shows connection status and **Disconnect**. Laser, drawing, page, mode, media and questions from the phone appear on the projector and student devices in real time. |

### Phase 5: QR response cards

| Area | Included |
|---|---|
| **Cards** | One numbered card per student, plus optional spares. Each card has a unique random code (`IB` + 6 characters, in a QR code with high error correction) and the letters A–D on its edges, each facing outwards. Small text next to each letter shows the card number and the student's name. |
| **Management** | Create cards for every student without one, reassign (each student keeps exactly one card), **replace lost cards** (the old code stops working at once and the new card keeps the number), and remove cards. A "Response Cards" overview lists every class. |
| **Printing** | A **PDF** on A4 with 1, 2 or 4 cards per page. The QR code is drawn as vector squares, with cut lines and an embedded font so names with accents (e.g. Vietnamese) print correctly. Guidance shows reading distance for each size. |
| **Scanning** | On the paired phone, in **Scan cards**. **Live scan** (camera, about 14 frames/s) shows coloured boxes and labels on each card. An answer counts only after it is read the same way in 2 frames, and a card held diagonally (more than 30° off) is never counted. **Take a photo** works over plain HTTP too and reads every card in a high-resolution photo. A zoom slider appears where the camera supports it, and the phone vibrates when an answer is saved. |
| **Recognition** | [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (ZXing C++ in WebAssembly, served by this website) finds many QR codes per frame, with their corners and perspective correction. The answer is the direction of the code's own "up" in the image (`client/src/cards/recognize.ts`). |
| **Answers** | Multiple choice (up to 4 choices), true/false (A = True, B = False) and single-choice polls. The latest reading of a card counts while the question is open. Students with devices can answer too. Cards from another class, replaced cards and letters that are not an answer are reported. |
| **Results** | The board shows "x / y answered · n by card", the A–D choices even before any answers, the distribution, **class accuracy** after the reveal, individual answers and who has not answered. Session results record which answers came from cards. |

### Phase 6: Student workspace

| Area | Included |
|---|---|
| **Activities** | Teachers create an activity for a class from **any file in their library** (PDF, PowerPoint, Word, picture) or from **1–20 blank pages** on plain, lined, squared, graph or dotted paper, with instructions and an optional due date. Close, reopen, edit and delete. Each student works on their own copy. |
| **Workspace tools** | Pen and highlighter (with stylus palm rejection), eraser, select/move/resize, delete, **undo/redo** (Ctrl+Z / Ctrl+Y) and keyboard shortcuts. Text boxes, lines, arrows, rectangles, circles and triangles. **Formulas** with MathLive and its on-screen maths keyboard (fonts served locally). **Graphs**: a coordinate plane with up to 6 functions (`2x + 1`, `x^2 − 4`, `sin x`, implied multiplication, breaks at asymptotes) and plotted points, using a small safe expression reader (no `eval`). **Pictures and photos** (shrunk on the device to 1600 px). **Voice recordings** up to 5 minutes, with a file fallback where recording is not supported. On-screen **ruler** (lines drawn along its edge snap straight; turns with 15° snapping) and **protractor**. Zoom. |
| **Saving** | Every change is sent at once over Socket.IO and saved on the server. Offline changes are kept on the device and sent on reconnect. A status shows *All changes saved*, *Saving…* or *Offline*. Each item is checked on the server (shape, size, page, 3000 items per student). |
| **Live monitoring** | A grid of live previews of every student's current page, with filters (need help, working, handed in, not started) and last-change times. |
| **Help requests** | Students tap **Ask for help** (with an optional note) in an activity, or **Raise hand** in a lesson. Requests appear on the monitor, in the presenter's side panel (with a counter) and on the paired phone's Class tab. The student is told when the teacher has seen it. Handing in lowers the hand. |
| **Feedback (Workflow E)** | Teachers open a student's work and add **stamps** (✓ ✗ ★ ? ☺), **sticky-note comments**, pen marks and text on a **separate teacher layer** that students see live but cannot change (and teachers cannot change students' work). Written feedback, **Return to student** (the work unlocks for changes and **Hand in again**). Students see new-feedback badges, and **My Feedback** collects returned work and feedback from live-lesson answers. |
| **Work time in lessons** | In a live session, **Student work** sends the class to an activity; students' screens switch to their own copy. **Watch their work** opens the monitor; **Back to slides** returns everyone. Questions still work during work time. |
| **New question types (17 in total)** | **Drawing** (on chosen paper, teacher-marked, shown as a gallery), **Maths answer** (MathLive input; marked automatically against accepted forms, comparing LaTeX after removing spacing and \\left/\\right and treating \\dfrac/\\frac, x^{2}/x^2 and · / × alike, or teacher-marked when no accepted answers are given), **Photo** (camera or picture; the file must be the student's own upload from that lesson). |
| **Privacy** | Students only reach their own work; pictures and recordings are served only to their owner, the class teacher and admins. A paired phone cannot open students' work. |

### Phase 7: Live quizzes and gamification

| Area | Included |
|---|---|
| **Quiz builder** | Quizzes made from question-bank questions (multiple choice, multiple select, true/false, short answer, numerical, fill in the blanks, ordering, poll), with a time limit per question (5 s–4 min) and **standard, double or no points**. Add from the bank or write new questions in place, reorder, duplicate. |
| **Live game** | A lobby with a **6-digit PIN** (the same join box as lessons), a QR code and the players joining. Each question shows for 3 s before answers open, then a timer and an answered count. Answers close when time runs out or when everyone connected has answered (optional), followed by each answer's share with the correct one highlighted and the explanation, a **leaderboard** (points gained, places moved, streaks) and finally the **final standings**. Answers are marked with letters A–F and their own colours on a Conek purple screen. The teacher can end a question early, add 15 s, or end the game; Space / Enter / → move on. |
| **Scoring** | Up to 1000 points (2000 for double) per question: full points for answering at once, half at the buzzer, partial credit for blanks and ordering, 0 for wrong or no answer. **Streak bonus** +100 … +500. Computed on the server from server time; one answer per question. |
| **Teams** | 2–6 balanced teams drawn at random when the game starts (late joiners go to the smallest team). Team score is the **average** of its members. Team colours on student devices, team standings on the board and in the final standings. |
| **Fair and safe** | Optional **generated nicknames** (“Brave Otter”) on the big screen, so no one types names and no real names are projected. Questions can be shown on the board only. No answers reach devices before the reveal; ordering items are never handed out already in order. |
| **Student devices** | A list of answers, each with its **letter (A–F)** and its own colour (never colour alone), the question text (optional), “Answer sent”, then right/wrong, points, streak and place, and how far behind the next player they are. Optional sound effects. |
| **Self-paced challenges** | The same quiz played individually until a **deadline**, with per-question timers that start when a question is opened (they survive a page reload). Students see the answer after each question. The teacher watches progress and a live leaderboard, changes the deadline or ends it. Shown on students' home pages. |
| **Music and sound** | Lobby and question music, countdown ticks, reveal chime and fanfare, all **synthesised with the Web Audio API** (no audio files). On the host screen only, with mute. |
| **Results** | Per student: rank, score, correct, best streak, average time and each answer (✓ ✗ %). Per question: % correct, average time. Class accuracy and winning team. **CSV download** (opens in Excel or Google Sheets; protected against formula injection). Games keep their own copy of the questions, so editing a quiz never changes past results. |

### Phase 8: Reports, analytics and exports

| Area | Included |
|---|---|
| **Class reports** | For any class and period (7/30/90 days, 12 months, all time or custom dates, in the teacher's time zone): live lessons, average attendance, questions asked, answer rate, class accuracy, activities handed in, quiz accuracy and help requests; accuracy and attendance per lesson as charts (hover or keyboard focus for details, and a table view); **questions to revisit** below a threshold the teacher chooses, with the most common wrong answer. Tabs for students, lessons, questions (with median answer time), activities and quizzes; every table sorts by any column. Filters are kept in the URL. |
| **Student records** | Per student: lessons attended, every question with their answer, result and the teacher's feedback, activities (status, handed in, late, feedback, number of marks) and quiz results. Teachers open it from the class report; students see their own as **My Progress** (no other students' data). |
| **Exports** | **Excel (.xlsx)**: summary sheet plus one sheet per table, typed numbers, percentages and dates, frozen header row and filters (written directly as Office Open XML; checked with openpyxl and LibreOffice). **PDF**: landscape A4 with key figures, a chart, every table (headings repeat on each page and wrap instead of being cut) and page numbers, with an embedded Unicode font. **CSV**: the current table, UTF-8 with BOM, protected against formula injection. Available on class reports, student records, My Progress, lesson results, activities, quiz results and the school report. |
| **School usage (admins)** | Per teacher: classes, students, lessons, questions, answers, activities, quizzes, files and last sign-in; totals, students who took part, and live lessons per week. Counts only. |
| **Definitions on screen** | Every figure has a stated rule (attendance, answer rate, accuracy with partial credit, late hand-ins), shown in the reports' help and in exported files. Reports describe what happened; nothing is predicted, ranked by ability or labelled. |

### Phase 9: Manuals, tutorials and accessibility

| Area | Included |
|---|---|
| **PDF manuals** | **Teacher manual**, **Student manual**, **Administrator manual** and **Complete manual** downloaded from Help (`/api/manual/<name>.pdf`). Generated on the server from the same articles as the in-app manual (38 articles, rendered at build time by `npm run manual`), so they always match the installed version: cover with the school name and version, clickable contents page with page numbers, PDF bookmarks, running headers, page numbers, keyboard keys and lists, embedded Unicode font. Students and teachers can download theirs; the administrator and complete manuals need an administrator. |
| **Interactive tutorials** | 8 guided tours (6 teacher, 1 student, 1 administrator) that move between pages and highlight the real controls, with Back/Next, progress, Esc to stop and a note when an item is not on screen. Nothing is created or changed. The first tour is offered on each dashboard; all are listed in Help with **Done** badges. Progress is saved to the account and can be reset. |
| **Display settings** | Per-account text and button size (Standard / Large / Larger), high contrast, wider text spacing, always-underlined links and reduced motion (follows the device by default). Saved on the server, so they follow the user to every device. |
| **Accessibility audit** | `npm run a11y` runs axe-core (WCAG 2.2 A/AA) on 32 pages as teacher, student (phone) and administrator: **0 problems** after the fixes. Keyboard checks: skip link, focus trap and focus return in every dialog and tutorial, arrow keys in radio groups, reflow at 320 px with the largest text. Results, fixes, a WCAG checklist and known limitations are in [ACCESSIBILITY.md](ACCESSIBILITY.md). |

### Classroom tools

| Area | Included |
|---|---|
| **Where** | **Classroom Tools** in the menu (pick a class), or the **Tools** button in the live presenter. Each tool fills the screen for the board; switch with the buttons at the top, close with Esc. |
| **Timer** | Count down (1–15 min presets or any time) or stopwatch; Space to start/pause, +30 s / +1 min, ticks in the last 5 s and a chime at the end. Keeps running when closed; the presenter's Tools button shows the time left. |
| **Noise meter** | Live room volume from the microphone with an adjustable limit: "Nice and calm", "Getting louder", "Too loud!" (after about a second above the limit), an optional sound and a count. Nothing is recorded or sent. Needs HTTPS or `localhost` (browser rule), which is why the laptop launcher opens `http://localhost` while join codes show the network address. |
| **Brain break** | Guided breathing (with a breathing circle), stretching, moving and "5 senses", with large self-advancing steps, pause and next. |
| **Random picker** | Picks a student with a short spin; everyone gets a turn before repeats (per class), optionally only students in the current lesson; +1 point for the picked student. |
| **Points** | Tap a student for +1 (−1 to take away), optional reasons (Great answer, Teamwork …), Everyone +1, Undo, Start again; sort A–Z or by points, top three highlighted. Saved per class on the server (`class_points`, migration 9). |

### Look and feel
Conek purple (`#6008d7`, dark `#250c58`) with the logo's orange (`#fec303` → `#fe9402`) as the accent: the active menu item, progress bars, highlights, the quiz timer and the PDF covers. White accents on dark screens. The logo files in `client/public` (`conek-logo.png`, `conek-lockup-dark.png`, `conek-icon.png`) are cut directly from the Conek brand sheet. In questions and quiz games, answers are marked **A–F**, each with its own bright colour (teal, coral, lime, sky, orchid, amber) and dark text. The quiz board shows the question on the left and the answers as rows on the right; results fill a bar along each answer; the game ends with **final standings** rather than a podium.

### Hardening (after Phase 9)

| Area | Included |
|---|---|
| **Sign-ins** | Stored on the server: signing out, changing or resetting a password and deactivating an account end those sign-ins on every device and close their live connections. **Account Settings → Signed-in devices** lists them and signs out the others. |
| **Passwords** | scrypt on Node's worker threads (older bcrypt hashes are upgraded at the next sign-in), so a class signing in together no longer stalls live lessons: 150 sign-ins went from 9.8 s (every student waiting) to 2.3 s, and adding 150 students from about 10 s of a frozen server to 2.2 s. Failed sign-ins are limited per account and per address; unknown logins and wrong passwords look the same. |
| **Requests** | Changes and live connections only from the app's own address; per-connection flood guard; malformed requests answered as 400; student formulas cannot inject HTML styles or links; `npm audit` clean. |
| **Large classes** | `scripts/load-test.mjs` measures sign-in, joining, page changes, drawing, questions and quizzes. Quiz broadcasts were reworked (shared ranking, throttled host updates): with 150 players a question appears in 10 ms (was 200 ms) and all answers are in and revealed in 0.23 s (was 0.6 s). |
| **Backups** | One `.tar` file with the database and all uploads: download from **School Settings**, nightly with `BACKUP_DIR`, or `npm run backup`. `npm run restore` checks and restores one, keeping the old data aside, and refuses while the server runs. |
| **Running it** | `docker-compose.yml` with Caddy for automatic HTTPS; non-root Docker image with a health check; systemd and nginx examples; clean shutdown; `TRUST_PROXY` and `ALLOWED_ORIGINS` settings. |

## Development setup in detail

Requires **Node.js 22.13 or later** (Node 24 LTS recommended). The database is the SQLite built into Node, so there are no native modules to compile.

To present PowerPoint and Word files, also install **LibreOffice** (free). **FFmpeg** is optional: it converts older video formats.

| OS | Install |
|---|---|
| Windows | Install LibreOffice from libreoffice.org. FFmpeg (optional): `winget install ffmpeg` |
| macOS | `brew install --cask libreoffice` and `brew install ffmpeg` |
| Ubuntu/Debian | `sudo apt install libreoffice-impress libreoffice-writer ffmpeg fonts-crosextra-carlito fonts-crosextra-caladea fonts-liberation2` |

```bash
npm install
npm run seed:demo     # optional: demo teacher, 4 students, a class and a sample PDF
npm run dev           # API on :3001, web app on http://localhost:5173
```

When the server starts it prints whether PowerPoint/Word conversion and video conversion are on. Admins can also see this under **School Settings → Server capabilities**.

Demo accounts (after `seed:demo`): teacher `teacher` / `teacher123`; students `student1` … `student4` / `student123`; the admin password is printed in the terminal.

`server/test/fixtures/` has a sample PowerPoint (`forces.pptx`, with a video, speaker notes, a chart, a hidden slide, an animation and a hyperlink) and a Word worksheet (`worksheet.docx`) for trying the features.

**Phones on the same Wi-Fi:** open `http://<your-computer-IP>:5173`. The QR code in a session uses the address the teacher's browser is using.

## Production

See **[DEPLOY.md](DEPLOY.md)** for the full guide: server sizing (with load-test results), Docker Compose with automatic HTTPS, installing without Docker (systemd and nginx examples in `deploy/`), every setting, backups and restoring, updating, a security checklist and monitoring.

The short version:

```bash
mkdir -p backups && sudo chown 1000:1000 backups
DOMAIN=conek.yourschool.edu docker compose up -d --build
docker compose logs app | grep -A3 "First administrator"
```

## Tests

```bash
npm test            # 116 server tests + 14 client tests
npm run typecheck
npm run a11y        # accessibility audit against a running server (see ACCESSIBILITY.md)
```

- `server/test/api.test.ts`: auth, roles, classes, uploads, sessions, real-time sync, admin.
- `server/test/documents.test.ts` uses **real PowerPoint, legacy .ppt and Word files**. It checks conversion, page counts with hidden slides, speaker-note mapping, embedded video extraction and positioning, report contents (animations, transitions, charts, fonts, hidden slides), teacher-added audio, video and YouTube media, rejection of bad media, notes hidden from students, media file range requests, `media:control` sync (including late joiners) and display-mode sync. It is skipped when LibreOffice is not installed.

- `server/test/questions.test.ts` covers scoring for every type (including partial credit), checks that no answers leak to students, and question validation. It also covers bank search, tags and duplication, pictures, placements on pages and video times, a live run (private answers, revising, closing, revealing per-student results, class summary), timers closing automatically, single-answer mode, quick polls, manual marking with feedback, and session results.

- `server/test/remote.test.ts` covers: only the session teacher can create codes; codes are single-use, case- and space-tolerant, and expire; QR tokens work; unpairing works; the phone's access is limited to its own session (other documents, classes and sign-in return 403, while the app's own pages and scripts load); the phone controls pages and questions and receives the answer key; it cannot join another session; disconnecting it takes effect immediately; ending the session revokes every pairing; guessing is rate-limited.

- `server/test/cards.test.ts` covers card creation, spares and no duplicates, one card per student, replacing lost cards, PDFs with 1/2/4 per page and accented names. It also **renders the printed PDF and decodes it with the phone's decoder**, so the printed codes are checked to read correctly and upright. And it covers scanning: new/same/changed/invalid/unknown answers, replaced cards, card answers replacing device answers, true/false mapping, closed questions, unsupported question types, and scanning from a paired phone.
- `server/test/work.test.ts` covers activities from a file or blank pages, permissions (other teachers, other students), live saving and broadcasting of every item kind, refused bad data and teacher-only items, file uploads (type sniffing, privacy), help requests (raise, update, resolve, notification), the separate teacher layer, hand in → lock → return with feedback → revise → hand in again (Workflow E), closing activities, work time in a live lesson with session-level raised hands, drawing/maths/photo answers, and deletion.
- `server/test/games.test.ts` covers the scoring rules (speed, double and no points, partial credit, streaks, polls), nicknames, quiz building (allowed types and time limits), a full live game with three students (PIN joining through the lesson join box, outsiders refused, players unable to drive the game, no answer key before the reveal, one answer each, automatic reveal when everyone has answered, ending a question early, double points and streak bonus, partial credit for ordering, final standings), results and CSV, team mode (balanced teams, average scores, manual reveal), self-paced challenges (timer only after opening, time-outs, finishing, ending and reopening with a new deadline) and deleting a question used in a quiz.
- `server/test/reports.test.ts` covers local-day boundaries across time zones, CSV escaping and formula protection, Excel sheet names, typed cells and dates, class figures on a known history (attendance, answer rate while present, accuracy without polls, late hand-ins, help requests, most common wrong answer, median answer time, date filters), CSV/Excel/PDF downloads, a student's record for their teacher and for themselves (no other students' data), lesson and activity exports, permissions, and the administrators' usage report.
- `server/test/manual.test.ts` covers the manual's article parser, the four PDF downloads (page counts, title, school name on the cover, file names), administrator-only manuals, unknown names, and saving tutorial progress and display preferences (merging, rejecting unknown values).
- `server/test/security.test.ts` covers stored sign-ins (device list, signing out one device, signing out the others, password change and reset ending other sign-ins, deactivation closing live connections, old and forged cookies refused), sign-in limits per account and per address, identical answers for unknown logins, refusing changes and live connections from other websites, malformed request bodies, the flood guard and scrypt hashing with upgrade of bcrypt hashes.
- `server/test/backup.test.ts` covers administrator-only downloads, backup contents (database, uploads, description; readable by GNU tar), keeping the newest nightly backups, and restoring into an empty server (check-only mode, refusing while a server runs, old data kept aside, sign-ins cleared, damaged files refused).
- `server/test/points.test.ts` covers class points: starting at zero, giving and taking away with reasons, undoing one award, limits and permissions (other teachers and students cannot give points; a student sees only their own total), and starting again.
- `client/test/safe-latex.test.ts` covers removing HTML commands from student formulas.
- `client/test/rich-text.test.ts` covers finding `$…$` equations in question text, escaped dollar signs and plain-text labels.
- `client/test/expr.test.ts` covers the graph expression reader: order of operations, the way students write (`y = 2x + 3`, `x²`, `2sin(x)`, `2pi`), rejecting anything that is not maths, and breaking curves at asymptotes.
- `client/test/recognize.test.ts` uses synthetic classroom images drawn with perspective, tilt, blur and noise (`client/test/scene.ts`). It covers orientation for all four letters, rejecting diagonal cards, ignoring other QR codes, and confirming an answer over 2 frames. It reads **24 cards in one 1080p frame: 24 correct, 0 wrong, about 50 ms**. Measured limit: a card is read when each square of its code is at least about 3 pixels wide in the image (a 15 cm code at about 4 m with a 1080p camera). Smaller cards are missed, never misread.

End-to-end runs in Chrome during development:
- **Accessibility:** axe-core on 32 pages with 0 problems; the skip link is the first Tab stop and moves focus to the page; a tutorial and the question editor keep Tab inside and Esc returns focus to the button that opened them; a finished tutorial shows Done in Help; display settings change with the arrow keys, apply at once and follow the teacher to a second browser; six student pages fit a 320 px screen with and without the largest text.
- **Reports:** with a class history of seven lessons, an activity and quizzes, the teacher's overview, charts with tooltips, sortable student table, questions to revisit, a student's record and a lesson's results all render; the Excel, PDF and CSV downloads open in openpyxl, LibreOffice and a PDF renderer. A student sees My Progress on a phone, and the administrator sees the usage report.
- **Quiz game:** the teacher builds a 3-question quiz in the editor (double points on the last), opens a live game with 2 teams and nicknames, and three students on an iPhone, a Pixel and an iPad join with the PIN. The lobby shows their nicknames; questions, the reveal chart with the explanation, the leaderboard with team averages, an ordering question typed on the phone (shown shuffled on the board), and the final standings with the winning team all work, ending with the results table. A fourth student plays a self-paced challenge from their home page while the teacher watches progress.
- **Student workspace (Workflow E):** the teacher creates an activity from the Water Cycle file. A student on an emulated iPad draws, types, adds an arrow, a formula (typed with the maths keyboard), a graph of x² − 4 and 2x + 1 with points, a photo, and a straight line along the ruler; everything shows *All changes saved*. The student asks for help; the teacher's monitor shows the live preview and the request. The teacher opens the work, adds a star stamp, a comment and a red pen mark (seen live by the student), and writes feedback. The student hands in, the teacher returns it, and the student sees the feedback and can hand in again. My Feedback lists it.
- **Work time:** in a live lesson a student raises a hand; it appears in the presenter's panel and on the paired phone, and the phone's *Answered* lowers it. The teacher opens an activity for the class, the student's screen switches to the worksheet, they ask for help from it, and *Back to slides* returns everyone.
- **New question types:** a maths answer typed as `v=d/t` is marked correct against `v=\\frac{d}{t}`; a drawing on squared paper and a photo appear in the teacher's results gallery for marking.
- **Response cards:** Chrome's fake camera played a synthetic classroom video made with the class's real card codes (`client/test/make-scene.ts`). The paired phone's live scan recorded all 4 students in about 0.3 s. The board showed 2/1/1 with "4 by card", and the reveal showed 50% accuracy. Every answer matched the scene. Photo mode read the same 4 cards from a picture.
- **Phone remote:** a computer, an emulated iPhone and a student. The phone pairs by typing the code, and the computer shows "iPhone paired" and **Remote 1**. Next on the phone moves the computer and the student. The phone's laser appears on both. Play and pause from the phone start and stop the computer's and student's video together (1.92 s / 1.93 s). Asking a placed question from the phone shows the answer key on the phone and not on the projector. Disconnecting from the computer shows "This phone was disconnected". An emulated iPad pairs by the QR link.
- A teacher writes a multiple-choice question in the editor and checks it with Try it. The question is placed on page 2 as required and a true/false question is placed in a video at 0:02. In the live lesson, the slide question appears on both students' phones. Moving on is blocked with a list of who has not answered. The students answer, and the reveal shows "Correct!" or "Not quite" with the explanation. The video pauses at 0:02 for the checkpoint, and after Close it continues automatically (teacher 3.11 s, student 3.11 s). A quick word cloud merges "Calm" and "calm". Session results open afterwards.
- A teacher uploads a .pptx and a .docx and the library shows conversion progress. The compatibility report opens. The teacher attaches an MP3 to a Word page.
- A teacher presents the PowerPoint. A phone-sized student joins. The embedded video plays in sync (teacher 2.42 s, student 2.41 s). Pausing and seeking stay in sync. The slide hyperlink works. Speaker notes are visible to the teacher only.
- In a Word session, Presentation mode crops margins on both screens, the teacher-added audio plays on the student device, and Find jumps the class to the matching page.

## Architecture

```
client/  React 19 + Vite + TypeScript. pdf.js (rendering, links, text search), qrcode.react.
server/  Node + Express 5 + Socket.IO + node:sqlite + zod + helmet (CSP)
         convert/tools.ts    LibreOffice / FFmpeg discovery, a one-at-a-time conversion queue, timeouts
         convert/ooxml.ts    Reads .pptx/.docx packages (slide order, hidden slides, notes, media and
                             position, animations, transitions, SmartArt, charts, OLE, equations, fonts)
         convert/process.ts  Conversion pipeline + compatibility report + media extraction
         questions/types.ts  Question schemas, student-safe views, answer validation, scoring, class summaries
         questions/live.ts   Live runs over Socket.IO: launch, answer, timers, close, reveal, marking
         remote.ts           Phone pairing, scoped controller cookie, API allowlist, device revocation
         cards/pdf.ts        Printable QR response cards (pdf-lib, vector QR, embedded DejaVu font)
         work.ts             Workspace item schemas, access rules, live work sync, help requests
         games/engine.ts     Quiz game rules: points, streaks, teams, nicknames, rankings, host/player views
         games/live.ts       Live and self-paced games over Socket.IO, timers, answers
         routes/quizzes.ts   Quizzes, starting games, results and CSV
         reports/data.ts     Report figures (class, student, lesson, activity, quiz, school)
         reports/export.ts   CSV, Excel (.xlsx) and PDF writers
         routes/assignments.ts  Activities, student copies, hand in / return, feedback, work files
client/src/cards/        recognize.ts (orientation → letter, stable reading), zxing.ts (decoder), Scanner.tsx
client/src/work/         WorkPage.tsx (one page: background, items, tools, ruler/protractor), Workspace.tsx
                         (toolbar, pages, editors), useWork.ts (live sync, offline queue, undo), expr.ts (graphs),
                         math.tsx (MathLive, lazy-loaded), ActivityPages.tsx, LiveWork.tsx
client/src/reports/      ReportPages.tsx, Charts.tsx (accessible column chart), ExportMenu.tsx
client/src/games/        HostScreen.tsx (big screen), PlayerScreen.tsx (devices), QuizPages.tsx (builder,
                         start, results), sounds.ts (Web Audio), useGame.ts
```

- **Rendering approach.** Office files are converted to a vector PDF for exact layout. The data extracted from the original file is layered on top of the rendered page: playable media at their slide positions, clickable links and speaker notes. All overlays and annotations use page fractions (0–1), so they line up on any screen, at any zoom, and in Presentation mode.
- **Media sync.** The server keeps `{playing, time, updatedAt}` for each clip and sends it with its own clock time. Students estimate the clock offset and correct drift greater than 0.6 s every 2 s.
- **Access.** Students can open a document, its media and its posters only while it is presented in an active session of their class. Speaker notes are never included in a student's session state.
- **Workspace items** (strokes, text, shapes, formulas, graphs, pictures, recordings, stamps, comments) are stored one row each with page-fraction coordinates and an author layer (`student` or `teacher`). Each change is a small upsert, so many students can work at once and a reconnect only resends unsaved items.
- **Database migrations** use `PRAGMA user_version`. A database from the first release upgrades in place.

## Known limitations

- **PowerPoint animations and transitions are not played.** Each slide shows its final content. The compatibility report lists the affected slides.
- Slide **builds** cannot be stepped through, and **slide timings and auto-advance** are ignored.
- Rendering is very close to the original but not pixel-identical. SmartArt, complex equations and fonts that are not installed on the server can look slightly different, and the report flags them.
- **YouTube** clips play on each device separately (not synchronised).
- Text selection in documents is not available, because the annotation layer covers the page. Find in document works.
- Annotations are sent once each stroke is finished.
- Workspace: there is no shared (collaborative) page between students, no lasso selection of several items at once, and pen pressure is not used. Maths answers are compared as typed (after standardising), not by algebraic equivalence: list each accepted form.
- Activities are completed online; there is no offline-first app. Work made while offline is kept only while the page stays open.
- Video questions work with video files, not YouTube.
- The phone remote cannot start full-screen on the computer (browsers only allow that from the computer itself), and cannot ask questions from the question bank (placed questions and quick checks only).
- **Live** card scanning needs HTTPS (a browser rule for cameras). Photo mode works without it. Response cards are tested here with synthetic images and a simulated camera; try them in your own classroom lighting before relying on them.
- Quizzes: no image or video between questions, no answer-time power-ups, and players must have a student account in the class (no guest nicknames). Music is generated, not chosen from a library.
- Email notifications and password reset by email are not built (planned next).
- The PDF manuals are not tagged PDFs; the Help pages are the accessible version. Converted slides are images, so their text is not read by screen readers. See [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Authentication, roles, dashboards, classes, live sessions, PIN and QR joining | **Done** |
| 2 | PPTX/DOCX/PDF rendering, presentation mode, embedded media, page sync | **Done** (animations and transitions are not played; see the limitations) |
| 3 | Question builder, slide questions, video timestamp questions, polls, responses | **Done** |
| 4 | Phone as wireless presentation controller | **Done** |
| 5 | Printable QR response cards and camera scanning | **Done** |
| 6 | Student workspace (worksheets, annotation, maths tools, live monitoring) | **Done** |
| 7 | Live quizzes and gamification | **Done** |
| 8 | Reports, analytics, CSV/Excel/PDF export | **Done** |
| 9 | Downloadable PDF manuals, interactive tutorials, accessibility audit | **Done** (see [ACCESSIBILITY.md](ACCESSIBILITY.md) for known limitations) |
| — | Hardening: security review, large-class performance, backups, deployment guide | **Done** (version 1.0.0) |
| — | Classroom tools (timer, noise meter, brain break, random picker, points), installable full-screen app, one-click hosting | **Done** |
| — | PowerPoint animations and builds in the presenter | Next |
| — | Email: password reset and notifications | Planned |
