import { getReadableFileFromDirectory, getReadableFileFromHandle } from './projectPersistence.js';

const ROW_TOLERANCE = 80;

function getImageCenter(image) {
  return {
    x: image.x + image.width / 2,
    y: image.y + image.height / 2,
  };
}

function getOrderedImages(images) {
  const sortedByVerticalPosition = [...images].sort((first, second) => {
    const firstCenter = getImageCenter(first);
    const secondCenter = getImageCenter(second);

    if (firstCenter.y !== secondCenter.y) {
      return firstCenter.y - secondCenter.y;
    }

    return firstCenter.x - secondCenter.x;
  });

  const rows = [];

  for (const image of sortedByVerticalPosition) {
    const center = getImageCenter(image);
    const row = rows.find((item) => Math.abs(item.centerY - center.y) <= ROW_TOLERANCE);

    if (row) {
      row.images.push(image);
      row.centerY =
        row.images.reduce((total, rowImage) => total + getImageCenter(rowImage).y, 0) / row.images.length;
    } else {
      rows.push({
        centerY: center.y,
        images: [image],
      });
    }
  }

  return rows.flatMap((row) =>
    row.images.sort((first, second) => {
      const firstCenter = getImageCenter(first);
      const secondCenter = getImageCenter(second);

      if (firstCenter.x !== secondCenter.x) {
        return firstCenter.x - secondCenter.x;
      }

      return firstCenter.y - secondCenter.y;
    }),
  );
}

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim() || 'image';
}

function sanitizeFolderName(name) {
  return sanitizeFilename(name).replace(/\.+$/g, '') || 'workspace-export';
}

function createCrc32Table() {
  return Array.from({ length: 256 }, (_, index) => {
    let value = index;

    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }

    return value >>> 0;
  });
}

const CRC32_TABLE = createCrc32Table();

function getCrc32(bytes) {
  let crc = 0xffffffff;

  for (const byte of bytes) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function writeString(view, offset, value) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function createZip(parts) {
  const encoder = new TextEncoder();
  const chunks = [];
  const centralDirectory = [];
  let offset = 0;

  for (const part of parts) {
    const nameBytes = encoder.encode(part.name);
    const data = new Uint8Array(part.buffer);
    const crc32 = getCrc32(data);

    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const localView = new DataView(localHeader);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0, true);
    localView.setUint32(14, crc32, true);
    localView.setUint32(18, data.byteLength, true);
    localView.setUint32(22, data.byteLength, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    new Uint8Array(localHeader, 30).set(nameBytes);

    chunks.push(localHeader, data);

    const centralHeader = new ArrayBuffer(46 + nameBytes.length);
    const centralView = new DataView(centralHeader);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0, true);
    centralView.setUint32(16, crc32, true);
    centralView.setUint32(20, data.byteLength, true);
    centralView.setUint32(24, data.byteLength, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    new Uint8Array(centralHeader, 46).set(nameBytes);
    centralDirectory.push(centralHeader);

    offset += localHeader.byteLength + data.byteLength;
  }

  const centralDirectoryOffset = offset;
  const centralDirectorySize = centralDirectory.reduce((size, chunk) => size + chunk.byteLength, 0);
  chunks.push(...centralDirectory);

  const endRecord = new ArrayBuffer(22);
  const endView = new DataView(endRecord);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, parts.length, true);
  endView.setUint16(10, parts.length, true);
  endView.setUint32(12, centralDirectorySize, true);
  endView.setUint32(16, centralDirectoryOffset, true);
  endView.setUint16(20, 0, true);
  chunks.push(endRecord);

  return new Blob(chunks, { type: 'application/zip' });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function getOriginalFile(project, image) {
  if (image.originalFile) {
    return image.originalFile;
  }

  return (
    (await getReadableFileFromHandle(image.fileHandle, true)) ??
    (await getReadableFileFromDirectory(project.directoryHandle, image.fileName, true))
  );
}

export async function exportProject(project) {
  const orderedImages = getOrderedImages(project.images);

  if (orderedImages.length === 0) {
    window.alert('Add at least one photo before exporting.');
    return;
  }

  const folderName = sanitizeFolderName(project.name);
  const files = [];
  const missingImages = [];

  for (const [index, image] of orderedImages.entries()) {
    const originalFile = await getOriginalFile(project, image);

    if (!originalFile) {
      missingImages.push(image.originalName);
      continue;
    }

    const exportName = `${String(index + 1).padStart(3, '0')}-${sanitizeFilename(image.originalName)}`;

    files.push({
      name: `${folderName}/${exportName}`,
      buffer: await originalFile.arrayBuffer(),
    });
  }

  if (files.length === 0) {
    window.alert('No original image files are available. Reopen the project and grant file permission.');
    return;
  }

  const zip = createZip(files);
  downloadBlob(zip, `${folderName}.zip`);

  if (missingImages.length > 0) {
    window.alert(`${missingImages.length} images were skipped because their original files are unavailable.`);
  }
}
