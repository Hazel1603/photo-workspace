import { ProjectProvider, useProjects } from './state/projectStore.jsx';
import LandingPage from './pages/LandingPage.jsx';
import WorkspacePage from './pages/WorkspacePage.jsx';

function AppContent() {
  const { activeProjectId } = useProjects();

  return activeProjectId ? <WorkspacePage /> : <LandingPage />;
}

export default function App() {
  return (
    <ProjectProvider>
      <AppContent />
    </ProjectProvider>
  );
}
