import { memo, useEffect, useRef, useState } from 'react';
import { Group, Image as KonvaImage, Rect, Text, Transformer } from 'react-konva';

const loadedImageCache = new Map();
const imageLoadPromiseCache = new Map();
const repairedPreviewCache = new Map();

function getFileCacheKey(file) {
  if (!file) {
    return null;
  }

  return `${file.name}:${file.size}:${file.lastModified}`;
}

function loadImageElement(src) {
  const cachedImage = loadedImageCache.get(src);

  if (cachedImage) {
    return Promise.resolve(cachedImage);
  }

  const cachedPromise = imageLoadPromiseCache.get(src);

  if (cachedPromise) {
    return cachedPromise;
  }

  const loadPromise = new Promise((resolve, reject) => {
    const image = new window.Image();

    image.onload = () => {
      loadedImageCache.set(src, image);
      imageLoadPromiseCache.delete(src);
      resolve(image);
    };
    image.onerror = (error) => {
      imageLoadPromiseCache.delete(src);
      reject(error);
    };
    image.src = src;
  });

  imageLoadPromiseCache.set(src, loadPromise);

  return loadPromise;
}

async function createRepairedPreview(file) {
  if (!file || !('createImageBitmap' in window)) {
    return null;
  }

  const cacheKey = getFileCacheKey(file);
  const cachedPreview = repairedPreviewCache.get(cacheKey);

  if (cachedPreview) {
    return cachedPreview;
  }

  const bitmap = await createImageBitmap(file);
  const maxSize = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(182 / maxSize, 1);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const repairedPreview = canvas.toDataURL('image/png');
  repairedPreviewCache.set(cacheKey, repairedPreview);

  return repairedPreview;
}

function useHtmlImage(imageItem) {
  const [image, setImage] = useState(() => loadedImageCache.get(imageItem.previewUrl) ?? null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const src = imageItem.previewUrl;

    if (!src) {
      return undefined;
    }

    let isCancelled = false;
    setLoadFailed(false);

    const cachedImage = loadedImageCache.get(src);

    if (cachedImage) {
      setImage(cachedImage);
      return () => {
        isCancelled = true;
      };
    }

    loadImageElement(src)
      .then((loadedImage) => {
        if (!isCancelled) {
          setImage(loadedImage);
        }
      })
      .catch(async () => {
        if (isCancelled) {
          return;
        }

        try {
          const repairedPreview = await createRepairedPreview(imageItem.originalFile);

          if (!repairedPreview || isCancelled) {
            setLoadFailed(true);
            return;
          }

          const repairedImage = await loadImageElement(repairedPreview);

          if (!isCancelled) {
            setImage(repairedImage);
          }
        } catch (error) {
          console.warn(`Unable to repair preview for ${imageItem.originalName}.`, error);

          if (!isCancelled) {
            setLoadFailed(true);
          }
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [imageItem.originalFile, imageItem.originalName, imageItem.previewUrl]);

  return { htmlImage: image, loadFailed };
}

function PhotoNode({ image, isSelected, showTransformer, onSelect, onDragStart, onDragMove, onMove, onResize }) {
  const groupRef = useRef(null);
  const transformerRef = useRef(null);
  const { htmlImage, loadFailed } = useHtmlImage(image);

  useEffect(() => {
    if (!showTransformer || !transformerRef.current || !groupRef.current) {
      return;
    }

    transformerRef.current.nodes([groupRef.current]);
    transformerRef.current.getLayer().batchDraw();
  }, [showTransformer]);

  return (
    <>
      <Group
        ref={groupRef}
        x={image.x}
        y={image.y}
        draggable
        listening
        onMouseDown={(event) => {
          event.cancelBubble = true;
          onSelect(image.id, event.evt);
        }}
        onTap={(event) => {
          event.cancelBubble = true;
          onSelect(image.id, event.evt);
        }}
        dragBoundFunc={(position) => ({
          x: Math.max(0, position.x),
          y: Math.max(0, position.y),
        })}
        onDragStart={(event) => {
          onDragStart(image.id, {
            x: Math.round(event.target.x()),
            y: Math.round(event.target.y()),
          });
        }}
        onDragMove={(event) => {
          onDragMove(image.id, {
            x: Math.round(event.target.x()),
            y: Math.round(event.target.y()),
          });
        }}
        onDragEnd={(event) => {
          onMove(image.id, {
            x: Math.round(event.target.x()),
            y: Math.round(event.target.y()),
          });
        }}
        onTransformEnd={() => {
          const node = groupRef.current;
          const scale = Math.max(node.scaleX(), node.scaleY());
          const minScale = Math.max(48 / image.width, 48 / image.height);
          const nextScale = Math.max(scale, minScale);

          node.scaleX(1);
          node.scaleY(1);

          onResize(image.id, {
            x: Math.round(node.x()),
            y: Math.round(node.y()),
            width: Math.round(image.width * nextScale),
            height: Math.round(image.height * nextScale),
          });
        }}
      >
        <Rect
          x={-4}
          y={-4}
          width={image.width + 8}
          height={image.height + 8}
          fill="#ffffff"
          stroke={isSelected ? '#1f7a8c' : '#cbd5e1'}
          strokeWidth={isSelected ? 2 : 1}
          perfectDrawEnabled={false}
        />
        {htmlImage ? (
          <KonvaImage image={htmlImage} width={image.width} height={image.height} perfectDrawEnabled={false} />
        ) : (
          <>
            <Rect
              width={image.width}
              height={image.height}
              fill="#e2e8f0"
              stroke="#94a3b8"
              dash={[8, 6]}
              perfectDrawEnabled={false}
            />
            <Text
              text={loadFailed ? 'Preview failed' : 'Loading preview'}
              x={12}
              y={Math.max(12, image.height / 2 - 9)}
              width={Math.max(24, image.width - 24)}
              fill="#475569"
              fontSize={16}
              align="center"
              fontFamily="Inter, system-ui, sans-serif"
            />
          </>
        )}
      </Group>
      {showTransformer ? (
        <Transformer
          ref={transformerRef}
          rotateEnabled={false}
          keepRatio
          enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
          ignoreStroke
          anchorSize={10}
          anchorStroke="#1f7a8c"
          anchorFill="#ffffff"
          borderStroke="#1f7a8c"
          boundBoxFunc={(oldBox, newBox) => {
            if (newBox.width < 48 || newBox.height < 48) {
              return oldBox;
            }

            return newBox;
          }}
        />
      ) : null}
    </>
  );
}

export default memo(PhotoNode, (previous, next) => {
  return (
    previous.image.id === next.image.id &&
    previous.image.previewUrl === next.image.previewUrl &&
    previous.image.x === next.image.x &&
    previous.image.y === next.image.y &&
    previous.image.width === next.image.width &&
    previous.image.height === next.image.height &&
    previous.isSelected === next.isSelected &&
    previous.showTransformer === next.showTransformer &&
    previous.onSelect === next.onSelect &&
    previous.onDragStart === next.onDragStart &&
    previous.onDragMove === next.onDragMove &&
    previous.onMove === next.onMove &&
    previous.onResize === next.onResize
  );
});
