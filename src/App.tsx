import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { isActivated, isAdmin, needsProfile, useAuth } from '@/auth/AuthContext';
import { Layout } from '@/components/Layout';
import { Spinner } from '@/components/ui';
import { AuthPage } from '@/pages/AuthPage';

// one chunk per screen: the login page loads only what it needs
const ChatPage = lazy(() => import('@/pages/ChatPage'));
const UsagePage = lazy(() => import('@/pages/UsagePage'));
const AdvisorPage = lazy(() => import('@/pages/AdvisorPage'));
const AccountPage = lazy(() => import('@/pages/AccountPage'));
const PendingPage = lazy(() => import('@/pages/PendingPage'));
const CompleteProfilePage = lazy(() => import('@/pages/CompleteProfilePage'));
const AdminOverviewPage = lazy(() => import('@/pages/admin/AdminOverviewPage'));
const AdminUsersPage = lazy(() => import('@/pages/admin/AdminUsersPage'));
const AdminGuardrailsPage = lazy(() => import('@/pages/admin/AdminGuardrailsPage'));
const AdminQualityPage = lazy(() => import('@/pages/admin/AdminQualityPage'));
const AdminSettingsPage = lazy(() => import('@/pages/admin/AdminSettingsPage'));
const AdminExperimentsPage = lazy(() => import('@/pages/admin/AdminExperimentsPage'));
const AdminRunsPage = lazy(() => import('@/pages/admin/AdminRunsPage'));
const AdminDataPage = lazy(() => import('@/pages/admin/AdminDataPage'));

export function App() {
  const { state } = useAuth();
  if (state.status === 'loading') return <div className="min-h-dvh"><Spinner /></div>;

  if (state.status === 'anonymous') {
    return (
      <Routes>
        <Route path="/login" element={<AuthPage key="login" mode="login" />} />
        <Route path="/register" element={<AuthPage key="register" mode="register" />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const me = state.me;
  const active = isActivated(me);
  const page = (el: ReactNode) => <Suspense fallback={<Spinner />}>{el}</Suspense>;
  if (needsProfile(me)) return page(<CompleteProfilePage />);   // older accounts: "who are you?" once, then the app
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={page(active ? <ChatPage /> : <PendingPage />)} />
        <Route path="c/:conversationId" element={active ? page(<ChatPage />) : <Navigate to="/" replace />} />
        <Route path="usage" element={active ? page(<UsagePage />) : <Navigate to="/" replace />} />
        <Route path="advisor" element={active ? page(<AdvisorPage />) : <Navigate to="/" replace />} />
        <Route path="account" element={page(<AccountPage />)} />
        {isAdmin(me) && <Route path="admin" element={page(<AdminOverviewPage />)} />}
        {isAdmin(me) && <Route path="admin/users" element={page(<AdminUsersPage />)} />}
        {isAdmin(me) && <Route path="admin/guardrails" element={page(<AdminGuardrailsPage />)} />}
        {isAdmin(me) && <Route path="admin/quality" element={page(<AdminQualityPage />)} />}
        {isAdmin(me) && <Route path="admin/settings" element={page(<AdminSettingsPage />)} />}
        {isAdmin(me) && <Route path="admin/experiments" element={page(<AdminExperimentsPage />)} />}
        {isAdmin(me) && <Route path="admin/runs" element={page(<AdminRunsPage />)} />}
        {isAdmin(me) && <Route path="admin/data" element={page(<AdminDataPage />)} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
