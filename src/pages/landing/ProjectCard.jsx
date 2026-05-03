import { useMemo, useState } from 'react';

const PREVIEW_WIDTH = 280;
const PREVIEW_HEIGHT = 150;

function getPreviewItems(project) {
  const workspaceWidth = project.workspace?.width || PREVIEW_WIDTH;
  const workspaceHeight = project.workspace?.height || PREVIEW_HEIGHT;
  const scale = Math.min(PREVIEW_WIDTH / workspaceWidth, PREVIEW_HEIGHT / workspaceHeight);
  const offsetX = (PREVIEW_WIDTH - workspaceWidth * scale) / 2;
  const offsetY = (PREVIEW_HEIGHT - workspaceHeight * scale) / 2;

  return project.images.slice(0, 18).map((image) => ({
    id: image.id,
    previewUrl: image.previewUrl,
    left: offsetX + image.x * scale,
    top: offsetY + image.y * scale,
    width: Math.max(10, image.width * scale),
    height: Math.max(10, image.height * scale),
  }));
}

export default function ProjectCard({
  project,
  isRenaming,
  draftName,
  onDraftNameChange,
  onOpen,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onDelete,
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const previewItems = useMemo(() => getPreviewItems(project), [project]);

  if (isRenaming) {
    return (
      <article className="project-card">
        <form
          className="project-rename-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSaveRename(project.id);
          }}
        >
          <label htmlFor={`project-name-${project.id}`}>Project name</label>
          <input
            id={`project-name-${project.id}`}
            value={draftName}
            onChange={(event) => onDraftNameChange(event.target.value)}
            autoFocus
          />
          <div className="project-actions">
            <button type="submit">Save</button>
            <button type="button" onClick={onCancelRename}>
              Cancel
            </button>
          </div>
        </form>
      </article>
    );
  }

  return (
    <article className="project-card">
      <button className="project-open" type="button" onClick={() => onOpen(project.id)}>
        <span className="project-preview" aria-hidden="true">
          {previewItems.length === 0 ? (
            <span className="project-preview-empty" />
          ) : (
            previewItems.map((item) =>
              item.previewUrl ? (
                <img
                  key={item.id}
                  className="project-preview-image"
                  src={item.previewUrl}
                  alt=""
                  style={{
                    left: item.left,
                    top: item.top,
                    width: item.width,
                    height: item.height,
                  }}
                />
              ) : (
                <span
                  key={item.id}
                  className="project-preview-block"
                  style={{
                    left: item.left,
                    top: item.top,
                    width: item.width,
                    height: item.height,
                  }}
                />
              ),
            )
          )}
        </span>
        <span className="project-card-meta">
          <span>{project.name}</span>
          <small>
            {project.images.length} photos
            {project.directoryName ? ` · ${project.directoryName}` : ''}
          </small>
        </span>
      </button>
      <div className="project-card-menu">
        <button
          className="project-menu-button"
          type="button"
          aria-label={`Project actions for ${project.name}`}
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen((current) => !current)}
        >
          <span aria-hidden="true">...</span>
        </button>
        {isMenuOpen ? (
          <div className="project-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                onStartRename(project);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                onDelete(project.id);
              }}
            >
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}
