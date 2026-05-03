import { saveImageThumbnail } from './projectPersistence.js';

const MAX_BULK_DROP = 30;
const PREVIEW_PIXEL_MAX_SIZE = 512;
const DISPLAY_MAX_SIZE = 182;
const FALLBACK_PREVIEW_SIZE = 160;
const NATIVE_THUMBNAIL_ENDPOINT = 'http://127.0.0.1:4174/thumbnail';
const IMAGE_FILE_EXTENSION = /\.(avif|gif|heic|heif|jpe?g|png|svg|tiff?|webp)$/i;
const HEIC_FILE_EXTENSION = /\.(heic|heif)$/i;

function createId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new window.Image();

    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Unable to create preview blob'));
        }
      },
      type,
      quality,
    );
  });
}

function fitSize(width, height, maxSize) {
  const scale = Math.min(maxSize / width, maxSize / height, 1);

  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

function fitPreviewPixelSize(width, height) {
  return fitSize(width, height, PREVIEW_PIXEL_MAX_SIZE);
}

function fitDisplaySize(width, height) {
  return fitSize(width, height, DISPLAY_MAX_SIZE);
}

function isImageFile(file) {
  return file.type.startsWith('image/') || IMAGE_FILE_EXTENSION.test(file.name);
}

function isHeicFile(file) {
  return file.type === 'image/heic' || file.type === 'image/heif' || HEIC_FILE_EXTENSION.test(file.name);
}

function createMissingPreview(name) {
  const canvas = document.createElement('canvas');
  canvas.width = FALLBACK_PREVIEW_SIZE;
  canvas.height = FALLBACK_PREVIEW_SIZE;

  const context = canvas.getContext('2d');
  context.fillStyle = '#f8fafc';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#cbd5e1';
  context.setLineDash([8, 6]);
  context.lineWidth = 2;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  context.setLineDash([]);
  context.fillStyle = '#64748b';
  context.font = '600 14px system-ui, sans-serif';
  context.textAlign = 'center';
  context.fillText('Needs file', canvas.width / 2, canvas.height / 2 - 8);
  context.fillText('permission', canvas.width / 2, canvas.height / 2 + 12);
  context.font = '12px system-ui, sans-serif';
  context.fillText(name.slice(0, 18), canvas.width / 2, canvas.height - 24);

  return canvas.toDataURL('image/png');
}

export function createMissingPreviewUrl(name) {
  return createMissingPreview(name);
}

function createFallbackPreview(file) {
  const canvas = document.createElement('canvas');
  canvas.width = FALLBACK_PREVIEW_SIZE;
  canvas.height = FALLBACK_PREVIEW_SIZE;

  const context = canvas.getContext('2d');
  context.fillStyle = '#e2e8f0';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#94a3b8';
  context.lineWidth = 2;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  context.fillStyle = '#475569';
  context.font = '600 14px system-ui, sans-serif';
  context.textAlign = 'center';
  context.fillText('Preview', canvas.width / 2, canvas.height / 2 - 8);
  context.fillText('unavailable', canvas.width / 2, canvas.height / 2 + 12);
  context.font = '12px system-ui, sans-serif';
  context.fillText(file.name.slice(0, 18), canvas.width / 2, canvas.height - 24);

  return canvas.toDataURL('image/png');
}

async function createPreviewFromBitmap(file) {
  if (!('createImageBitmap' in window)) {
    throw new Error('createImageBitmap is not available');
  }

  const bitmap = await createImageBitmap(file);
  const originalSize = {
    width: bitmap.width,
    height: bitmap.height,
  };
  const previewPixelSize = fitPreviewPixelSize(originalSize.width, originalSize.height);
  const previewSize = fitDisplaySize(originalSize.width, originalSize.height);

  const canvas = document.createElement('canvas');
  canvas.width = previewPixelSize.width;
  canvas.height = previewPixelSize.height;

  const context = canvas.getContext('2d');
  context.drawImage(bitmap, 0, 0, previewPixelSize.width, previewPixelSize.height);
  bitmap.close();

  const previewBlob = await canvasToBlob(canvas, 'image/webp', 0.82);
  const previewUrl = URL.createObjectURL(previewBlob);

  return { previewUrl, previewBlob, previewSize, originalSize, previewFailed: false };
}

async function createPreviewFromNativeHeic(file) {
  const response = await fetch(NATIVE_THUMBNAIL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });

  if (!response.ok) {
    throw new Error(`Native HEIC thumbnail failed with status ${response.status}`);
  }

  const previewBlob = await response.blob();
  const previewUrl = URL.createObjectURL(previewBlob);

  try {
    const image = await loadImage(previewUrl);
    const originalWidth = Number(response.headers.get('X-Original-Width'));
    const originalHeight = Number(response.headers.get('X-Original-Height'));
    const originalSize = {
      width: Number.isFinite(originalWidth) && originalWidth > 0 ? originalWidth : image.naturalWidth,
      height: Number.isFinite(originalHeight) && originalHeight > 0 ? originalHeight : image.naturalHeight,
    };

    return {
      previewUrl,
      previewBlob,
      previewSize: fitDisplaySize(originalSize.width, originalSize.height),
      originalSize,
      previewFailed: false,
    };
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    throw error;
  }
}

async function convertHeicBlob(file, toType) {
  const heic2any = await import('heic2any');
  const convertHeic = heic2any.default ?? heic2any;
  const converted = await convertHeic({
    blob: file,
    toType,
    quality: 0.82,
  });

  return Array.isArray(converted) ? converted[0] : converted;
}

