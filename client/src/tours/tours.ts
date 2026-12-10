import type { Role } from '../api';

/**
 * Interactive tutorials. Each step can open a page and point at something on it.
 * `target` is a CSS selector, `nav:/path` for a menu item, or `text:Label` for a button, link or tab
 * whose text starts with Label. Steps only point and explain: nothing is created or changed.
 */
export interface TourStep {
  title: string;
  body: string;
  route?: string;
  target?: string;
}

export interface Tour {
  id: string;
  role: Role;
  title: string;
  summary: string;
  minutes: number;
  /** Shown first to new users of this role. */
  intro?: boolean;
  steps: TourStep[];
}

export const TOURS: Tour[] = [
  // ───────── Teachers ─────────
  {
    id: 'teacher-basics',
    role: 'teacher',
    intro: true,
    title: 'Find your way around',
    summary: 'A quick look at the menu and where everything lives.',
    minutes: 1,
    steps: [
      { route: '/teacher', title: 'Welcome to Conek', body: 'This short tour shows where things are. Use Next and Back, or press Esc to stop at any time. You can restart it from Help.' },
      { route: '/teacher', target: 'nav:/teacher/classes', title: 'My Classes', body: 'Create classes and add students. Students can also join with a class code.' },
      { target: 'nav:/teacher/library', title: 'Presentations', body: 'Upload PowerPoint, Word, PDF or picture files. They become slides you can present, draw on and add questions to.' },
      { target: 'nav:/teacher/questions', title: 'Question Bank', body: '17 question types to reuse in lessons, videos and quizzes.' },
      { target: 'nav:/teacher/live', title: 'Live Classroom', body: 'Start a lesson here. Students join on their own devices with a PIN or QR code and follow your slides.' },
      { target: 'nav:/teacher/activities', title: 'Student Activities', body: 'Worksheets and blank pages students complete on their devices while you watch live and give feedback.' },
      { target: 'nav:/teacher/quizzes', title: 'Quizzes', body: 'Quiz games with points, leaderboards and teams, played live or as a challenge.' },
      { target: 'nav:/teacher/reports', title: 'Reports', body: 'Attendance, answers and accuracy by class, student and question, with Excel and PDF exports.' },
      { target: 'nav:/help', title: 'Help is always here', body: 'The full manual, these tutorials and downloadable PDF manuals. Every page also has ? buttons that explain features where you use them.' },
    ],
  },
  {
    id: 'teacher-first-lesson',
    role: 'teacher',
    title: 'Teach your first live lesson',
    summary: 'From a class and a presentation to students following on their devices.',
    minutes: 2,
    steps: [
      { route: '/teacher/classes', target: 'text:Create a class', title: '1. Create a class', body: 'Give it a name, then open it and add students: type or paste their names, and the app makes their usernames and passwords.' },
      { route: '/teacher/library', target: 'text:Upload a presentation', title: '2. Upload a presentation', body: 'Choose a PowerPoint, Word, PDF or picture. Office files are converted so they look the same on every device, and a report says what changed.' },
      { route: '/teacher/live', target: 'text:Start a Live Session', title: '3. Start the lesson', body: 'Choose the class and the presentation. A 6-digit PIN and a QR code appear on your screen.' },
      { route: '/teacher/live', title: '4. Students join', body: 'Students go to the join page on their device and type the PIN, or scan the QR code. Your slides, drawings and laser pointer appear on their screens as you present.' },
      { route: '/teacher/live', title: '5. Teach interactively', body: 'In the presenter, use the toolbar to draw, ask questions, open work time, pair your phone as a remote, and end the lesson. Results are saved for Reports.' },
    ],
  },
  {
    id: 'teacher-questions',
    role: 'teacher',
    title: 'Ask questions and see answers',
    summary: 'Write questions, add them to slides, and reveal results.',
    minutes: 1,
    steps: [
      { route: '/teacher/questions', target: 'text:New question', title: 'Write a question', body: 'Pick one of 17 types, from multiple choice to drawings and maths answers. Add the right answer if there is one, and an explanation students see after.' },
      { route: '/teacher/library', title: 'Put questions on slides', body: 'Open a presentation’s Questions to attach questions to pages, or to moments in a video. They appear in the presenter when you reach that page.' },
      { route: '/teacher/questions', title: 'During the lesson', body: 'Launch a question, watch answers arrive, then reveal the results. Names and the answer key never appear on the projected screen.' },
    ],
  },
  {
    id: 'teacher-activities',
    role: 'teacher',
    title: 'Set an activity and give feedback',
    summary: 'Worksheets students complete on their devices.',
    minutes: 1,
    steps: [
      { route: '/teacher/activities', target: 'text:New activity', title: 'Create an activity', body: 'Use a file from your library, or blank, lined or graph paper. Add instructions and a due date if you like.' },
      { route: '/teacher/activities', title: 'Watch work live', body: 'Open the activity to see a live preview of every student’s page and who has asked for help.' },
      { route: '/teacher/activities', title: 'Mark and return', body: 'Open a student’s work to add stamps, comments and pen marks on your own layer, write feedback and return it so they can improve it.' },
    ],
  },
  {
    id: 'teacher-quizzes',
    role: 'teacher',
    title: 'Run a quiz game',
    summary: 'Build a quiz and play it live or as a challenge.',
    minutes: 1,
    steps: [
      { route: '/teacher/quizzes', target: 'text:New quiz', title: 'Build a quiz', body: 'Add questions from your bank, choose a time for each and whether it is worth double points.' },
      { route: '/teacher/quizzes', title: 'Play', body: 'Choose Play, the class, and Live game or Self-paced challenge. For a live game, show the lobby on the board: students join with the PIN.' },
      { route: '/teacher/quizzes', title: 'Results', body: 'After the podium, open the results to see every student’s answers, or export them.' },
    ],
  },
  {
    id: 'teacher-reports',
    role: 'teacher',
    title: 'Read your reports',
    summary: 'Find what to reteach and who needs a check-in.',
    minutes: 1,
    steps: [
      { route: '/teacher/reports', target: '#rep-class', title: 'Choose a class', body: 'Reports cover one class at a time.' },
      { route: '/teacher/reports', target: '#range', title: 'Choose a period', body: 'The last 7, 30 or 90 days, 12 months, all time, or your own dates.' },
      { route: '/teacher/reports', target: '.report-tabs', title: 'Look from different angles', body: 'Overview, students, lessons, questions, activities and quizzes. Click a column heading to sort, and a student for their full record.' },
      { route: '/teacher/reports', target: 'text:Export', title: 'Export', body: 'Download Excel, PDF or CSV, for example for a department meeting or a parent conversation.' },
    ],
  },
  // ───────── Students ─────────
  {
    id: 'student-basics',
    role: 'student',
    intro: true,
    title: 'Get started',
    summary: 'How to join lessons and find your work.',
    minutes: 1,
    steps: [
      { route: '/student', title: 'Welcome!', body: 'This short tour shows how to join lessons and find your work. Press Esc to stop at any time.' },
      { route: '/student', target: 'text:Join a session', title: 'Join a lesson', body: 'When your teacher starts a lesson or quiz, tap here and type the PIN from the board, or scan the QR code.' },
      { route: '/student', target: 'nav:/student/activities', title: 'My Activities', body: 'Worksheets from your teachers. Your work saves as you go, and you can ask for help.' },
      { route: '/student', target: 'nav:/student/feedback', title: 'My Feedback', body: 'Comments and marks from your teachers.' },
      { route: '/student', target: 'nav:/student/progress', title: 'My Progress', body: 'Your lessons, answers, activities and quiz scores. Only you and your teachers can see it.' },
      { route: '/student', target: 'nav:/account', title: 'Make it comfortable', body: 'In Account settings you can make text larger, raise contrast and reduce motion.' },
    ],
  },
  // ───────── Administrators ─────────
  {
    id: 'admin-basics',
    role: 'admin',
    intro: true,
    title: 'Set up your school',
    summary: 'Accounts, classes, settings and usage.',
    minutes: 1,
    steps: [
      { route: '/admin', title: 'Welcome', body: 'This tour shows the administrator pages. Press Esc to stop at any time.' },
      { route: '/admin', target: 'nav:/admin/users', title: 'Users', body: 'Create teacher, student and administrator accounts, reset passwords and deactivate accounts.' },
      { route: '/admin', target: 'nav:/admin/classes', title: 'Classes', body: 'See every class, and create classes for teachers.' },
      { route: '/admin', target: 'nav:/admin/reports', title: 'Usage report', body: 'How the platform is being used, by teacher and week. Counts only, no student answers.' },
      { route: '/admin', target: 'nav:/admin/settings', title: 'School settings', body: 'The school name and whether teachers and students may create their own accounts.' },
      { route: '/admin', target: 'nav:/help', title: 'Manuals', body: 'Download the teacher, student and administrator manuals as PDFs to share with staff.' },
    ],
  },
];

export const toursFor = (role: Role) => TOURS.filter((t) => t.role === role);
