/**
 * Pure image preprocessing for on-device Crop Scanner inference (MobileNetV2).
 *
 * Requirements:
 * 1. Center-crop to square.
 * 2. Resize to 224 × 224.
 * 3. Scale pixel values to [-1, 1] matching MobileNetV2's `preprocess_input`
 *    exactly: `(pixel / 127.5) - 1.0` (NOT standard / 255).
 *
 * Implemented with pure numeric operations so it can be verified in Vitest
 * without requiring DOM canvas or browser APIs.
 */

export const MODEL_INPUT_SIZE = 224;

export interface CropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

/**
 * Calculates the bounding box to center-crop an arbitrary aspect ratio to a 1:1 square.
 */
export function calculateCenterCrop(width: number, height: number): CropRect {
  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid dimensions: ${width}x${height}`);
  }
  const side = Math.min(width, height);
  const sx = Math.floor((width - side) / 2);
  const sy = Math.floor((height - side) / 2);
  return { sx, sy, sWidth: side, sHeight: side };
}

/**
 * Normalizes an integer pixel channel value (0..255) to the range [-1.0, 1.0].
 * Matches `tf.keras.applications.mobilenet_v2.preprocess_input`.
 */
export function normalizePixelMobileNetV2(val: number): number {
  return val / 127.5 - 1.0;
}

/**
 * Pure bilinear interpolation resize for RGBA buffers.
 * Converts an RGBA buffer of dimensions (srcW, srcH) to (dstW, dstH).
 */
export function bilinearResizeRgba(
  src: Uint8ClampedArray | Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (src.length !== srcW * srcH * 4) {
    throw new Error(`Buffer length ${src.length} does not match ${srcW}x${srcH}x4`);
  }

  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const xRatio = srcW > 1 ? (srcW - 1) / (dstW - 1) : 0;
  const yRatio = srcH > 1 ? (srcH - 1) / (dstH - 1) : 0;

  for (let y = 0; y < dstH; y++) {
    const srcY = y * yRatio;
    const yLow = Math.floor(srcY);
    const yHigh = Math.min(yLow + 1, srcH - 1);
    const yWeight = srcY - yLow;

    for (let x = 0; x < dstW; x++) {
      const srcX = x * xRatio;
      const xLow = Math.floor(srcX);
      const xHigh = Math.min(xLow + 1, srcW - 1);
      const xWeight = srcX - xLow;

      const idx00 = (yLow * srcW + xLow) * 4;
      const idx10 = (yLow * srcW + xHigh) * 4;
      const idx01 = (yHigh * srcW + xLow) * 4;
      const idx11 = (yHigh * srcW + xHigh) * 4;

      const dstIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src[idx00 + c] * (1 - xWeight) + src[idx10 + c] * xWeight;
        const bottom = src[idx01 + c] * (1 - xWeight) + src[idx11 + c] * xWeight;
        dst[dstIdx + c] = Math.round(top * (1 - yWeight) + bottom * yWeight);
      }
    }
  }

  return dst;
}

/**
 * Crops a sub-rectangle from an RGBA buffer.
 */
export function cropRgba(
  src: Uint8ClampedArray | Uint8Array,
  srcW: number,
  crop: CropRect
): Uint8ClampedArray {
  const { sx, sy, sWidth, sHeight } = crop;
  const dst = new Uint8ClampedArray(sWidth * sHeight * 4);

  for (let row = 0; row < sHeight; row++) {
    const srcOffset = ((sy + row) * srcW + sx) * 4;
    const dstOffset = row * sWidth * 4;
    const rowBytes = sWidth * 4;
    dst.set(src.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
  }

  return dst;
}

/**
 * Pure function: center-crops an RGBA buffer, resizes to 224x224, and normalizes
 * to a Float32Array RGB tensor in [-1.0, 1.0] with shape [224, 224, 3].
 */
export function cropAndPreprocessRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  targetSize = MODEL_INPUT_SIZE
): Float32Array {
  const crop = calculateCenterCrop(width, height);
  const cropped = cropRgba(rgba, width, crop);
  const resized = bilinearResizeRgba(cropped, crop.sWidth, crop.sHeight, targetSize, targetSize);

  // Convert RGBA -> RGB Float32 [-1, 1]
  const float32Rgb = new Float32Array(targetSize * targetSize * 3);
  let rgbIdx = 0;

  for (let i = 0; i < resized.length; i += 4) {
    float32Rgb[rgbIdx++] = normalizePixelMobileNetV2(resized[i]);     // R
    float32Rgb[rgbIdx++] = normalizePixelMobileNetV2(resized[i + 1]); // G
    float32Rgb[rgbIdx++] = normalizePixelMobileNetV2(resized[i + 2]); // B
    // Alpha channel (resized[i + 3]) is dropped
  }

  return float32Rgb;
}

/**
 * Browser DOM helper: Given an HTMLCanvasElement or HTMLImageElement,
 * extracts the center-cropped, resized 224x224 ImageData and preprocessed Float32Array.
 */
export function preprocessCanvasElement(
  sourceCanvas: HTMLCanvasElement,
  targetSize = MODEL_INPUT_SIZE
): Float32Array {
  const { width, height } = sourceCanvas;
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Unable to obtain 2D canvas context");
  }

  const crop = calculateCenterCrop(width, height);

  // Create offscreen canvas for hardware-accelerated drawImage resize
  const offscreen = document.createElement("canvas");
  offscreen.width = targetSize;
  offscreen.height = targetSize;
  const offCtx = offscreen.getContext("2d", { willReadFrequently: true });
  if (!offCtx) {
    throw new Error("Unable to obtain offscreen 2D canvas context");
  }

  offCtx.drawImage(
    sourceCanvas,
    crop.sx,
    crop.sy,
    crop.sWidth,
    crop.sHeight,
    0,
    0,
    targetSize,
    targetSize
  );

  const imgData = offCtx.getImageData(0, 0, targetSize, targetSize);
  const data = imgData.data;

  const float32Rgb = new Float32Array(targetSize * targetSize * 3);
  let rgbIdx = 0;
  for (let i = 0; i < data.length; i += 4) {
    float32Rgb[rgbIdx++] = normalizePixelMobileNetV2(data[i]);
    float32Rgb[rgbIdx++] = normalizePixelMobileNetV2(data[i + 1]);
    float32Rgb[rgbIdx++] = normalizePixelMobileNetV2(data[i + 2]);
  }

  return float32Rgb;
}