async function createPreviewFromHeic(file) {
  let convertedBlob;

  try {
    convertedBlob = await convertHeicBlob(file, 'image/jpeg');
  } catch (jpegError) {
    console.warn(`Unable to convert ${file.name} to JPEG. Trying PNG.`, jpegError);
    convertedBlob = await convertHeicBlob(file, 'image/png');
  }

  const convertedUrl = URL.createObjectURL(convertedBlob);

  try {
    const image = await loadImage(convertedUrl);
    const originalSize = {
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
    const previewPixelSize = fitPreviewPixelSize(originalSize.width, originalSize.height);
    const previewSize = fitDisplaySize(originalSize.width, originalSize.height);

    const canvas = document.createElement('canvas');
    canvas.width = previewPixelSize.width;
    canvas.height = previewPixelSize.height;
    canvas.getContext('2d').drawImage(image, 0, 0, previewPixelSize.width, previewPixelSize.height);

    const previewBlob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    const previewUrl = URL.createObjectURL(previewBlob);

    return { previewUrl, previewBlob, previewSize, originalSize, previewFailed: false };
  } finally {
    URL.revokeObjectURL(convertedUrl);
  }
}

async function createPreview(file) {
  if (isHeicFile(file)) {
    try {
      return await createPreviewFromNativeHeic(file);
    } catch (nativeError) {
      console.warn(`Native HEIC preview failed for ${file.name}. Trying browser decoder.`, nativeError);
    }

    try {
      return await createPreviewFromHeic(file);
    } catch (heicError) {
      console.warn(`HEIC preview failed for ${file.name}. Trying browser decode fallback.`, heicError);
    }
  }

  try {
    return await createPreviewFromBitmap(file);
  } catch (bitmapError) {
    console.warn(`Bitmap preview failed for ${file.name}. Trying HTML image preview.`, bitmapError);
  }

  const fallbackObjectUrl = URL.createObjectURL(file);

  try {
    const image = await loadImage(fallbackObjectUrl);
    const originalSize = {
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
    const previewPixelSize = fitPreviewPixelSize(originalSize.width, originalSize.height);
    const previewSize = fitDisplaySize(originalSize.width, originalSize.height);

    const canvas = document.createElement('canvas');
    canvas.width = previewPixelSize.width;
    canvas.height = previewPixelSize.height;

    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, previewPixelSize.width, previewPixelSize.height);

    const previewBlob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    const previewUrl = URL.createObjectURL(previewBlob);

    if (previewUrl !== fallbackObjectUrl) {
      URL.revokeObjectURL(fallbackObjectUrl);
    }

    return { previewUrl, previewBlob, previewSize, originalSize, previewFailed: false };
  } catch (error) {
    console.warn(`Unable to create preview for ${file.name}. Keeping original for export.`, error);
    URL.revokeObjectURL(fallbackObjectUrl);

    const previewUrl = createFallbackPreview(file);
    const previewBlob = await fetch(previewUrl).then((response) => response.blob());

    return {
      previewUrl,
      previewBlob,
      previewSize: {
        width: FALLBACK_PREVIEW_SIZE,
        height: FALLBACK_PREVIEW_SIZE,
      },
      originalSize: {
        width: 0,
        height: 0,
      },
      previewFailed: true,
    };
  }
}

export async function createThumbnailForFile(file) {
  return createPreview(file);
}

async function createImageRecord({ file, fileHandle }, dropPoint, index, existingLayout = {}) {
  const { previewUrl, previewBlob, previewSize, originalSize, previewFailed } = await createPreview(file);
  const id = existingLayout.id ?? createId('image');

  if (previewBlob && !previewFailed) {
    saveImageThumbnail(id, previewBlob).catch((error) => {
      console.warn(`Unable to save thumbnail for ${file.name}.`, error);
    });
  }

  return {
    id,
    originalName: existingLayout.originalName ?? file.name,
    fileName: file.name,
    fileSize: file.size,
    fileLastModified: file.lastModified,
    fileType: file.type,
    fileHandle: fileHandle ?? existingLayout.fileHandle ?? null,
    originalFile: file,
    previewUrl,
    x: Math.round(existingLayout.x ?? dropPoint.x + index * 18),
    y: Math.round(existingLayout.y ?? dropPoint.y + index * 18),
    width: existingLayout.width ?? previewSize.width,
    height: existingLayout.height ?? previewSize.height,
    originalWidth: originalSize.width || existingLayout.originalWidth || 0,
    originalHeight: originalSize.height || existingLayout.originalHeight || 0,
    previewFailed,
  };
}

export async function importImageEntries(entries, dropPoint) {
  const imageEntries = entries
    .filter((entry) => entry.file && isImageFile(entry.file))
    .slice(0, MAX_BULK_DROP);

  const importedImages = [];

  for (const [index, entry] of imageEntries.entries()) {
    importedImages.push(await createImageRecord(entry, dropPoint, index));
  }

  return importedImages;
}

export async function importImages(fileList, dropPoint) {
  return importImageEntries(
    Array.from(fileList).map((file) => ({
      file,
      fileHandle: null,
    })),
    dropPoint,
  );
}

export async function hydrateStoredImage(storedImage, file) {
  if (!file) {
    return {
      ...storedImage,
      originalFile: null,
      previewUrl: createMissingPreview(storedImage.originalName),
      previewFailed: true,
    };
  }

  return createImageRecord(
    {
      file,
      fileHandle: storedImage.fileHandle,
    },
    {
      x: storedImage.x,
      y: storedImage.y,
    },
    0,
    storedImage,
  );
}
