import { useState } from 'react';
import { useProjects } from '../state/projectStore.jsx';
import ProjectCard from './landing/ProjectCard.jsx';

export default function LandingPage() {
  const {
    projects,
    isLoaded,
    createProject,
    openProject,
    renameProject,
    deleteProject,
  } = useProjects();
  const [renamingProjectId, setRenamingProjectId] = useState(null);
  const [draftName, setDraftName] = useState('');

  const startRename = (project) => {
    setRenamingProjectId(project.id);
    setDraftName(project.name);
  };

  const cancelRename = () => {
    setRenamingProjectId(null);
    setDraftName('');
  };

  const saveRename = (projectId) => {
    renameProject(projectId, draftName);
    cancelRename();
  };

  return (
    <main className="page landing-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Canvas Photo Workspace</p>
          <h1>Projects</h1>
        </div>
        <button className="primary-button" type="button" onClick={createProject}>
          New project
        </button>
      </header>

      {!isLoaded ? (
        <section className="empty-state">
          <h2>Loading projects</h2>
        </section>
      ) : projects.length === 0 ? (
        <section className="empty-action">
          <button className="primary-button" type="button" onClick={createProject}>
            Create project
          </button>
        </section>
      ) : (
        <section className="project-grid" aria-label="Project list">
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              isRenaming={renamingProjectId === project.id}
              draftName={draftName}
              onDraftNameChange={setDraftName}
              onOpen={openProject}
              onStartRename={startRename}
              onSaveRename={saveRename}
              onCancelRename={cancelRename}
              onDelete={deleteProject}
            />
          ))}
        </section>
      )}
    </main>
  );
}
