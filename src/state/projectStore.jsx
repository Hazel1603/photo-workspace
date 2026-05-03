import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createMissingPreviewUrl, createThumbnailForFile } from '../services/imageImport.js';
import {
  chooseProjectDirectory,
  deleteImageThumbnails,
  getReadableFileFromDirectory,
  getReadableFileFromHandle,
  loadImageThumbnail,
  loadWorkspaceState,
  saveImageThumbnail,
  saveWorkspaceState,
} from '../services/projectPersistence.js';

const ProjectContext = createContext(null);
const MIN_WORKSPACE_WIDTH = 900;
const MIN_WORKSPACE_HEIGHT = 640;
const WORKSPACE_CHROME_HEIGHT = 88;
const WORKSPACE_PADDING = 320;
const WORKSPACE_EXPANSION_STEP = 600;
const ASPECT_RATIO_TOLERANCE = 0.05;

function createId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function getInitialWorkspaceSize() {
  if (typeof window === 'undefined') {
    return {
      width: MIN_WORKSPACE_WIDTH,
      height: MIN_WORKSPACE_HEIGHT,
    };
  }

  return {
    width: Math.max(MIN_WORKSPACE_WIDTH, window.innerWidth),
    height: Math.max(MIN_WORKSPACE_HEIGHT, window.innerHeight - WORKSPACE_CHROME_HEIGHT),
  };
}

function createProjectRecord(name) {
  const now = new Date().toISOString();
  const workspace = getInitialWorkspaceSize();

  return {
    id: createId('project'),
    name,
    createdAt: now,
    updatedAt: now,
    workspace,
    directoryHandle: null,
    directoryName: null,
    images: [],
  };
}

async function hydrateSavedProject(project, shouldRequestPermission = false) {
  const images = await Promise.all(
    (project.images ?? []).map(async (image) => {
      const thumbnail = await loadImageThumbnail(image.id);

      return {
        ...image,
        originalFile: null,
        previewUrl: thumbnail ? URL.createObjectURL(thumbnail) : createMissingPreviewUrl(image.originalName),
        previewFailed: image.previewFailed ?? !thumbnail,
      };
    }),
  );

  return {
    ...project,
    images,
  };
}

async function getProjectImageFile(project, image, shouldRequestPermission) {
  return (
    image.originalFile ??
    (await getReadableFileFromHandle(image.fileHandle, shouldRequestPermission)) ??
    (await getReadableFileFromDirectory(project.directoryHandle, image.fileName, shouldRequestPermission))
  );
}

function getRequiredWorkspaceSize(images) {
  return images.reduce(
    (size, image) => ({
      width: Math.max(size.width, image.x + image.width + WORKSPACE_PADDING),
      height: Math.max(size.height, image.y + image.height + WORKSPACE_PADDING),
    }),
    {
      width: MIN_WORKSPACE_WIDTH,
      height: MIN_WORKSPACE_HEIGHT,
    },
  );
}

function roundUpToStep(value) {
  return Math.ceil(value / WORKSPACE_EXPANSION_STEP) * WORKSPACE_EXPANSION_STEP;
}

function expandWorkspace(currentWorkspace, requiredSize) {
  return {
    width:
      requiredSize.width > currentWorkspace.width ? roundUpToStep(requiredSize.width) : currentWorkspace.width,
    height:
      requiredSize.height > currentWorkspace.height ? roundUpToStep(requiredSize.height) : currentWorkspace.height,
  };
}

function expandWorkspaceForImages(project, images) {
  const currentWorkspace = project.workspace ?? {
    width: MIN_WORKSPACE_WIDTH,
    height: MIN_WORKSPACE_HEIGHT,
  };
  const requiredSize = getRequiredWorkspaceSize(images);

  return {
    ...project,
    workspace: expandWorkspace(currentWorkspace, requiredSize),
  };
}

function getPreviewLayoutSize(image, previewSize) {
  const currentRatio = image.height ? image.width / image.height : 0;
  const previewRatio = previewSize.height ? previewSize.width / previewSize.height : 0;
  const hasDistortedLayout =
    currentRatio > 0 && previewRatio > 0 && Math.abs(currentRatio - previewRatio) / previewRatio > ASPECT_RATIO_TOLERANCE;

  if (image.previewFailed || !image.originalWidth || !image.originalHeight) {
    return {
      width: previewSize.width,
      height: previewSize.height,
    };
  }

  if (hasDistortedLayout) {
    const currentMaxSize = Math.max(image.width || 0, image.height || 0, previewSize.width, previewSize.height);
    const scale = Math.min(currentMaxSize / Math.max(previewSize.width, previewSize.height), 1);

    return {
      width: Math.max(48, Math.round(previewSize.width * scale)),
      height: Math.max(48, Math.round(previewSize.height * scale)),
    };
  }

  return {
    width: image.width || previewSize.width,
    height: image.height || previewSize.height,
  };
}

