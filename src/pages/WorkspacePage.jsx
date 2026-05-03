import { useState } from 'react';
import WorkspaceCanvas from '../canvas/WorkspaceCanvas.jsx';
import { useProjects } from '../state/projectStore.jsx';
import { exportProject } from '../services/exportProject.js';

export default function WorkspacePage() {
  const {
    activeProject,
    closeProject,
    renameProject,
    setProjectDirectory,
    resetProjectDirectory,
    addImagesToProject,
    moveImage,
    moveImages,
    resizeImage,
    deleteImages,
    repairImagePreview,
    refreshProjectThumbnails,
    expandActiveWorkspace,
  } = useProjects();
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [isRefreshingThumbnails, setIsRefreshingThumbnails] = useState(false);
  const [selectedImageIds, setSelectedImageIds] = useState([]);

  if (!activeProject) {
    return null;
  }

  const startRename = () => {
    setDraftName(activeProject.name);
    setIsRenaming(true);
  };

  const cancelRename = () => {
    setIsRenaming(false);
    setDraftName('');
  };

  const saveRename = () => {
    renameProject(activeProject.id, draftName);
    cancelRename();
  };

  const handleExport = async () => {
    setIsExporting(true);

    try {
      await exportProject(activeProject);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteSelected = () => {
    deleteImages(selectedImageIds);
    setSelectedImageIds([]);
  };

  const handleRefreshThumbnails = async () => {
    setIsRefreshingThumbnails(true);

    try {
      const report = await refreshProjectThumbnails();

      if (!report || report.total === 0) {
        window.alert('No thumbnails to refresh.');
        return;
      }

      const details = [
        `Refreshed ${report.refreshed}/${report.total} thumbnails.`,
        report.unavailable.length > 0
          ? `Could not access ${report.unavailable.length}: ${report.unavailable.slice(0, 5).join(', ')}`
          : null,
        report.failed.length > 0
          ? `Preview failed for ${report.failed.length}: ${report.failed.slice(0, 5).join(', ')}`
          : null,
      ].filter(Boolean);

      window.alert(details.join('\n'));
    } finally {
      setIsRefreshingThumbnails(false);
    }
  };

  return (
    <main className="workspace-page">
      <header className="workspace-toolbar">
        <button className="icon-button" type="button" onClick={closeProject} aria-label="Back to projects">
          Back
        </button>
        <div className="workspace-title">
          {isRenaming ? (
            <form
              className="workspace-rename-form"
              onSubmit={(event) => {
                event.preventDefault();
                saveRename();
              }}
            >
              <input
                aria-label="Project name"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    cancelRename();
                  }
                }}
                autoFocus
              />
              <button type="submit">Save</button>
              <button type="button" onClick={cancelRename}>
                Cancel
              </button>
            </form>
          ) : (
            <button className="workspace-name-button" type="button" onClick={startRename}>
              <h1>{activeProject.name}</h1>
            </button>
          )}
          <p>{activeProject.images.length} photos arranged</p>
          <p className="workspace-directory">
            Directory: {activeProject.directoryName ? activeProject.directoryName : 'Not set'}
          </p>
        </div>
        <div className="workspace-actions">
          <button className="primary-button" type="button" onClick={handleExport} disabled={isExporting}>
            {isExporting ? 'Exporting...' : 'Export'}
          </button>
          <button className="secondary-button" type="button" onClick={() => setProjectDirectory(activeProject.id)}>
            Set dir
          </button>
          <button className="secondary-button" type="button" onClick={() => resetProjectDirectory(activeProject.id)}>
            Reset dir
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={handleRefreshThumbnails}
            disabled={isRefreshingThumbnails}
          >
            {isRefreshingThumbnails ? 'Refreshing...' : 'Refresh thumbs'}
          </button>
          <button
            className="danger-button"
            type="button"
            onClick={handleDeleteSelected}
            disabled={selectedImageIds.length === 0}
          >
            Delete {selectedImageIds.length > 0 ? selectedImageIds.length : ''}
          </button>
        </div>
      </header>

      <WorkspaceCanvas
        project={activeProject}
        selectedImageIds={selectedImageIds}
        onSelectionChange={setSelectedImageIds}
        onImagesDropped={addImagesToProject}
        onImageMove={moveImage}
        onImagesMove={moveImages}
        onImageResize={resizeImage}
        onImagesDelete={handleDeleteSelected}
        onImagePreviewRepair={repairImagePreview}
        onWorkspaceExpand={expandActiveWorkspace}
      />
    </main>
  );
}
