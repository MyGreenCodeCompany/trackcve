/**
 * Déclaration des routes de l'application (React Router).
 * Chaque écran du cahier des besoins correspond à une page dans src/pages.
 * Les pages sont chargées à la demande (lazy) : le premier affichage est plus léger.
 */
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthGate } from './auth/AuthGate';
import { Layout } from './components/Layout';

/** Charge une page exportée sous le nom `name` depuis son module. */
const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((module) => ({ default: module[name] })));

const DashboardPage = page(() => import('./pages/DashboardPage'), 'DashboardPage');
const ConnectionsPage = page(() => import('./pages/ConnectionsPage'), 'ConnectionsPage');
const ProjectsPage = page(() => import('./pages/ProjectsPage'), 'ProjectsPage');
const ProjectDetailPage = page(() => import('./pages/ProjectDetailPage'), 'ProjectDetailPage');
const VulnerabilitiesPage = page(
  () => import('./pages/VulnerabilitiesPage'),
  'VulnerabilitiesPage',
);
const AlertSettingsPage = page(() => import('./pages/AlertSettingsPage'), 'AlertSettingsPage');
const MailSettingsPage = page(() => import('./pages/MailSettingsPage'), 'MailSettingsPage');
const UsersPage = page(() => import('./pages/UsersPage'), 'UsersPage');
const ServersPage = page(() => import('./pages/ServersPage'), 'ServersPage');
const AccountPage = page(() => import('./pages/AccountPage'), 'AccountPage');
const NotFoundPage = page(() => import('./pages/NotFoundPage'), 'NotFoundPage');

function Loading() {
  return (
    <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
      <CircularProgress />
    </Box>
  );
}

export function App() {
  return (
    <BrowserRouter>
      {/* AuthGate affiche l'écran de connexion (ou de création du compte) tant que l'utilisateur n'est pas connecté. */}
      <AuthGate>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="connexions" element={<ConnectionsPage />} />
              <Route path="projets" element={<ProjectsPage />} />
              <Route path="projets/:id" element={<ProjectDetailPage />} />
              <Route path="vulnerabilites" element={<VulnerabilitiesPage />} />
              <Route path="parametres/alertes" element={<AlertSettingsPage />} />
              <Route path="parametres/mail" element={<MailSettingsPage />} />
              <Route path="utilisateurs" element={<UsersPage />} />
              <Route path="serveurs" element={<ServersPage />} />
              <Route path="serveurs/:id" element={<ProjectDetailPage />} />
              <Route path="compte" element={<AccountPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthGate>
    </BrowserRouter>
  );
}
