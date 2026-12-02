import { createBrowserRouter } from 'react-router';
import StyleguidePage from './styleguide';
import { AppShell } from './shell/app-shell';
import { PlaceholderPage } from './shell/placeholder-page';
import { ProtectedRoute } from '@/features/auth/protected-route';
import { LoginPage } from '@/features/auth/login-page';
import { ForgotPasswordPage } from '@/features/auth/forgot-password-page';
import { ResetPasswordPage } from '@/features/auth/reset-password-page';
import { TodayPage } from '@/features/today/today-page';
import { LeadsPage } from '@/features/leads/leads-page';
import { FinancePage } from '@/features/finance/finance-page';
import { DocumentEditor } from '@/features/finance/document-editor';
import { ExpensesPage } from '@/features/finance/expenses-page';
import { PrintView } from '@/features/finance/print-view';
import { RecruitmentPage } from '@/features/recruitment/recruitment-page';
import { VacancyPipelinePage } from '@/features/recruitment/vacancy-pipeline-page';
import { VacancyEditorPage } from '@/features/recruitment/vacancy-editor-page';
import { ApplicationReviewPage } from '@/features/recruitment/application-detail-sheet';
import { TalentPoolPage } from '@/features/recruitment/talent-pool-page';
import { ShortlistPrintView } from '@/features/recruitment/shortlist-print-view';
import { SiftReportPrintView } from '@/features/recruitment/sift-report-print-view';
import { ContactsPage } from '@/features/directory/contacts-page';
import { OrganisationsPage } from '@/features/directory/organisations-page';
import { TasksPage } from '@/features/tasks/tasks-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { ProjectsPage } from '@/features/projects/projects-page';
import { AcademyPage } from '@/features/academy/academy-page';

/** Placeholder routes, tagged with the phase that will build each for real. */
const placeholders: { path: string; title: string; phase: string }[] = [
  { path: 'content', title: 'Content', phase: 'Phase 6' },
  { path: 'reports', title: 'Reports', phase: 'Phase 6' },
];

export const router = createBrowserRouter([
  // Public — the only routes that do not require a session.
  { path: '/login', element: <LoginPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },

  // Document print/PDF view — rendered WITHOUT the app shell.
  {
    path: '/finance/:id/print',
    element: (
      <ProtectedRoute>
        <PrintView />
      </ProtectedRoute>
    ),
  },

  // Recruitment shortlist pack — rendered WITHOUT the app shell, like the finance print view.
  {
    path: '/recruitment/:vacancyId/shortlist',
    element: (
      <ProtectedRoute>
        <ShortlistPrintView />
      </ProtectedRoute>
    ),
  },

  // Recruitment executive AI sift report — rendered WITHOUT the app shell for clean PDF export.
  {
    path: '/recruitment/:vacancyId/sift-report',
    element: (
      <ProtectedRoute>
        <SiftReportPrintView />
      </ProtectedRoute>
    ),
  },

  // Design review surface. Public so it can be opened without an account.
  { path: '/styleguide', element: <StyleguidePage /> },

  // Everything else lives inside the authenticated app shell.
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppShell />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <TodayPage /> },
      { path: 'leads', element: <LeadsPage /> },
      { path: 'contacts', element: <ContactsPage /> },
      { path: 'organisations', element: <OrganisationsPage /> },
      { path: 'finance', element: <FinancePage /> },
      { path: 'finance/new/:type', element: <DocumentEditor /> },
      { path: 'finance/:id', element: <DocumentEditor /> },
      { path: 'expenses', element: <ExpensesPage /> },
      { path: 'recruitment', element: <RecruitmentPage /> },
      { path: 'recruitment/new', element: <VacancyEditorPage /> },
      { path: 'recruitment/:vacancyId', element: <VacancyPipelinePage /> },
      { path: 'recruitment/:vacancyId/edit', element: <VacancyEditorPage /> },
      { path: 'recruitment/:vacancyId/applications/:applicationId', element: <ApplicationReviewPage /> },
      { path: 'talent', element: <TalentPoolPage /> },
      { path: 'tasks', element: <TasksPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'projects', element: <ProjectsPage /> },
      { path: 'academy', element: <AcademyPage /> },
      ...placeholders.map((p) => ({
        path: p.path,
        element: <PlaceholderPage phase={p.phase} title={p.title} />,
      })),
      {
        path: '*',
        element: <PlaceholderPage phase="a future phase" title="Not found" />,
      },
    ],
  },
]);
