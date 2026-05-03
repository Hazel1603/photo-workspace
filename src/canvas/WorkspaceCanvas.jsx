import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Layer, Rect, Stage } from 'react-konva';
import PhotoNode from './PhotoNode.jsx';
import { importImageEntries } from '../services/imageImport.js';

const CANVAS_WIDTH = 900;
const CANVAS_HEIGHT = 640;
const WORKSPACE_PADDING = 320;
const VIEWPORT_RENDER_PADDING = 600;
const GRID_SIZE = 32;

function normalizeSelectionBox(startPoint, endPoint) {
  return {
    x: Math.min(startPoint.x, endPoint.x),
    y: Math.min(startPoint.y, endPoint.y),
    width: Math.abs(endPoint.x - startPoint.x),
    height: Math.abs(endPoint.y - startPoint.y),
  };
}

function intersects(first, second) {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  );
}

async function getDroppedImageEntries(dataTransfer) {
  const itemEntries = await Promise.all(
    Array.from(dataTransfer.items ?? []).map(async (item) => {
      if (item.kind !== 'file') {
        return null;
      }

      const file = item.getAsFile();

      if (!file) {
        return null;
      }

      if ('getAsFileSystemHandle' in item) {
        try {
          const fileHandle = await item.getAsFileSystemHandle();

          if (fileHandle?.kind === 'file') {
            return { file, fileHandle };
          }
        } catch (error) {
          console.warn(`Unable to capture file handle for ${file.name}.`, error);
        }
      }

      return { file, fileHandle: null };
    }),
  );
  const entries = itemEntries.filter(Boolean);

  if (entries.length > 0) {
    return entries;
  }

  return Array.from(dataTransfer.files).map((file) => ({
    file,
    fileHandle: null,
  }));
}

