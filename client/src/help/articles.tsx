/**
 * The user manual. The same articles appear in Help & User Manual, in the downloadable PDF manuals
 * (rendered by client/scripts/build-manual.tsx) and behind the ? help buttons.
 */
import type { ReactNode } from 'react';

export type Audience = 'teacher' | 'student' | 'admin';

export interface Article {
  id: string;
  audience: Audience;
  title: string;
  keywords: string;
  body: ReactNode;
}

export const K = ({ children }: { children: ReactNode }) => <span className="kbd">{children}</span>;

export const ARTICLES: Article[] = [
  // ───────── Teacher ─────────
  {
    id: 'getting-started',
    audience: 'teacher',
    title: 'Getting started',
    keywords: 'account sign up login dashboard first lesson checklist onboarding',
    body: (
      <>
        <p>Your first interactive lesson takes about five minutes. The checklist on your Dashboard walks you through these steps:</p>
        <ol>
          <li>
            <b>Create a class.</b> Go to <b>My Classes → Create a class</b>. Give it a name, and add a subject and grade if you like.
          </li>
          <li>
            <b>Add students.</b> Open the class and click <b>Add students</b> (see “Adding students” below).
          </li>
          <li>
            <b>Upload a presentation.</b> Go to <b>Presentations → Upload a presentation</b> and choose a PowerPoint, Word, PDF or image file.
          </li>
          <li>
            <b>Start a live session.</b> Click <b>Start a Live Session</b>, choose the class and the presentation, then click <b>Start session</b>.
          </li>
        </ol>
        <p>
          You can hide the checklist at any time. Every page also has a <b>?</b> button next to features that need explaining.
        </p>
      </>
    ),
  },
  {
    id: 'students',
    audience: 'teacher',
    title: 'Adding students to a class',
    keywords: 'add students names usernames passwords print login cards class code reset password remove',
    body: (
      <>
        <h3>Option 1: create accounts for your students</h3>
        <ol>
          <li>Open the class and click <b>Add students</b>.</li>
          <li>
            Type or paste the names, one per line. You can paste a column straight from a spreadsheet. To choose a username, write it after a comma:{' '}
            <code>Chloe Martin, chloe.m</code>.
          </li>
          <li>
            Click <b>Add</b>. You will see each student's username and a temporary password. Click <b>Print login cards</b> to print cut-out cards.
          </li>
        </ol>
        <p>Temporary passwords are only shown once. Students choose their own password the first time they sign in.</p>
        <h3>Option 2: let students sign up with the class code</h3>
        <p>
          Each class has a 6-character <b>class code</b>. Students go to the sign-in page, choose <b>Create your student account</b>, and enter the code. Click{' '}
          <b>New code</b> to stop an old code from working.
        </p>
        <h3>Add students who already have an account</h3>
        <p>
          In <b>Add students</b>, choose <b>Add existing students</b> and enter their usernames.
        </p>
        <h3>Forgotten passwords</h3>
        <p>
          In the class's student list, click <b>Reset password</b> next to the student. Give them the new temporary password.
        </p>
      </>
    ),
  },
  {
    id: 'uploading',
    audience: 'teacher',
    title: 'Uploading presentations',
    keywords: 'upload pdf image png jpg powerpoint word pptx ppt docx doc file size convert conversion compatibility report original download',
    body: (
      <>
        <p>
          Go to <b>Presentations → Upload a presentation</b>, then drag a file into the box or click to choose one. You can upload:
        </p>
        <ul>
          <li>
            <b>PowerPoint</b> (.pptx, .ppt): every slide becomes a page. Hidden slides are left out, as in a slide show.
          </li>
          <li>
            <b>Word</b> (.docx, .doc): every page keeps its original layout.
          </li>
          <li>
            <b>PDF</b>: every page can be presented.
          </li>
          <li>
            <b>Images</b> (PNG, JPG, GIF, WebP): shown as one page.
          </li>
        </ul>
        <p>The platform checks each file's real contents, so a renamed file of another type is refused. Your original file is never changed. Download it at any time with the download button.</p>
        <h3>Converting PowerPoint and Word files</h3>
        <p>
          PowerPoint and Word files are converted on the server so they look the same on every device. While this happens the file shows <b>Converting…</b>. It
          usually takes a few seconds. Then it shows as ready, or with a <b>“to check”</b> badge.
        </p>
        <h3>The compatibility report</h3>
        <p>
          Click <b>Report</b> to see what will look and work as in the original, and what will not. Each line says which pages are affected:
        </p>
        <ul>
          <li>
            <b>Supported</b>: layouts, text, images, tables, charts, shapes, speaker notes, hyperlinks, and embedded video and audio.
          </li>
          <li>
            <b>Check</b>: things that may look slightly different, such as SmartArt, equations or fonts that are not installed. Use <b>Preview</b> to check those
            pages.
          </li>
          <li>
            <b>Note</b>: things that work differently. For example, <b>animations and transitions do not play</b>, so each slide shows all of its content at once.
            If an animation hides an answer, put the answer on the next slide.
          </li>
          <li>
            <b>Needs attention</b>: something is missing, such as a video that was only linked from the author's computer. The report says how to fix it.
          </li>
        </ul>
        <p>
          If a file cannot be converted, you will see the reason and a <b>Try again</b> button. Saving a fresh copy of the file in PowerPoint or Word, or saving it as
          PDF, usually fixes it.
        </p>
      </>
    ),
  },
  {
    id: 'media',
    audience: 'teacher',
    title: 'Video and audio',
    keywords: 'video audio mp4 mp3 youtube embedded clip play pause sync synchronised media',
    body: (
      <>
        <h3>Videos inside PowerPoint</h3>
        <p>
          Videos and sounds embedded in a PowerPoint slide (Insert → Video → <i>This Device</i>) appear in the same place on the slide during the lesson. Older formats
          such as .wmv and .avi are converted automatically when the server can.
        </p>
        <h3>Adding clips to any document</h3>
        <ol>
          <li>
            In <b>Presentations</b>, click <b>Video &amp; audio</b> next to the file.
          </li>
          <li>Choose the page, then choose a video or audio file (MP4, WebM, MP3, M4A, WAV, OGG) or paste a YouTube link.</li>
          <li>
            During the lesson, a button with the clip's name appears in the corner of that page. Click it to show the clip on every screen. Click <b>×</b> to close it.
          </li>
        </ol>
        <h3>Playing in sync</h3>
        <p>
          When you play, pause or move to another point in a video or audio clip, every student's device does the same within about half a second. Students can mute
          their own device. If a student's browser blocks sound until they tap the screen, they see a <b>Tap to play with your class</b> button.
        </p>
        <p>
          <b>YouTube videos are not synchronised</b>: each device plays them separately. Moving to another page pauses a playing clip.
        </p>
      </>
    ),
  },
  {
    id: 'presenting',
    audience: 'teacher',
    title: 'Running a live session',
    keywords: 'live session present pin qr code join follow free browsing navigate pages keyboard full screen end',
    body: (
      <>
        <h3>Starting</h3>
        <p>
          Click <b>Start a Live Session</b> on the Dashboard, the Live Classroom page, a class page, or <b>Present</b> next to a file. Choose a class and what to
          present (a file, or a blank whiteboard). Each class can have one live session at a time.
        </p>
        <h3>How students join</h3>
        <p>
          The right-hand panel shows a 6-digit <b>PIN</b> and a <b>QR code</b>. Students go to <code>/join</code> on this website and type the PIN, or scan the QR code
          with a phone or tablet camera. Click <b>Show join code</b> to display them large for the projector. The panel also lists which students are online.
        </p>
        <h3>Moving between pages</h3>
        <p>
          Use the arrow buttons at the bottom, the <b>Pages</b> strip, or the keyboard: <K>→</K> <K>Space</K> <K>Page Down</K> for next, <K>←</K> <K>Page Up</K> for
          previous, <K>Home</K>/<K>End</K> for first and last page. Most presentation clickers work too.
        </p>
        <h3>What students see</h3>
        <ul>
          <li>
            <b>Follow me</b> (default): students' screens show your page, your zoom and your annotations as you change them.
          </li>
          <li>
            <b>Free browsing</b>: students can move through pages and zoom on their own. They still see your annotations, and can jump back to your page with one
            tap.
          </li>
        </ul>
        <h3>Speaker notes and the next slide</h3>
        <p>
          Open the <b>Speaker notes</b> tab in the side panel to read the notes from your PowerPoint file and see the next slide. Only you can see this. Students never
          receive the notes.
        </p>
        <h3>Document and Presentation mode (Word and PDF)</h3>
        <p>
          <b>Document</b> shows whole pages exactly as laid out. <b>Presentation</b> hides the page margins so text and pictures are larger on the projector. Students'
          screens switch with you, and annotations stay in place in both modes.
        </p>
        <h3>Finding text and following links</h3>
        <p>
          Click the magnifying glass to search the document's text and jump to the page. Links in the document can be clicked when the <b>Select</b> tool is on. Links to
          other slides move the class to that slide.
        </p>
        <h3>Leaving and ending</h3>
        <p>
          <b>Exit</b> takes you back to your dashboard while the session keeps running. Return to it from the red “Live now” banner. Click <b>End session</b> when
          the lesson is over: students are disconnected and the PIN stops working.
        </p>
      </>
    ),
  },
  {
    id: 'annotating',
    audience: 'teacher',
    title: 'Annotating, laser pointer and zoom',
    keywords: 'annotate pen highlighter laser pointer draw undo redo clear zoom colour width',
    body: (
      <>
        <p>The tools at the bottom of the presenter work on the current page. Everything you draw appears on students' screens straight away.</p>
        <ul>
          <li>
            <b>Pen</b> <K>P</K>: draw or write. Choose a colour and line width.
          </li>
          <li>
            <b>Highlighter</b> <K>H</K>: a wide, see-through marker.
          </li>
          <li>
            <b>Laser pointer</b> <K>L</K>: a red dot that students see, without leaving a mark.
          </li>
          <li>
            <b>Select</b> <K>Esc</K>: turn the drawing tools off.
          </li>
          <li>
            <b>Undo / Redo</b> <K>Ctrl</K>+<K>Z</K> / <K>Ctrl</K>+<K>Shift</K>+<K>Z</K>: undo your last mark on this page.
          </li>
          <li>
            <b>Clear page</b>: removes every mark on the page for everyone.
          </li>
          <li>
            <b>Zoom</b>: zoom in and out. In Follow me mode students zoom with you. Click the percentage to reset.
          </li>
        </ul>
        <p>Annotations are saved with the session, so students who join late see them too.</p>
      </>
    ),
  },
  {
    id: 'questions',
    audience: 'teacher',
    title: 'Writing questions and the question bank',
    keywords: 'question bank drawing sketch maths math formula equation photo camera create multiple choice select true false short answer numerical fill blanks matching ordering categorization poll word cloud ranking open exit ticket points timer tags picture',
    body: (
      <>
        <p>
          Go to <b>Question Bank → New question</b> and choose a type:
        </p>
        <ul>
          <li>
            <b>Check understanding</b> (marked automatically): multiple choice, multiple select, true or false, short answer (with accepted answers), numerical (with an
            allowed difference and unit), fill in the blanks, matching, ordering and categorization. Fill in the blanks, matching, ordering and categorization give
            partial credit. A <b>maths answer</b> is typed with a maths keyboard (fractions, powers, roots); add the forms you accept and it is checked
            exactly, ignoring spacing and how a fraction or power was typed. Leave the accepted answers empty to mark maths answers yourself.
          </li>
          <li>
            <b>Gather views</b> (no right answer): poll, word cloud and ranking.
          </li>
          <li>
            <b>Open responses</b> that you mark yourself: open-ended written answers, <b>drawings</b> (on plain, lined, squared, graph or dotted paper),{' '}
            <b>photos</b> (students photograph their work or a model with their device camera), and exit tickets with an optional confidence rating.
          </li>
        </ul>
        <p>
          Add a picture to the question or to each choice for picture-based questions. The <b>student preview</b> on the right shows exactly what students will see.
          Click <b>Try it</b> to check how an answer would be marked.
        </p>
        <h3>Pictures and equations</h3>
        <ul>
          <li>
            <b>Add a picture or diagram</b> under the question puts a picture above it (PNG, JPEG, GIF or WebP). The picture button beside each choice adds a picture to that
            choice.
          </li>
          <li>
            <b>Equation</b> opens the formula editor with an on-screen maths keyboard. Type <K>/</K> for a fraction and <K>^</K> for a power, then click <b>Insert</b>. The
            equation goes where your cursor was. The small Σ button beside each choice and each ordering item does the same, and so does the one under the explanation.
          </li>
          <li>
            Equations are stored between dollar signs, like <code>$x^2-4=0$</code>, so you can also type or paste LaTeX directly. Write <code>\$</code> for a real dollar
            sign.
          </li>
          <li>Equations show on the board, on students' devices, in quizzes, results and reports. Screen readers read them aloud in words.</li>
        </ul>
        <h3>Settings</h3>
        <ul>
          <li>
            <b>Points</b> and an optional <b>time limit</b>. When time runs out, answers close automatically.
          </li>
          <li>
            <b>Explanation</b>: shown to students when you reveal the answer.
          </li>
          <li>
            <b>Shuffle the choices</b> for each student.
          </li>
          <li>
            <b>Students can change their answer</b> until you close the question. Turn it off to accept only the first answer.
          </li>
          <li>
            <b>Show students the class results</b> when you reveal. Results are anonymous: students never see each other's names.
          </li>
          <li>
            <b>Tags</b> help you find questions later.
          </li>
        </ul>
        <p>Editing a question changes it everywhere you use it. Use the copy button to make a variant instead.</p>
      </>
    ),
  },
  {
    id: 'lesson-questions',
    audience: 'teacher',
    title: 'Adding questions to slides and pages',
    keywords: 'insert question slide page lesson automatic must answer before moving on required',
    body: (
      <>
        <ol>
          <li>
            In <b>Presentations</b>, click <b>Questions</b> next to the file.
          </li>
          <li>Choose a page on the left.</li>
          <li>
            Click <b>New question</b> or <b>From question bank</b>.
          </li>
          <li>
            Choose the options:
            <ul>
              <li>
                <b>Show automatically when I reach this page</b>: the question appears on students' devices as soon as you move to the page.
              </li>
              <li>
                <b>Students must answer before moving on</b>: if you try to go to the next page before everyone has answered, you are told who has not answered
                and can wait or continue. In Free browsing, students cannot go past the page until they answer.
              </li>
            </ul>
          </li>
        </ol>
      </>
    ),
  },
  {
    id: 'video-questions',
    audience: 'teacher',
    title: 'Questions during a video',
    keywords: 'video checkpoint timestamp pause question resume automatic manual preview',
    body: (
      <>
        <ol>
          <li>
            Open <b>Questions</b> for the file and choose the page with the video. Videos inside a PowerPoint and clips you added with <b>Video &amp; audio</b> both work.
          </li>
          <li>
            Play or drag the video to the moment you want, then click <b>Add question here</b>. Change the time later by typing it (for example <code>1:05</code>).
          </li>
          <li>
            Tick <b>Continue the video automatically when the question closes</b> if you want the video to carry on by itself. Otherwise press play when you are
            ready.
          </li>
          <li>
            Tick <b>Preview with questions</b> to watch the video and see where it will pause.
          </li>
        </ol>
        <p>
          In the lesson, the video pauses on every screen at that moment and the question appears. When answers close (when time runs out, or when you click{' '}
          <b>Close answers</b>), you can reveal the answer and discuss it. Then press play, or let it continue automatically. If you rewind before a question, it
          appears again.
        </p>
        <p>YouTube videos cannot pause automatically, so they cannot have video questions.</p>
      </>
    ),
  },
  {
    id: 'live-questions',
    audience: 'teacher',
    title: 'Asking questions in a live lesson',
    keywords: 'launch ask question live poll quick results reveal close reopen names answer key mark feedback results after lesson',
    body: (
      <>
        <p>
          Questions placed on a page appear automatically. To ask any question, click <b>Ask a question</b> at the bottom of the screen:
        </p>
        <ul>
          <li>Ask a question placed on this page, or ask it again.</li>
          <li>
            <b>Quick question</b>: write a poll, word cloud, multiple choice or open question on the spot and ask it straight away.
          </li>
          <li>
            <b>From question bank</b>: ask any saved question.
          </li>
        </ul>
        <h3>While students answer</h3>
        <p>
          The question panel shows how many students have answered and how the class answered, as it happens. Your screen may be projected, so <b>names</b> and the{' '}
          <b>answer key</b> are hidden until you tick them. Click <b>▸ not answered yet</b> to see who still needs to answer. Use the minimise button to see your
          slide again while the question stays open.
        </p>
        <h3>Closing and revealing</h3>
        <ul>
          <li>
            <b>Close answers</b> stops new answers. <b>Reopen</b> accepts answers again.
          </li>
          <li>
            <b>Reveal answer</b> shows each student whether they were right, the correct answer, your explanation and (if allowed) the anonymous class chart.
          </li>
          <li>
            <b>Done</b> or <b>×</b> removes the question from every screen.
          </li>
        </ul>
        <h3>Marking open answers</h3>
        <p>
          For open-ended and other written answers, use ✓ and ✗ next to each answer, and <b>Feedback</b> to send a private comment. Students see their mark and
          feedback when you reveal. You can also override any automatic mark.
        </p>
        <h3>After the lesson</h3>
        <p>
          Go to <b>Live Classroom</b> and click <b>Results</b> next to a past session to see every question with each student's answer. You can still mark answers and
          add feedback there.
        </p>
      </>
    ),
  },
  {
    id: 'remote',
    audience: 'teacher',
    title: 'Using your phone or tablet as a remote',
    keywords: 'phone tablet remote controller pair qr code wireless mobile laser next slide video questions answer key disconnect',
    body: (
      <>
        <h3>Pairing</h3>
        <ol>
          <li>Start a live session on the classroom computer.</li>
          <li>
            Click <b>Pair phone</b> at the top of the screen.
          </li>
          <li>
            Scan the QR code with your phone's camera and open the link. Or open <code>/remote</code> on this website on your phone and type the 6-character code.
          </li>
        </ol>
        <p>
          The button changes to <b>Remote 1</b> when a phone is connected. You do not need to sign in on the phone. The phone controls <b>only this session</b>, and
          stops working when the session ends. Codes last 5 minutes and work once. The phone must be on a network that can reach this website (usually the school
          Wi-Fi).
        </p>
        <h3>What you can do from the phone</h3>
        <ul>
          <li>
            <b>Back</b> and <b>Next</b>: the large buttons at the bottom. Jump to any page from the page strip.
          </li>
          <li>
            <b>Slide</b>: touch and slide on the picture for a <b>laser pointer</b> on the big screen, or switch to <b>Draw</b> to write on it. Read your{' '}
            <b>speaker notes</b>. Switch students between following you and free browsing.
          </li>
          <li>
            <b>Media</b>: show, play, pause and skip videos and audio on the current page. Students' devices follow.
          </li>
          <li>
            <b>Questions</b>: ask questions placed on the page, or a quick check (A–D, true/false, yes/no, “how sure are you?”, one word, short answer). See answers
            arrive. The <b>correct answer is marked on your phone only</b>, so you can check understanding without showing it on the projector. Close, reveal and
            mark answers.
          </li>
          <li>
            <b>Class</b>: how many students are connected, who has not answered, and buttons to disconnect the phone or end the session.
          </li>
        </ul>
        <h3>Disconnecting</h3>
        <p>
          On the computer, click <b>Remote</b> and then <b>Disconnect</b> next to the device. Or on the phone, open <b>Class → Disconnect this phone</b>. Ending the session
          disconnects all phones.
        </p>
      </>
    ),
  },
  {
    id: 'cards',
    audience: 'teacher',
    title: 'QR response cards: creating, assigning and printing',
    keywords: 'qr response cards plickers print assign reassign replace lost spare card number pdf',
    body: (
      <>
        <p>Response cards let students answer without a phone or computer. Each student has a numbered card with a QR code and the letters A, B, C and D on its four edges.</p>
        <h3>Create and assign</h3>
        <ol>
          <li>
            Go to <b>Response Cards → Manage cards</b> for a class (or <b>Response cards</b> on the class page).
          </li>
          <li>
            Click <b>Create cards</b>. Every student gets the next free number. Add a few <b>spare cards</b> for new students.
          </li>
          <li>
            To give a card to someone else, choose the student in the card's list. Each student has only one card, so giving them a new one frees their old one.
          </li>
        </ol>
        <h3>Print</h3>
        <p>
          Click <b>Print class set</b> and choose the size, then print the PDF at 100% on white paper. Bigger cards can be read from further away:
        </p>
        <ul>
          <li>
            <b>4 per page</b> (7.5 cm codes): up to about 2 m. Good for small groups.
          </li>
          <li>
            <b>2 per page</b> (11 cm codes): up to about 3 m. Good for most classrooms.
          </li>
          <li>
            <b>1 per page</b> (15 cm codes): up to about 4 m. Good for large rooms.
          </li>
        </ul>
        <p>Cards last longer on thick paper or laminated (use matt lamination: shiny plastic can reflect light and stop the code being read).</p>
        <h3>Lost cards</h3>
        <p>
          Click <b>Replace lost card</b>. The old card stops working immediately, so nobody else can answer with it, and a new card with the <b>same number</b> is made
          for the same student. Print it from the window that opens.
        </p>
      </>
    ),
  },
  {
    id: 'cards-scanning',
    audience: 'teacher',
    title: 'QR response cards: scanning answers',
    keywords: 'scan cards camera phone orientation letter top results missing photo live https',
    body: (
      <>
        <ol>
          <li>Start a live session and pair your phone (see “Using your phone or tablet as a remote”).</li>
          <li>
            Ask a <b>multiple-choice question with up to 4 choices</b>, a <b>true/false</b> question or a <b>single-choice poll</b>. The choices show on the board
            with their letters. On your phone you can also tap a quick card question in the <b>Scan cards</b> tab.
          </li>
          <li>
            Students turn their card so <b>the letter of their answer is at the top</b>, and hold it up facing you. For true/false questions, A is True and B is
            False.
          </li>
          <li>
            On the phone, open <b>Scan cards</b> and slowly sweep the camera across the room. Each card gets a box: <b>green</b> means saved, <b>orange</b> means
            still reading, <b>red</b> means a problem (a card from another class, a replaced card, or a letter that is not an answer).
          </li>
          <li>
            Watch <b>“x of y answered”</b> and the list of students who have not answered yet. Results update on the board straight away.
          </li>
          <li>
            When everyone is scanned, <b>Close answers</b> or <b>Reveal answer</b> as usual.
          </li>
        </ol>
        <h3>Understanding card orientation</h3>
        <p>
          The letter at the top of the card is the answer. Small text next to each letter shows the card number and the student's name, the right way up, so
          students can check they have their own card. A card held diagonally is not counted, so a card that is being turned never gives a wrong answer. If a student
          changes their mind, scan them again: the latest reading counts while the question is open. Students with devices can also answer on them, and the latest
          answer counts.
        </p>
        <h3>Live scan or photo</h3>
        <p>
          <b>Live scan</b> uses the camera continuously. Browsers only allow it on a secure (https) website. <b>Take a photo</b> works everywhere: take a picture of
          the class (or of each side of the room) and every card in it is read. Photos have more detail, so they can read cards from further away.
        </p>
        <h3>Troubleshooting scanning</h3>
        <ul>
          <li>
            <b>Cards at the back are not found</b>: use the zoom slider, walk closer, take a photo, or print bigger cards.
          </li>
          <li>
            <b>A card shows red</b>: it belongs to another class or was replaced. Check the card number with the student.
          </li>
          <li>
            <b>Glare or shadow</b>: ask students to tilt the card slightly, avoid bright windows behind them, and keep fingers off the black squares.
          </li>
          <li>
            <b>The camera does not open</b>: allow camera access for this website in the phone's settings, or use <b>Take a photo</b>.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'activities',
    audience: 'teacher',
    title: 'Student activities: worksheets students work on',
    keywords: 'activity activities worksheet assignment blank pages lined graph paper workspace due date close reopen student work',
    body: (
      <>
        <p>
          An <b>activity</b> gives every student their own copy of some pages to work on, on any device. Use it for worksheets, practice, sketching, working out
          maths, or collecting photos of practical work.
        </p>
        <ol>
          <li>
            Go to <b>Student Activities → New activity</b>.
          </li>
          <li>Choose the class and give the activity a title and, if you like, short instructions.</li>
          <li>
            Choose the pages: <b>From my library</b> (any PDF, PowerPoint, Word file or picture you uploaded to Presentations) or <b>Blank pages</b> on plain,
            lined, squared, graph or dotted paper.
          </li>
          <li>Optionally set a due date, then click <b>Create activity</b>. Students see it straight away under My Activities.</li>
        </ol>
        <h3>What students can do on the pages</h3>
        <ul>
          <li>Write and draw with a pen or highlighter, erase, and undo or redo.</li>
          <li>Type text boxes, and add lines, arrows, rectangles, circles and triangles.</li>
          <li>Add formulas with a maths keyboard, and graphs: type expressions such as 2x + 1 or x^2 − 4 and plot points.</li>
          <li>Add a picture or a photo from their camera, and record their voice to explain their thinking.</li>
          <li>Use an on-screen ruler (a line drawn along its top edge becomes perfectly straight) and a protractor.</li>
        </ul>
        <p>
          Work saves automatically as students go. If the connection drops, changes are kept on the device and saved when it comes back. When they are finished,
          students click <b>Hand in</b>.
        </p>
        <h3>Closing an activity</h3>
        <p>
          On the activity page click <b>Close activity</b> to stop all changes (for example at the deadline). <b>Reopen</b> lets students continue. Deleting an
          activity permanently removes all the students' work on it.
        </p>
      </>
    ),
  },
  {
    id: 'monitoring',
    audience: 'teacher',
    title: 'Watching work live, helping and giving feedback',
    keywords: 'monitor live grid student work help raised hand feedback stamps comments red pen return resubmit mark',
    body: (
      <>
        <p>
          Open an activity from <b>Student Activities</b> to see every student as a live preview of the page they are working on. Previews update as they write.
          Use the filters to show students who <b>Need help</b>, are <b>Working</b>, have <b>Handed in</b> or have <b>Not started</b>.
        </p>
        <h3>Help requests</h3>
        <p>
          When a student taps <b>Ask for help</b>, their tile is outlined in orange and they appear under <b>Help requests</b> with their note. Click <b>Open</b> to
          see their work, and the tick when you have helped them. The student is told that you have seen their question.
        </p>
        <h3>Marking and feedback</h3>
        <ol>
          <li>Click a student's preview to open their work. Use Previous and Next to move between students.</li>
          <li>
            Mark the pages with <b>stamps</b> (tick, cross, star, question mark, smiley), <b>comments</b> (sticky notes), the <b>pen</b> and <b>text</b>. Your marks
            sit on their own layer: you cannot change the student's work, and they cannot change your marks. Pages with your marks get a red dot.
          </li>
          <li>
            Type <b>written feedback</b> and click <b>Save feedback</b>, or <b>Return to student</b>. Returning shows the feedback to the student and lets them
            make changes and hand in again.
          </li>
        </ol>
        <p>Students find everything you send under <b>My Feedback</b>, including feedback you wrote on their answers in live lessons.</p>
      </>
    ),
  },
  {
    id: 'work-time',
    audience: 'teacher',
    title: 'Work time and raised hands in a live lesson',
    keywords: 'live session student work time activity raise hand help presenter phone remote back to slides',
    body: (
      <>
        <p>
          During a live lesson, click <b>Student work</b> in the top bar and choose an activity for the class (or create one). Every student in the lesson switches
          from your slides to their own copy of the activity. A green bar on your screen shows that work time is on.
        </p>
        <ul>
          <li>
            Click <b>Watch their work</b> to open the live monitor in a new tab (useful on a second screen).
          </li>
          <li>
            Click <b>Back to slides</b> when you are ready to continue presenting. Students' work is saved and they can finish it later from My Activities.
          </li>
          <li>You can still ask questions during work time; they appear over the students' pages.</li>
        </ul>
        <h3>Raised hands</h3>
        <p>
          Students can tap <b>Raise hand</b> at any time in a lesson, or <b>Ask for help</b> during work time. Raised hands appear at the top of the side panel and
          on the <b>Class</b> tab of a paired phone, with a counter on the side-panel button. Tap the tick when you have answered.
        </p>
      </>
    ),
  },
  {
    id: 'quizzes',
    audience: 'teacher',
    title: 'Quizzes: building a quiz',
    keywords: 'quiz game kahoot build questions time limit double points streak bonus duplicate',
    body: (
      <>
        <ol>
          <li>
            Go to <b>Quizzes → New quiz</b> and give it a title.
          </li>
          <li>
            Click <b>Add from question bank</b> or <b>New question</b>. Quizzes use multiple choice, multiple select, true/false, short answer, numerical, fill
            in the blanks, ordering and poll questions.
          </li>
          <li>
            For each question choose a <b>time limit</b> (5 seconds to 4 minutes) and the points: <b>Standard</b>, <b>Double points</b> or <b>No points</b>{' '}
            (good for warm-ups and polls). Use the arrows to change the order.
          </li>
          <li>
            Click <b>Save</b>, then <b>Play</b>.
          </li>
        </ol>
        <h3>How points work</h3>
        <p>
          A correct answer scores up to <b>1000 points</b> (2000 with double points). Answering straight away keeps all the points; answering as time runs out keeps
          half. Wrong answers and no answer score 0. Fill in the blanks and ordering give part of the points for a partly right answer. With the <b>streak bonus</b>,
          students get +100 for 2 right in a row, +200 for 3, up to +500. All scoring happens on the server by these fixed rules.
        </p>
        <p>Editing a quiz does not change games already played: each game keeps its own copy of the questions and results.</p>
      </>
    ),
  },
  {
    id: 'quiz-live',
    audience: 'teacher',
    title: 'Quizzes: playing a live game',
    keywords: 'live game lobby pin teams nicknames leaderboard final standings podium music next keyboard reveal results csv',
    body: (
      <>
        <ol>
          <li>
            Click <b>Play</b>, choose the class and <b>Live game</b>, set the options and click <b>Open the game lobby</b>. Show your screen on the projector.
          </li>
          <li>
            Students go to <b>/join</b> and type the PIN (the same box they use for lessons), scan the QR code, or tap <b>Join</b> on their home page. Their names
            appear in the lobby.
          </li>
          <li>
            Click <b>Start game</b>. Each question shows for 3 seconds before students can answer. The board shows the timer and how many have answered.
          </li>
          <li>
            When time runs out, or everyone has answered, the answer is revealed with a chart. Click <b>Leaderboard</b>, then <b>Next question</b>. You can also
            press <K>Space</K>, <K>Enter</K> or <K>→</K>, end a question early with <b>Show answer</b>, or give <b>+15 s</b>.
          </li>
          <li>After the last question the final standings show the top three, then everyone else. Click <b>See full results</b>.</li>
        </ol>
        <h3>Options</h3>
        <ul>
          <li>
            <b>Teams</b> (2–6): students are put into balanced teams at random when the game starts. A team's score is the average of its members, so smaller
            teams are not at a disadvantage.
          </li>
          <li>
            <b>Fun nicknames</b>: the board shows names like “Brave Otter” instead of real names. Students cannot type their own, so nothing unkind can appear. You
            always see real names in the results.
          </li>
          <li>
            <b>Questions on students' devices</b>: turn off to show questions only on the board; devices then show the answer letters (A, B, C, D) only.
          </li>
          <li>
            <b>Music</b> plays on your screen only. Use the speaker button to mute it.
          </li>
        </ul>
        <h3>Results</h3>
        <p>
          Results list every student with their score, correct answers, best streak, average time and each answer, and every question with how many got it right.
          Click <b>Download spreadsheet (CSV)</b> to open them in Excel or Google Sheets. Past games are under <b>Quizzes → Past games</b>.
        </p>
      </>
    ),
  },
  {
    id: 'quiz-challenge',
    audience: 'teacher',
    title: 'Quizzes: self-paced challenges',
    keywords: 'challenge homework self paced deadline own pace progress',
    body: (
      <>
        <p>
          A challenge lets students play a quiz on their own, in class or at home, until a deadline. Each question still has its timer, and faster correct answers
          score more.
        </p>
        <ol>
          <li>
            Click <b>Play</b>, choose <b>Self-paced challenge</b> and a deadline.
          </li>
          <li>Students see it on their home page and tap Start. They see whether they were right after each question.</li>
          <li>
            Open the challenge from <b>Quizzes</b> to watch progress and the leaderboard. You can change the deadline, or end the challenge early.
          </li>
        </ol>
      </>
    ),
  },
  {
    id: 'reports',
    audience: 'teacher',
    title: 'Reports: class, student and question results',
    keywords: 'reports analytics attendance accuracy answer rate students questions revisit progress export excel pdf csv',
    body: (
      <>
        <p>
          Open <b>Reports</b>, choose a class and a period (last 7, 30 or 90 days, 12 months, all time or your own dates). The period and tab are kept in the
          address, so you can bookmark a report.
        </p>
        <ul>
          <li>
            <b>Overview</b>: key figures, accuracy and attendance for each lesson (hover a column for details, or open “Show as a table”), and{' '}
            <b>questions to revisit</b>: those answered below an accuracy you choose, with the most common wrong answer.
          </li>
          <li>
            <b>Students</b>: attendance, answer rate, accuracy, activities handed in (and late), quiz accuracy and help requests. Click a heading to sort; click a
            student for their full record, including every answer and your feedback.
          </li>
          <li>
            <b>Lessons</b>, <b>Questions</b>, <b>Activities</b> and <b>Quizzes</b>: one row each. Click a lesson to see its results.
          </li>
        </ul>
        <h3>How the figures are worked out</h3>
        <ul>
          <li>Attendance: lessons a student joined, out of the class's live lessons in the period.</li>
          <li>Answer rate: questions answered, out of those asked while the student was in the lesson.</li>
          <li>Accuracy: the average mark on marked answers, counting partly right answers in part. Polls, word clouds and answers you have not marked yet are left out.</li>
          <li>Handed in: activities set in the period that were handed in; late means after the due date.</li>
        </ul>
        <p>Reports only count and average what happened. They do not predict results or label students, and no AI is used.</p>
      </>
    ),
  },
  {
    id: 'exports',
    audience: 'teacher',
    title: 'Exporting to Excel, PDF and CSV',
    keywords: 'export download excel xlsx pdf csv spreadsheet print share results',
    body: (
      <>
        <p>
          Click <b>Export</b> on a report, a student's record, a lesson's results, an activity or a quiz's results:
        </p>
        <ul>
          <li>
            <b>Excel workbook (.xlsx)</b>: a summary sheet plus one sheet per table, with real numbers, percentages and dates you can sort, filter and chart.
          </li>
          <li>
            <b>PDF document</b>: the key figures, a chart and every table, ready to print or attach to an email (for example for a parent meeting).
          </li>
          <li>
            <b>Spreadsheet (.csv)</b>: the table you are looking at, for any spreadsheet or school system.
          </li>
        </ul>
        <p>Dates and times use your device's time zone. Exports contain student names: store and share them as your school's data policy requires.</p>
      </>
    ),
  },
  {
    id: 'tutorials-manuals',
    audience: 'teacher',
    title: 'Tutorials and PDF manuals',
    keywords: 'tutorial tour walkthrough guide pdf manual download print training onboarding',
    body: (
      <>
        <h3>Interactive tutorials</h3>
        <p>
          Short guided tours point at the real buttons on each page and explain what they do. The first one is offered on your Dashboard. To see them all, go to{' '}
          <b>Help &amp; User Manual → Interactive tutorials</b> and click <b>Start</b>. Use <b>Next</b> and <b>Back</b>, or press <K>Esc</K> to stop at any time.
        </p>
        <p>
          A tutorial is marked <b>Done</b> when you finish it. To be offered them again, go to <b>Account Settings → Mark all tutorials as not done</b>.
        </p>
        <h3>PDF manuals</h3>
        <p>
          <b>Help &amp; User Manual → Download the manual (PDF)</b> gives you this manual as a PDF, with a contents page and bookmarks. The <b>Teacher manual</b> covers
          everything on these pages. The <b>Student manual</b> is a short guide you can print or share with your class. The PDF always matches the version of the app
          you are using.
        </p>
      </>
    ),
  },
  {
    id: 'accessibility',
    audience: 'teacher',
    title: 'Display settings and accessibility',
    keywords: 'accessibility display text size larger contrast motion animation keyboard screen reader underline spacing dyslexia low vision',
    body: (
      <>
        <p>
          Everyone can change how the app looks for them in <b>Account Settings → Display and accessibility</b>. The settings follow your account to any device:
        </p>
        <ul>
          <li>
            <b>Text and button size</b>: Standard, Large or Larger. Everything grows, including buttons.
          </li>
          <li>
            <b>Contrast</b>: High contrast uses darker text and stronger borders.
          </li>
          <li>
            <b>Text spacing</b>: Wider spacing between lines, words and letters.
          </li>
          <li>
            <b>Links</b>: Always underlined.
          </li>
          <li>
            <b>Motion</b>: Reduce motion turns off animations such as celebration effects. With Follow my device, the app does what your device’s own setting asks.
          </li>
        </ul>
        <h3>Using the keyboard</h3>
        <ul>
          <li>
            <K>Tab</K> and <K>Shift</K>+<K>Tab</K> move between buttons and fields; <K>Enter</K> or <K>Space</K> presses a button.
          </li>
          <li>
            On every page, the first <K>Tab</K> shows <b>Skip to main content</b>.
          </li>
          <li>
            <K>Esc</K> closes a dialog or stops a tutorial. Focus goes back to where you were.
          </li>
          <li>The presenter and quiz screens have their own keys, listed in “Running a live session”, “Annotating, laser pointer and zoom” and “Quizzes: playing a live game”.</li>
        </ul>
        <h3>Screen readers</h3>
        <p>
          Pages, dialogs, charts and live updates are labelled for screen readers. Students who cannot draw or see a graph can answer questions that take typed or
          multiple-choice answers; choose those question types when a student needs them.
        </p>
      </>
    ),
  },
  {
    id: 'classroom-tools',
    audience: 'teacher',
    title: 'Classroom tools: timer, noise meter, brain break, random picker and points',
    keywords: 'tools timer countdown stopwatch noise meter sound volume brain break stretch breathe random picker name picker points rewards behaviour reward class dojo',
    body: (
      <>
        <p>
          Open the tools from <b>Classroom Tools</b> in the menu (choose the class first), or from the <b>Tools</b> button in the presenter during a live lesson. Each
          tool fills the screen for the board; switch tools with the buttons at the top and close with <K>Esc</K> or ✕.
        </p>
        <ul>
          <li>
            <b>Timer:</b> count down (1–15 minutes or your own time) or use the stopwatch. <K>Space</K> starts and pauses; +30 s and +1 min add time. A chime plays at
            the end. The timer keeps running if you close it, and the presenter's Tools button shows the time left.
          </li>
          <li>
            <b>Noise meter:</b> listens to the room's volume and shows "Nice and calm", "Getting louder" or "Too loud!". Move the <b>Limit</b> to suit the activity, and
            turn on a sound if you like. Nothing is recorded, saved or sent. The microphone works when Conek is opened over <code>https://</code>, or at{' '}
            <code>http://localhost</code> on the computer running it.
          </li>
          <li>
            <b>Brain break:</b> a guided minute or two of breathing, stretching, moving or noticing your senses, with big instructions that change by themselves.
          </li>
          <li>
            <b>Random picker:</b> picks a student. With <b>Everyone gets a turn before repeats</b> on, nobody is picked twice until everyone has been picked. In a live
            lesson it can pick only students who are in the lesson. Give the picked student a point with one tap.
          </li>
          <li>
            <b>Points:</b> tap a student to give a point (−1 takes one away), choose a reason first if you like, or give <b>Everyone +1</b>. <b>Undo</b> removes the last
            award, and <b>Start again</b> sets the class back to 0. Points are saved for the class.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'board-app',
    audience: 'teacher',
    title: 'Using Conek full screen on an interactive board',
    keywords: 'interactive board smartboard projector full screen install app kiosk touch panel desktop shortcut',
    body: (
      <>
        <p>Conek works on any interactive board, touch panel or projector that has a web browser (Chrome or Edge is best).</p>
        <ul>
          <li>
            <b>Full screen:</b> the full-screen button at the bottom of the menu (or <K>F11</K>) hides the browser bars. The presenter and quiz screens have their own
            full-screen button too. Press <K>Esc</K> to leave full screen.
          </li>
          <li>
            <b>Install as an app:</b> in Chrome or Edge, click the download button at the bottom of the menu (or the install icon at the right of the address bar). Conek
            then has its own icon on the desktop or Start menu and opens in its own full-screen window, like a board program. On an iPad, tap Share → Add to Home Screen.
          </li>
          <li>
            <b>Touch and pens:</b> draw on slides with a finger or the board's pen; the toolbar buttons are large enough to tap, and the zoom buttons in the presenter make details bigger for the class.
          </li>
          <li>Sign out at the end of the lesson if other teachers use the same board (the sign-out button is next to your name).</li>
        </ul>
      </>
    ),
  },
  {
    id: 'troubleshooting',
    audience: 'teacher',
    title: 'Troubleshooting',
    keywords: 'problem error connection reconnecting upload failed browser camera password student cannot join',
    body: (
      <>
        <h3>A student cannot join</h3>
        <ul>
          <li>Check that they typed the PIN currently on your screen. PINs change for every session.</li>
          <li>
            Check that the student is in this class. If they see “You are not in the class for this session”, add them on the class page.
          </li>
          <li>Students need to be signed in. The QR code takes them to the sign-in page first if needed.</li>
        </ul>
        <h3>“Reconnecting…” appears</h3>
        <p>The connection dropped. The page reconnects automatically and catches up with the current page and annotations. If it stays, check the Wi-Fi.</p>
        <h3>An upload is refused or a conversion fails</h3>
        <p>
          PowerPoint, Word, PDF and image files are accepted, up to the limit shown in the upload box. Password-protected or damaged files cannot be opened. Open the
          file, save a fresh copy, and try again, or save it as PDF.
        </p>
        <h3>A video does not play for a student</h3>
        <p>
          Ask the student to tap <b>Tap to play with your class</b>. Some browsers block sound until the page is tapped once. Check that the student's device is not muted.
        </p>
        <h3>A slide looks different from PowerPoint</h3>
        <p>
          Open the file's <b>Report</b>. It lists fonts that were replaced and features such as SmartArt that may look slightly different. Installing the missing fonts
          on the server and clicking <b>Try again</b> fixes font differences.
        </p>
        <h3>The phone will not pair</h3>
        <ul>
          <li>Codes expire after 5 minutes and work once. Click <b>Pair phone</b> again for a new one.</li>
          <li>The phone must reach the same website address as the computer. On a school network, the phone may need to be on the school Wi-Fi.</li>
          <li>After 12 failed codes, wait 10 minutes before trying again.</li>
        </ul>
        <h3>Supported browsers</h3>
        <p>Use a current version of Chrome, Edge, Safari or Firefox.</p>
      </>
    ),
  },
  {
    id: 'coming-soon',
    audience: 'teacher',
    title: 'What is coming next',
    keywords: 'roadmap future questions quiz polls worksheets mobile controller qr cards reports powerpoint word video',
    body: (
      <>
        <p>These features are planned and are not available yet:</p>
        <ul>
          <li>Playing PowerPoint animations and transitions</li>
        </ul>
      </>
    ),
  },

  // ───────── Student ─────────
  {
    id: 'student-start',
    audience: 'student',
    title: 'Signing in and joining your class',
    keywords: 'student sign in password class code join class account',
    body: (
      <>
        <p>Your teacher either gives you a username and temporary password, or a class code.</p>
        <ul>
          <li>
            <b>Username and password:</b> sign in, then choose your own password. Keep it private.
          </li>
          <li>
            <b>Class code:</b> on the sign-in page, choose <b>Create your student account</b>, enter the code, your name and a password.
          </li>
        </ul>
        <p>
          Already have an account and got a new class code? Click <b>Join a class</b> on your home page.
        </p>
        <p>Forgot your password? Ask your teacher to reset it.</p>
      </>
    ),
  },
  {
    id: 'student-session',
    audience: 'student',
    title: 'Joining a live lesson',
    keywords: 'student join session pin qr code live lesson follow teacher pages',
    body: (
      <>
        <ol>
          <li>
            Click <b>Join a session</b> and type the 6-digit PIN on your teacher's screen. Or scan the QR code on the board with your camera.
          </li>
          <li>If your class is live, you can also click <b>Join now</b> on your home page.</li>
        </ol>
        <p>
          While <b>Following your teacher</b> is shown, your screen moves with the teacher. When your teacher switches on <b>Free browsing</b>, you can use the arrows
          to move through the pages and zoom. Click <b>Go to teacher's page</b> to catch up.
        </p>
        <p>
          If you see <b>Reconnecting…</b>, wait a moment. The lesson catches up automatically.
        </p>
        <p>
          Have a question? Tap <b>Raise hand</b>. Your teacher sees it; tap again to lower it. When your teacher starts <b>work time</b>, your screen changes to your
          own copy of an activity (see “Doing activities and worksheets”).
        </p>
        <p>
          Videos and sounds play when your teacher plays them. Use the speaker button to mute your device. If you see <b>Tap to play with your class</b>, tap it once.
        </p>
      </>
    ),
  },
  {
    id: 'student-cards',
    audience: 'student',
    title: 'Answering with your response card',
    keywords: 'card qr answer hold up letter top',
    body: (
      <>
        <p>Your teacher may give you a paper card with a square code and the letters A, B, C and D on its edges. Your number and name are printed next to each letter.</p>
        <ol>
          <li>Read the question and its lettered answers on the board.</li>
          <li>Turn your card so the letter of your answer is at the top.</li>
          <li>Hold it up facing the teacher, with your fingers on the white edges, not on the black squares.</li>
          <li>Keep it still until your teacher has scanned the room.</li>
        </ol>
        <p>For true or false questions, A means True and B means False. Look after your card. If you lose it, tell your teacher: they will give you a new one.</p>
      </>
    ),
  },
  {
    id: 'student-questions',
    audience: 'student',
    title: 'Answering questions',
    keywords: 'student answer question send change timer result correct',
    body: (
      <>
        <p>When your teacher asks a question, it appears at the bottom of your screen.</p>
        <ol>
          <li>Choose or type your answer. For ordering questions, use the arrow buttons to move items up and down.</li>
          <li>
            Tap <b>Send answer</b>. You see <b>Answer sent</b>.
          </li>
          <li>
            If your teacher allows it, tap <b>Change answer</b> to send a new one before the question closes.
          </li>
        </ol>
        <p>A clock shows how much time is left, if there is a time limit. Your teacher sees your answer, but other students never see your name.</p>
        <p>
          When your teacher reveals the answer, you see whether you were right, the correct answer, and sometimes an explanation and how the class answered. Your
          teacher may also send you private feedback.
        </p>
        <p>
          If a question must be answered before moving on, you cannot go to later pages in free browsing until you answer it.
        </p>
      </>
    ),
  },

  {
    id: 'student-activities',
    audience: 'student',
    title: 'Doing activities and worksheets',
    keywords: 'student activity worksheet pen text formula graph picture photo record voice ruler protractor hand in help feedback',
    body: (
      <>
        <p>
          Open <b>My Activities</b> and tap an activity. You work on your own copy: only you and your teacher can see it. Use the page numbers to move between pages.
        </p>
        <ul>
          <li>
            <b>Pen</b> and <b>highlighter</b> to write and draw. <b>Eraser</b> removes whole lines. <b>Undo</b> and <b>Redo</b> fix mistakes.
          </li>
          <li>
            <b>Text</b>: tap where you want to type. <b>Shapes</b>: drag to draw lines, arrows and shapes.
          </li>
          <li>
            <b>Σ Formula</b>: tap the page, then type with the maths keyboard. <b>Graph</b>: type expressions like 2x + 1 and plot points.
          </li>
          <li>
            <b>Picture</b>: add a photo or picture. <b>Microphone</b>: record your voice to explain your answer.
          </li>
          <li>
            <b>Ruler</b>: drag it into place and draw along its top edge for a straight line. Drag the blue dot to turn it. The <b>protractor</b> works the same way.
          </li>
          <li>
            <b>Select</b> (arrow): drag your things to move them, or tap one and press delete. Double-tap text, formulas or graphs to change them.
          </li>
        </ul>
        <p>
          Your work saves by itself. <b>All changes saved</b> shows it is safe. If you see <b>Offline</b>, keep going: your work is sent when the connection comes
          back.
        </p>
        <p>
          Stuck? Tap <b>Ask for help</b> and say what you need. When you have finished, tap <b>Hand in</b>. If your teacher returns your work, you see their
          feedback and marks on your pages and can change it and hand it in again. Everything your teacher sends you is also under <b>My Feedback</b>.
        </p>
      </>
    ),
  },
  {
    id: 'student-quizzes',
    audience: 'student',
    title: 'Playing quizzes',
    keywords: 'quiz game pin join points leaderboard team challenge streak',
    body: (
      <>
        <p>
          When your teacher starts a quiz, tap <b>Join</b> on your home page, or go to <b>Join a session</b> and type the PIN on the board.
        </p>
        <ul>
          <li>Each question appears for a moment before you can answer. Tap your answer (each one has a letter, A, B, C or D, and its own colour), or type it and tap Send answer.</li>
          <li>Right answers score points: the faster you answer, the more you get. Several right in a row gives a streak bonus 🔥.</li>
          <li>After each question you see if you were right, your points and your place.</li>
          <li>In team games your team colour shows at the bottom of your screen.</li>
        </ul>
        <p>
          A <b>challenge</b> is a quiz you play on your own before a deadline. Tap Start on your home page; you can stop and continue later, but the timer runs once
          a question is open.
        </p>
      </>
    ),
  },
  {
    id: 'student-progress',
    audience: 'student',
    title: 'My Progress',
    keywords: 'progress my results accuracy lessons answers activities quizzes',
    body: (
      <>
        <p>
          <b>My Progress</b> shows your lessons, every answer you gave and whether it was right, your activities and teacher feedback, and your quiz scores. Choose
          a period at the top. You can download it as a PDF or a spreadsheet. Only you and your teachers can see it.
        </p>
      </>
    ),
  },

  // ───────── Admin ─────────
  {
    id: 'student-help',
    audience: 'student',
    title: 'Tutorials, display settings and the keyboard',
    keywords: 'tutorial tour text size bigger contrast motion keyboard accessibility student guide pdf',
    body: (
      <>
        <p>
          <b>Help &amp; User Manual → Interactive tutorials</b> has a short tour of the student pages. <b>Download the manual (PDF)</b> gives you this guide as a PDF.
        </p>
        <p>
          To make text bigger, add contrast, space out lines, underline links or turn off animations, go to <b>Account Settings → Display and accessibility</b>. Your choices follow you to
          any device you sign in on.
        </p>
        <p>
          You can use the app with only a keyboard: <K>Tab</K> moves to the next button, <K>Enter</K> presses it and <K>Esc</K> closes a box.
        </p>
      </>
    ),
  },
  {
    id: 'admin-usage',
    audience: 'admin',
    title: 'Usage report',
    keywords: 'usage report school teachers lessons activity adoption export',
    body: (
      <>
        <p>
          <b>Usage Report</b> shows, for a period you choose, how many lessons, questions, answers, activities and quizzes each teacher ran, how many students took
          part, and live lessons per week. It contains counts only, never students' answers. Export it as Excel, PDF or CSV.
        </p>
      </>
    ),
  },
  {
    id: 'admin-users',
    audience: 'admin',
    title: 'Managing users',
    keywords: 'admin users create teacher student administrator deactivate reset password role',
    body: (
      <>
        <p>
          Go to <b>Users</b>. Click <b>Create user</b> to add a teacher, student or administrator. They get a temporary password, which they must change when they
          first sign in.
        </p>
        <p>
          Click <b>Manage</b> to rename a user, change their role, reset their password or deactivate the account. Deactivated users are signed out straight away
          and cannot sign in. Nothing is deleted, so you can switch the account back on later.
        </p>
        <p>The school always keeps at least one active administrator, and you cannot remove your own administrator access.</p>
      </>
    ),
  },
  {
    id: 'admin-classes',
    audience: 'admin',
    title: 'Managing classes',
    keywords: 'admin classes create assign teacher students archive',
    body: (
      <>
        <p>
          <b>Classes</b> lists every class in the school. Click <b>Create class</b> and pick the teacher. Open a class to add students (new or existing accounts),
          remove them, reset passwords, change the teacher, or archive the class.
        </p>
      </>
    ),
  },
  {
    id: 'admin-manuals',
    audience: 'admin',
    title: 'Manuals, tutorials and accessibility',
    keywords: 'admin manual pdf download complete training tutorials accessibility statement',
    body: (
      <>
        <p>
          <b>Help &amp; User Manual → Download the manual (PDF)</b> offers four PDFs: the <b>Complete manual</b>, the <b>Administrator manual</b>, the <b>Teacher manual</b> and the{' '}
          <b>Student manual</b>. They carry your school name on the cover and always match the installed version, so they are suitable for staff training.
        </p>
        <p>
          Each person can take the interactive tutorials from Help and choose their own display settings in <b>Account Settings</b>. The project's ACCESSIBILITY.md file
          describes how the app was tested and its known limitations.
        </p>
      </>
    ),
  },
  {
    id: 'admin-settings',
    audience: 'admin',
    title: 'School settings and monitoring',
    keywords: 'admin settings school name sign up permissions activity log usage',
    body: (
      <>
        <p>
          <b>School Settings</b> sets the school name and whether teachers and students may create their own accounts.
        </p>
        <p>
          <b>Overview</b> shows usage figures. <b>Activity Log</b> lists sign-ins, account changes, uploads and live sessions.
        </p>
      </>
    ),
  },
];

