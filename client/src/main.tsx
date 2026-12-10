import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import { AuthProvider, homeFor, useAuth } from './auth';
import { Layout, RequireAuth } from './components/Layout';
import { Spinner, ToastProvider } from './components/ui';
import { AccountPage } from './pages/AccountPage';
import { AdminActivity, AdminClasses, AdminOverview, AdminSettings, AdminUsers } from './pages/admin/AdminPages';
import { ChangePasswordPage, LoginPage, SignupPage } from './pages/Auth';
import { HelpPage } from './pages/HelpPage';
import { JoinSessionPage, StudentHome } from './pages/student/StudentPages';
import { CardsHub, ClassCards } from './cards/CardPages';
import { QuestionBankPage } from './questions/BankPages';
import { LessonEditor } from './questions/LessonEditor';
import { ClassDetail, TeacherClasses, TeacherDashboard, TeacherLibrary, TeacherLive } from './pages/teacher/TeacherPages';
import { ToolsPage } from './tools/ToolsPage';

const RemotePage = lazy(() => import('./remote/RemotePage').then((m) => ({ default: m.RemotePage })));
const work = () => import('./work/ActivityPages');
const TeacherActivities = lazy(() => work().then((m) => ({ default: m.TeacherActivities })));
const ActivityMonitor = lazy(() => work().then((m) => ({ default: m.ActivityMonitor })));
const ReviewWork = lazy(() => work().then((m) => ({ default: m.ReviewWork })));
const StudentActivities = lazy(() => work().then((m) => ({ default: m.StudentActivities })));
const StudentActivity = lazy(() => work().then((m) => ({ default: m.StudentActivity })));
const StudentFeedback = lazy(() => work().then((m) => ({ default: m.StudentFeedback })));
const quiz = () => import('./games/QuizPages');
const QuizzesPage = lazy(() => quiz().then((m) => ({ default: m.QuizzesPage })));
const QuizEditorPage = lazy(() => quiz().then((m) => ({ default: m.QuizEditorPage })));
const GameResultsPage = lazy(() => quiz().then((m) => ({ default: m.GameResultsPage })));
const GamePage = lazy(() => import('./games/GamePage').then((m) => ({ default: m.GamePage })));
const rep = () => import('./reports/ReportPages');
const ClassReportPage = lazy(() => rep().then((m) => ({ default: m.ClassReportPage })));
const StudentReportPage = lazy(() => rep().then((m) => ({ default: m.StudentReportPage })));
const MyProgressPage = lazy(() => rep().then((m) => ({ default: m.MyProgressPage })));
const SchoolReportPage = lazy(() => rep().then((m) => ({ default: m.SchoolReportPage })));
const L = ({ children }: { children: React.ReactNode }) => <Suspense fallback={<Spinner />}>{children}</Suspense>;
const SessionPage = lazy(() => import('./live/SessionPage').then((m) => ({ default: m.SessionPage })));

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/remote"
        element={
          <Suspense fallback={<Spinner />}>
            <RemotePage />
          </Suspense>
        }
      />
      <Route path="/signup/teacher" element={<SignupPage role="teacher" />} />
      <Route path="/signup/student" element={<SignupPage role="student" />} />
      <Route
        path="/change-password"
        element={
          <RequireAuth>
            <ChangePasswordPage />
          </RequireAuth>
        }
      />
      <Route
        path="/game/:id"
        element={
          <RequireAuth>
            <Suspense fallback={<Spinner />}>
              <GamePage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/session/:id"
        element={
          <RequireAuth>
            <Suspense fallback={<Spinner />}>
              <SessionPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/join" element={<JoinSessionPage />} />
        <Route path="/join/:pin" element={<JoinSessionPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/account" element={<AccountPage />} />
      </Route>
      <Route
        element={
          <RequireAuth roles={['teacher']}>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/teacher" element={<TeacherDashboard />} />
        <Route path="/teacher/classes" element={<TeacherClasses />} />
        <Route path="/teacher/classes/:id" element={<ClassDetail />} />
        <Route path="/teacher/library" element={<TeacherLibrary />} />
        <Route path="/teacher/live" element={<TeacherLive />} />
        <Route path="/teacher/questions" element={<QuestionBankPage />} />
        <Route path="/teacher/cards" element={<CardsHub />} />
        <Route path="/teacher/classes/:id/cards" element={<ClassCards />} />
        <Route path="/teacher/library/:id/questions" element={<LessonEditor />} />
        <Route path="/teacher/reports" element={<L><ClassReportPage /></L>} />
        <Route path="/teacher/tools" element={<L><ToolsPage /></L>} />
        <Route path="/teacher/reports/classes/:cid/students/:sid" element={<L><StudentReportPage /></L>} />
        <Route path="/teacher/quizzes" element={<L><QuizzesPage /></L>} />
        <Route path="/teacher/quizzes/:id" element={<L><QuizEditorPage /></L>} />
        <Route path="/teacher/games/:id/results" element={<L><GameResultsPage /></L>} />
        <Route path="/teacher/activities" element={<L><TeacherActivities /></L>} />
        <Route path="/teacher/activities/:id" element={<L><ActivityMonitor /></L>} />
        <Route path="/teacher/activities/:id/work/:sid" element={<L><ReviewWork /></L>} />
      </Route>
      <Route
        element={
          <RequireAuth roles={['student']}>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/student" element={<StudentHome />} />
        <Route path="/student/activities" element={<L><StudentActivities /></L>} />
        <Route path="/student/activities/:id" element={<L><StudentActivity /></L>} />
        <Route path="/student/progress" element={<L><MyProgressPage /></L>} />
        <Route path="/student/feedback" element={<L><StudentFeedback /></L>} />
      </Route>
      <Route
        element={
          <RequireAuth roles={['admin']}>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/admin" element={<AdminOverview />} />
        <Route path="/admin/users" element={<AdminUsers />} />
        <Route path="/admin/reports" element={<L><SchoolReportPage /></L>} />
        <Route path="/admin/classes" element={<AdminClasses />} />
        <Route path="/admin/classes/:id" element={<ClassDetail basePath="/admin/classes" />} />
        <Route path="/admin/activity" element={<AdminActivity />} />
        <Route path="/admin/settings" element={<AdminSettings />} />
      </Route>
      <Route path="*" element={<Home />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