export default function WorkspaceCanvas({
  project,
  selectedImageIds,
  onSelectionChange,
  onImagesDropped,
  onImageMove,
  onImagesMove,
  onImageResize,
  onImagesDelete,
  onImagePreviewRepair,
  onWorkspaceExpand,
}) {
  const shellRef = useRef(null);
  const stageRef = useRef(null);
  const selectionStartRef = useRef(null);
  const selectionBoxRef = useRef(null);
  const groupDragRef = useRef(null);
  const previewRepairAttemptsRef = useRef(new Set());
  const [selectionBox, setSelectionBox] = useState(null);
  const [viewport, setViewport] = useState({
    x: 0,
    y: 0,
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
  });
  const workspaceWidth = project.workspace?.width ?? CANVAS_WIDTH;
  const workspaceHeight = project.workspace?.height ?? CANVAS_HEIGHT;
  const selectedImageIdSet = useMemo(() => new Set(selectedImageIds), [selectedImageIds]);
  const canTransformSelectedImage = selectedImageIds.length === 1;

  const getClientDropPoint = useCallback((clientX, clientY) => {
    const stage = stageRef.current;
    const stageRect = stage?.container().getBoundingClientRect();

    if (!stageRect) {
      return null;
    }

    return {
      x: Math.max(0, Math.min(workspaceWidth, clientX - stageRect.left)),
      y: Math.max(0, Math.min(workspaceHeight, clientY - stageRect.top)),
    };
  }, [workspaceHeight, workspaceWidth]);

  const getViewportCenterDropPoint = useCallback(() => {
    const shell = shellRef.current;
    const stage = stageRef.current;
    const shellRect = shell?.getBoundingClientRect();
    const stageRect = stage?.container().getBoundingClientRect();

    if (!shellRect || !stageRect) {
      return { x: 48, y: 48 };
    }

    return {
      x: Math.max(0, Math.min(workspaceWidth, shellRect.left + shellRect.width / 2 - stageRect.left)),
      y: Math.max(0, Math.min(workspaceHeight, shellRect.top + shellRect.height / 2 - stageRect.top)),
    };
  }, [workspaceHeight, workspaceWidth]);

  const addImageEntriesAtPoint = useCallback(
    async (entries, dropPoint) => {
      const importedImages = await importImageEntries(entries, dropPoint);

      if (importedImages.length === 0) {
        window.alert('No supported image files were found. You can import up to 30 images at once.');
        return;
      }

      onImagesDropped(importedImages);
      onSelectionChange(importedImages.map((image) => image.id));
    },
    [onImagesDropped, onSelectionChange],
  );

  useEffect(() => {
    const shell = shellRef.current;

    if (!shell) {
      return undefined;
    }

    const handleDragOver = (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    };

    const handleDrop = (event) => {
      event.preventDefault();
      shell.focus();

      const dropPoint = getClientDropPoint(event.clientX, event.clientY);

      if (!dropPoint) {
        return;
      }

      getDroppedImageEntries(event.dataTransfer)
        .then((entries) => addImageEntriesAtPoint(entries, dropPoint))
        .catch(() => {
        window.alert('Unable to import images from this drop.');
        });
    };

    const handlePaste = (event) => {
      const files = Array.from(event.clipboardData?.items ?? [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter(Boolean);

      if (files.length === 0) {
        return;
      }

      event.preventDefault();
      addImageEntriesAtPoint(
        files.map((file) => ({ file, fileHandle: null })),
        getViewportCenterDropPoint(),
      ).catch(() => {
        window.alert('Unable to paste images from the clipboard.');
      });
    };

    shell.addEventListener('dragover', handleDragOver);
    shell.addEventListener('drop', handleDrop);
    shell.addEventListener('paste', handlePaste);

    return () => {
      shell.removeEventListener('dragover', handleDragOver);
      shell.removeEventListener('drop', handleDrop);
      shell.removeEventListener('paste', handlePaste);
    };
  }, [addImageEntriesAtPoint, getClientDropPoint, getViewportCenterDropPoint]);

  useEffect(() => {
    const shell = shellRef.current;

    if (!shell) {
      return undefined;
    }

    const updateViewport = () => {
      setViewport({
        x: Math.max(0, shell.scrollLeft - VIEWPORT_RENDER_PADDING),
        y: Math.max(0, shell.scrollTop - VIEWPORT_RENDER_PADDING),
        width: shell.clientWidth + VIEWPORT_RENDER_PADDING * 2,
        height: shell.clientHeight + VIEWPORT_RENDER_PADDING * 2,
      });
    };

    updateViewport();
    shell.addEventListener('scroll', updateViewport, { passive: true });
    window.addEventListener('resize', updateViewport);

    return () => {
      shell.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [workspaceHeight, workspaceWidth]);

  const getStagePoint = () => {
    const stage = stageRef.current;
    const point = stage?.getPointerPosition();

    if (!point) {
      return null;
    }

    return {
      x: Math.max(0, Math.min(workspaceWidth, point.x)),
      y: Math.max(0, Math.min(workspaceHeight, point.y)),
    };
  };

  const handleSelectionStart = (event) => {
    if (event.target.name() !== 'workspace-background') {
      return;
    }

    const point = getStagePoint();

    if (!point) {
      return;
    }

    selectionStartRef.current = point;
    selectionBoxRef.current = { x: point.x, y: point.y, width: 0, height: 0 };
    setSelectionBox(selectionBoxRef.current);
  };

  const handleSelectionMove = () => {
    if (!selectionStartRef.current) {
      return;
    }

    const point = getStagePoint();

    if (!point) {
      return;
    }

    selectionBoxRef.current = normalizeSelectionBox(selectionStartRef.current, point);
    setSelectionBox(selectionBoxRef.current);
  };

  const handleSelectionEnd = () => {
    if (!selectionStartRef.current || !selectionBoxRef.current) {
      selectionStartRef.current = null;
      return;
    }

    if (selectionBoxRef.current.width < 4 && selectionBoxRef.current.height < 4) {
      onSelectionChange([]);
    } else {
      const selectedIds = project.images
        .filter((image) =>
          intersects(selectionBoxRef.current, {
            x: image.x,
            y: image.y,
            width: image.width,
            height: image.height,
          }),
        )
        .map((image) => image.id);

      onSelectionChange(selectedIds);
    }

    selectionStartRef.current = null;
    selectionBoxRef.current = null;
    setSelectionBox(null);
  };

  const handleKeyDown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      onSelectionChange(project.images.map((image) => image.id));
      return;
    }

    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedImageIds.length > 0) {
      event.preventDefault();
      onImagesDelete();
    }
  };

  const requestExpansion = useCallback(
    (image, position, size = image) => {
      onWorkspaceExpand({
        width: position.x + size.width + WORKSPACE_PADDING,
        height: position.y + size.height + WORKSPACE_PADDING,
      });
    },
    [onWorkspaceExpand],
  );

  const handleImageMove = useCallback(
    (imageId, position) => {
      const image = project.images.find((item) => item.id === imageId);

      if (image) {
        requestExpansion(image, position);
      }

      onImageMove(imageId, position);
    },
    [onImageMove, project.images, requestExpansion],
  );

  const handleImageDragStart = useCallback(
    (imageId, position) => {
      if (!selectedImageIdSet.has(imageId) || selectedImageIds.length <= 1) {
        groupDragRef.current = null;
        return;
      }

      groupDragRef.current = {
        imageId,
        startPosition: position,
        images: project.images
          .filter((image) => selectedImageIdSet.has(image.id))
          .map((image) => ({
            id: image.id,
            x: image.x,
            y: image.y,
            width: image.width,
            height: image.height,
          })),
      };
    },
    [project.images, selectedImageIdSet, selectedImageIds.length],
  );

  const handleImageDragMove = useCallback(
    (imageId, position) => {
      const groupDrag = groupDragRef.current;

      if (!groupDrag || groupDrag.imageId !== imageId) {
        return;
      }

      const deltaX = position.x - groupDrag.startPosition.x;
      const deltaY = position.y - groupDrag.startPosition.y;
      const layouts = groupDrag.images.map((image) => ({
        id: image.id,
        x: Math.max(0, Math.round(image.x + deltaX)),
        y: Math.max(0, Math.round(image.y + deltaY)),
      }));

      const requiredSize = groupDrag.images.reduce(
        (size, image) => ({
          width: Math.max(size.width, Math.max(0, image.x + deltaX) + image.width + WORKSPACE_PADDING),
          height: Math.max(size.height, Math.max(0, image.y + deltaY) + image.height + WORKSPACE_PADDING),
        }),
        { width: 0, height: 0 },
      );

      onWorkspaceExpand(requiredSize);
      onImagesMove(layouts);
    },
    [onImagesMove, onWorkspaceExpand],
  );

  const handleImageDragEnd = useCallback(
    (imageId, position) => {
      const groupDrag = groupDragRef.current;

      if (groupDrag?.imageId === imageId) {
        handleImageDragMove(imageId, position);
        groupDragRef.current = null;
        return;
      }

      handleImageMove(imageId, position);
    },
    [handleImageDragMove, handleImageMove],
  );

  const handleImageResize = useCallback(
    (imageId, layout) => {
      requestExpansion(layout, layout, layout);
      onImageResize(imageId, layout);
    },
    [onImageResize, requestExpansion],
  );

  const visibleImages = useMemo(
    () =>
      project.images.filter((image) =>
        intersects(viewport, {
          x: image.x,
          y: image.y,
          width: image.width,
          height: image.height,
        }),
      ),
    [project.images, viewport],
  );

  useEffect(() => {
    const failedVisibleImages = visibleImages.filter((image) => image.previewFailed);

    if (failedVisibleImages.length === 0) {
      return;
    }

    for (const image of failedVisibleImages.slice(0, 8)) {
      if (previewRepairAttemptsRef.current.has(image.id)) {
        continue;
      }

      previewRepairAttemptsRef.current.add(image.id);
      onImagePreviewRepair(image.id).catch(() => {
        previewRepairAttemptsRef.current.delete(image.id);
      });
    }
  }, [onImagePreviewRepair, visibleImages]);

  const gridDots = useMemo(() => {
    const dots = [];

    for (let x = 0; x <= workspaceWidth; x += GRID_SIZE) {
      for (let y = 0; y <= workspaceHeight; y += GRID_SIZE) {
        dots.push(`${x}:${y}`);
      }
    }

    return dots;
  }, [workspaceHeight, workspaceWidth]);

  const handleImageSelect = useCallback(
    (imageId, nativeEvent) => {
      const shouldToggle = nativeEvent?.shiftKey || nativeEvent?.metaKey || nativeEvent?.ctrlKey;

      if (shouldToggle) {
        onSelectionChange(
          selectedImageIdSet.has(imageId)
            ? selectedImageIds.filter((selectedId) => selectedId !== imageId)
            : [...selectedImageIds, imageId],
        );
        return;
      }

      if (selectedImageIdSet.has(imageId)) {
        return;
      }

      onSelectionChange([imageId]);
    },
    [onSelectionChange, selectedImageIdSet, selectedImageIds],
  );

  return (
    <section
      ref={shellRef}
      className="canvas-shell"
      tabIndex={0}
      onMouseDown={(event) => event.currentTarget.focus()}
      onKeyDown={handleKeyDown}
    >
      <Stage
        ref={stageRef}
        width={workspaceWidth}
        height={workspaceHeight}
        className="workspace-stage"
        onMouseDown={handleSelectionStart}
        onMouseMove={handleSelectionMove}
        onMouseUp={handleSelectionEnd}
        onTouchStart={handleSelectionStart}
        onTouchMove={handleSelectionMove}
        onTouchEnd={handleSelectionEnd}
      >
        <Layer listening={false}>
          <Rect name="workspace-background" width={workspaceWidth} height={workspaceHeight} fill="#ffffff" />
          {gridDots.map((dot) => {
            const [x, y] = dot.split(':').map(Number);

            return <Circle key={dot} x={x} y={y} radius={1.2} fill="#e5e7eb" />;
          })}
        </Layer>
        <Layer>
          <Rect
            name="workspace-background"
            width={workspaceWidth}
            height={workspaceHeight}
            fill="rgba(0, 0, 0, 0)"
          />
          {visibleImages.map((image) => (
            <PhotoNode
              key={image.id}
              image={image}
              isSelected={selectedImageIdSet.has(image.id)}
              showTransformer={canTransformSelectedImage && selectedImageIdSet.has(image.id)}
              onSelect={handleImageSelect}
              onDragStart={handleImageDragStart}
              onDragMove={handleImageDragMove}
              onMove={handleImageDragEnd}
              onResize={handleImageResize}
            />
          ))}
        </Layer>
        <Layer listening={false}>
          {selectionBox ? (
            <Rect
              x={selectionBox.x}
              y={selectionBox.y}
              width={selectionBox.width}
              height={selectionBox.height}
              fill="rgba(31, 122, 140, 0.12)"
              stroke="#1f7a8c"
              strokeWidth={1}
              dash={[6, 4]}
            />
          ) : null}
        </Layer>
      </Stage>
    </section>
  );
}
