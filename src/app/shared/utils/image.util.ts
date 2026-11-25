export interface LoadedImage {
  image: HTMLImageElement;
  width: number;
  height: number;
  objectUrl: string;
}

export async function loadImageFromFile(file: File): Promise<LoadedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImageFromUrl(objectUrl);
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      objectUrl
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

export function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to load image. The file may be corrupted.'));
    image.src = url;
  });
}

export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return loadImageFromUrl(url).finally(() => {
    // Keep URL alive until image decode finishes; revoke shortly after.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Canvas export failed.'));
          return;
        }
        resolve(blob);
      },
      type,
      quality
    );
  });
}

export function getImageDataFromImage(image: CanvasImageSource, width: number, height: number): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas is not available in this browser.');
  }
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

export interface TileRect {
  row: number;
  column: number;
  tileId: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeTileRects(
  imageWidth: number,
  imageHeight: number,
  rows: number,
  columns: number
): TileRect[] {
  if (rows < 1 || columns < 1) {
    throw new Error('Rows and columns must be at least 1.');
  }
  const tiles: TileRect[] = [];
  for (let row = 0; row < rows; row++) {
    const y = Math.floor((row * imageHeight) / rows);
    const yNext = Math.floor(((row + 1) * imageHeight) / rows);
    for (let column = 0; column < columns; column++) {
      const x = Math.floor((column * imageWidth) / columns);
      const xNext = Math.floor(((column + 1) * imageWidth) / columns);
      tiles.push({
        row,
        column,
        tileId: row * columns + column,
        x,
        y,
        width: Math.max(1, xNext - x),
        height: Math.max(1, yNext - y)
      });
    }
  }
  return tiles;
}
