const DB_NAME = 'canvas-photo-workspace';
const DB_VERSION = 2;
const STORE_NAME = 'workspace';
const THUMBNAIL_STORE_NAME = 'thumbnails';
const STATE_KEY = 'state';
const SCHEMA_VERSION = 2;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }

      if (!request.result.objectStoreNames.contains(THUMBNAIL_STORE_NAME)) {
        request.result.createObjectStore(THUMBNAIL_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readState() {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(STATE_KEY);

    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => database.close();
  });
}

async function writeState(state) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const request = transaction.objectStore(STORE_NAME).put(state, STATE_KEY);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => database.close();
  });
}

function readThumbnail(imageId) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const transaction = database.transaction(THUMBNAIL_STORE_NAME, 'readonly');
        const request = transaction.objectStore(THUMBNAIL_STORE_NAME).get(imageId);

        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => database.close();
      }),
  );
}

function writeThumbnail(imageId, blob) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const transaction = database.transaction(THUMBNAIL_STORE_NAME, 'readwrite');
        const request = transaction.objectStore(THUMBNAIL_STORE_NAME).put(blob, imageId);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => database.close();
      }),
  );
}

function deleteThumbnail(imageId) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const transaction = database.transaction(THUMBNAIL_STORE_NAME, 'readwrite');
        const request = transaction.objectStore(THUMBNAIL_STORE_NAME).delete(imageId);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => database.close();
      }),
  );
}

async function cachePreviewUrl(image) {
  if (!image.previewUrl || image.previewFailed) {
    return;
  }

  try {
    const existingThumbnail = await readThumbnail(image.id);

    if (existingThumbnail) {
      return;
    }

    const response = await fetch(image.previewUrl);
    const blob = await response.blob();

    if (blob.size > 0) {
      await writeThumbnail(image.id, blob);
    }
  } catch (error) {
    console.warn(`Unable to cache preview for ${image.originalName}.`, error);
  }
}

function serializeImage(image) {
  return {
    id: image.id,
    originalName: image.originalName,
    fileName: image.fileName ?? image.originalName,
    fileSize: image.fileSize ?? image.originalFile?.size ?? null,
    fileLastModified: image.fileLastModified ?? image.originalFile?.lastModified ?? null,
    fileType: image.fileType ?? image.originalFile?.type ?? '',
    fileHandle: image.fileHandle ?? null,
    x: image.x,
    y: image.y,
    width: image.width,
    height: image.height,
    originalWidth: image.originalWidth,
    originalHeight: image.originalHeight,
    previewFailed: image.previewFailed ?? false,
  };
}

function serializeProject(project) {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    workspace: project.workspace,
    directoryHandle: project.directoryHandle ?? null,
    directoryName: project.directoryName ?? null,
    images: project.images.map(serializeImage),
  };
}

export async function loadWorkspaceState() {
  return readState();
}

export async function saveWorkspaceState({ projects }) {
  await writeState({
    schemaVersion: SCHEMA_VERSION,
    projects: projects.map(serializeProject),
    savedAt: new Date().toISOString(),
  });

  await Promise.all(projects.flatMap((project) => project.images.map(cachePreviewUrl)));
}

export async function saveImageThumbnail(imageId, blob) {
  await writeThumbnail(imageId, blob);
}

export async function loadImageThumbnail(imageId) {
  return readThumbnail(imageId);
}

export async function deleteImageThumbnails(imageIds) {
  await Promise.all(imageIds.map((imageId) => deleteThumbnail(imageId)));
}

export function canUseDirectoryPicker() {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function chooseProjectDirectory() {
  if (!canUseDirectoryPicker()) {
    window.alert('Your browser does not support choosing a persistent local directory.');
    return null;
  }

  const directoryHandle = await window.showDirectoryPicker({
    mode: 'read',
  });

  return {
    handle: directoryHandle,
    name: directoryHandle.name,
  };
}

export async function getReadableFileFromHandle(fileHandle, shouldRequestPermission = false) {
  if (!fileHandle) {
    return null;
  }

  if ('queryPermission' in fileHandle) {
    const currentPermission = await fileHandle.queryPermission({ mode: 'read' });

    if (currentPermission !== 'granted') {
      if (!shouldRequestPermission || !('requestPermission' in fileHandle)) {
        return null;
      }

      const nextPermission = await fileHandle.requestPermission({ mode: 'read' });

      if (nextPermission !== 'granted') {
        return null;
      }
    }
  }

  return fileHandle.getFile();
}

export async function getReadableFileFromDirectory(directoryHandle, fileName, shouldRequestPermission = false) {
  if (!directoryHandle || !fileName) {
    return null;
  }

  if ('queryPermission' in directoryHandle) {
    const currentPermission = await directoryHandle.queryPermission({ mode: 'read' });

    if (currentPermission !== 'granted') {
      if (!shouldRequestPermission || !('requestPermission' in directoryHandle)) {
        return null;
      }

      const nextPermission = await directoryHandle.requestPermission({ mode: 'read' });

      if (nextPermission !== 'granted') {
        return null;
      }
    }
  }

  try {
    const fileHandle = await directoryHandle.getFileHandle(fileName);
    return fileHandle.getFile();
  } catch (error) {
    console.warn(`Unable to find ${fileName} directly in the project directory. Scanning nested entries.`, error);
  }

  const targetName = fileName.toLowerCase();
  const pendingDirectories = [directoryHandle];

  while (pendingDirectories.length > 0) {
    const currentDirectory = pendingDirectories.shift();

    try {
      for await (const handle of currentDirectory.values()) {
        if (handle.kind === 'file' && handle.name.toLowerCase() === targetName) {
          return handle.getFile();
        }

        if (handle.kind === 'directory') {
          pendingDirectories.push(handle);
        }
      }
    } catch (error) {
      console.warn(`Unable to scan ${currentDirectory.name ?? 'directory'} while looking for ${fileName}.`, error);
    }
  }

  return null;
}