export function ProjectProvider({ children }) {
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const saveTimeoutRef = useRef(null);

  const activeProject = projects.find((project) => project.id === activeProjectId) ?? null;

  useEffect(() => {
    let isCancelled = false;

    async function loadProjects() {
      const savedState = await loadWorkspaceState();

      if (isCancelled || !savedState) {
        setIsLoaded(true);
        return;
      }

      const hydratedProjects = [];

      for (const project of savedState.projects ?? []) {
        hydratedProjects.push(await hydrateSavedProject(project, false));
      }

      if (!isCancelled) {
        setProjects(hydratedProjects);
        setIsLoaded(true);
      }
    }

    loadProjects().catch((error) => {
      console.warn('Unable to load saved projects.', error);

      if (!isCancelled) {
        setIsLoaded(true);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isLoaded) {
      return undefined;
    }

    window.clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = window.setTimeout(() => {
      saveWorkspaceState({
        projects,
      }).catch((error) => {
        console.warn('Unable to save projects.', error);
      });
    }, 250);

    return () => window.clearTimeout(saveTimeoutRef.current);
  }, [isLoaded, projects]);

  const createProject = () => {
    const nextProject = createProjectRecord(`Untitled project ${projects.length + 1}`);
    setProjects((currentProjects) => [nextProject, ...currentProjects]);
    setActiveProjectId(nextProject.id);
  };

  const openProject = async (projectId) => {
    const project = projects.find((item) => item.id === projectId);

    if (project) {
      const hydratedProject = await hydrateSavedProject(project, true);
      setProjects((currentProjects) =>
        currentProjects.map((item) => (item.id === projectId ? hydratedProject : item)),
      );
    }

    setActiveProjectId(projectId);
  };

  const closeProject = () => {
    setActiveProjectId(null);
  };

  const renameProject = (projectId, nextName) => {
    if (!nextName?.trim()) {
      return;
    }

    setProjects((currentProjects) =>
      currentProjects.map((item) =>
        item.id === projectId ? { ...item, name: nextName.trim(), updatedAt: new Date().toISOString() } : item,
      ),
    );
  };

  const deleteProject = (projectId) => {
    const project = projects.find((item) => item.id === projectId);

    if (project) {
      deleteImageThumbnails(project.images.map((image) => image.id)).catch((error) => {
        console.warn('Unable to delete project thumbnails.', error);
      });
    }

    setProjects((currentProjects) => currentProjects.filter((project) => project.id !== projectId));

    if (activeProjectId === projectId) {
      setActiveProjectId(null);
    }
  };

  const setProjectDirectory = async (projectId) => {
    const directory = await chooseProjectDirectory();

    if (!directory) {
      return;
    }

    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              directoryHandle: directory.handle,
              directoryName: directory.name,
              updatedAt: new Date().toISOString(),
            }
          : project,
      ),
    );
  };

  const resetProjectDirectory = (projectId) => {
    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              directoryHandle: null,
              directoryName: null,
              updatedAt: new Date().toISOString(),
            }
          : project,
      ),
    );
  };

  const addImagesToProject = (images) => {
    if (!activeProjectId || images.length === 0) {
      return;
    }

    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === activeProjectId
          ? expandWorkspaceForImages(
              {
                ...project,
                images: [...project.images, ...images],
                updatedAt: new Date().toISOString(),
              },
              [...project.images, ...images],
            )
          : project,
      ),
    );
  };

  const moveImage = (imageId, position) => {
    setProjects((currentProjects) =>
      currentProjects.map((project) => {
        if (project.id !== activeProjectId) {
          return project;
        }

        const images = project.images.map((image) => (image.id === imageId ? { ...image, ...position } : image));

        return expandWorkspaceForImages(
          {
            ...project,
            images,
            updatedAt: new Date().toISOString(),
          },
          images,
        );
      }),
    );
  };

  const moveImages = (imageLayouts) => {
    const layoutById = new Map(imageLayouts.map((layout) => [layout.id, layout]));

    if (!activeProjectId || layoutById.size === 0) {
      return;
    }

    setProjects((currentProjects) =>
      currentProjects.map((project) => {
        if (project.id !== activeProjectId) {
          return project;
        }

        const images = project.images.map((image) => {
          const layout = layoutById.get(image.id);

          return layout ? { ...image, x: layout.x, y: layout.y } : image;
        });

        return expandWorkspaceForImages(
          {
            ...project,
            images,
            updatedAt: new Date().toISOString(),
          },
          images,
        );
      }),
    );
  };

  const resizeImage = (imageId, layout) => {
    setProjects((currentProjects) =>
      currentProjects.map((project) => {
        if (project.id !== activeProjectId) {
          return project;
        }

        const images = project.images.map((image) => (image.id === imageId ? { ...image, ...layout } : image));

        return expandWorkspaceForImages(
          {
            ...project,
            images,
            updatedAt: new Date().toISOString(),
          },
          images,
        );
      }),
    );
  };

  const deleteImages = (imageIds) => {
    const idsToDelete = new Set(imageIds);

    if (!activeProjectId || idsToDelete.size === 0) {
      return;
    }

    deleteImageThumbnails([...idsToDelete]).catch((error) => {
      console.warn('Unable to delete image thumbnails.', error);
    });

    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === activeProjectId
          ? {
              ...project,
              images: project.images.filter((image) => !idsToDelete.has(image.id)),
              updatedAt: new Date().toISOString(),
            }
          : project,
      ),
    );
  };

  const repairImagePreview = async (imageId) => {
    const project = projects.find((item) => item.id === activeProjectId);
    const image = project?.images.find((item) => item.id === imageId);

    if (!project || !image || !image.previewFailed) {
      return;
    }

    const file = await getProjectImageFile(project, image, false);

    if (!file) {
      return;
    }

    const { previewUrl, previewBlob, previewSize, originalSize, previewFailed } = await createThumbnailForFile(file);

    if (previewBlob && !previewFailed) {
      await saveImageThumbnail(image.id, previewBlob);
    }

    setProjects((currentProjects) =>
      currentProjects.map((currentProject) =>
        currentProject.id === project.id
          ? {
              ...currentProject,
              images: currentProject.images.map((currentImage) =>
                currentImage.id === image.id
                  ? {
                      ...currentImage,
                      originalFile: file,
                      previewUrl,
                      ...getPreviewLayoutSize(currentImage, previewSize),
                      originalWidth: originalSize.width || currentImage.originalWidth,
                      originalHeight: originalSize.height || currentImage.originalHeight,
                      previewFailed,
                    }
                  : currentImage,
              ),
            }
          : currentProject,
      ),
    );
  };

  const refreshProjectThumbnails = async () => {
    const project = projects.find((item) => item.id === activeProjectId);

    if (!project || project.images.length === 0) {
      return {
        total: 0,
        refreshed: 0,
        unavailable: [],
        failed: [],
      };
    }

    const refreshedImages = [];
    const report = {
      total: project.images.length,
      refreshed: 0,
      unavailable: [],
      failed: [],
    };

    await deleteImageThumbnails(project.images.map((image) => image.id));

    for (const image of project.images) {
      const file = await getProjectImageFile(project, image, true);

      if (!file) {
        report.unavailable.push(image.originalName);
        refreshedImages.push({
          ...image,
          originalFile: null,
          previewUrl: createMissingPreviewUrl(image.originalName),
          previewFailed: true,
        });
        continue;
      }

      try {
        const { previewUrl, previewBlob, previewSize, originalSize, previewFailed } = await createThumbnailForFile(file);

        if (previewBlob && !previewFailed) {
          await saveImageThumbnail(image.id, previewBlob);
        }

        if (previewFailed) {
          report.failed.push(image.originalName);
        } else {
          report.refreshed += 1;
        }

        const layoutSize = getPreviewLayoutSize(image, previewSize);

        refreshedImages.push({
          ...image,
          originalFile: file,
          previewUrl,
          ...layoutSize,
          originalWidth: originalSize.width || image.originalWidth,
          originalHeight: originalSize.height || image.originalHeight,
          previewFailed,
        });
      } catch (error) {
        console.warn(`Unable to refresh thumbnail for ${image.originalName}.`, error);
        report.failed.push(image.originalName);
        refreshedImages.push({
          ...image,
          originalFile: file,
          previewFailed: true,
        });
      }
    }

    setProjects((currentProjects) =>
      currentProjects.map((currentProject) =>
        currentProject.id === project.id
          ? {
              ...currentProject,
              images: refreshedImages,
              updatedAt: new Date().toISOString(),
            }
          : currentProject,
      ),
    );

    return report;
  };

  const expandActiveWorkspace = (requiredSize) => {
    setProjects((currentProjects) =>
      currentProjects.map((project) => {
        if (project.id !== activeProjectId) {
          return project;
        }

        const currentWorkspace = project.workspace ?? {
          width: MIN_WORKSPACE_WIDTH,
          height: MIN_WORKSPACE_HEIGHT,
        };
        const workspace = expandWorkspace(currentWorkspace, requiredSize);

        if (workspace.width === currentWorkspace.width && workspace.height === currentWorkspace.height) {
          return project;
        }

        return {
          ...project,
          workspace,
          updatedAt: new Date().toISOString(),
        };
      }),
    );
  };

  const value = useMemo(
    () => ({
      projects,
      activeProject,
      activeProjectId,
      isLoaded,
      createProject,
      openProject,
      closeProject,
      setProjectDirectory,
      resetProjectDirectory,
      renameProject,
      deleteProject,
      addImagesToProject,
      moveImage,
      moveImages,
      resizeImage,
      deleteImages,
      repairImagePreview,
      refreshProjectThumbnails,
      expandActiveWorkspace,
    }),
    [projects, activeProject, activeProjectId, isLoaded],
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProjects() {
  const context = useContext(ProjectContext);

  if (!context) {
    throw new Error('useProjects must be used within ProjectProvider');
  }

  return context;
}
