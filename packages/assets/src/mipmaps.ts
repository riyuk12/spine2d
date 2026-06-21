/**
 * Mipmap chain generation using a 2×2 box filter.
 *
 * Returns the full chain *including* the level-0 source (so consumers can
 * iterate `chain.forEach((img, level) => uploadToGpu(img, level))`).
 *
 * Stops when the next level would be smaller than 1×1.
 */

export async function generateMipmaps(
  bitmap: ImageBitmap,
): Promise<ImageBitmap[]> {
  const chain: ImageBitmap[] = [];

  let currentW = bitmap.width;
  let currentH = bitmap.height;

  // Level 0: include the original (re-created so consumer can dispose source).
  const level0 = await createImageBitmap(bitmap);
  chain.push(level0);

  let prev = level0;
  while (currentW > 1 || currentH > 1) {
    const nextW = Math.max(1, currentW >> 1);
    const nextH = Math.max(1, currentH >> 1);

    const canvas = new OffscreenCanvas(nextW, nextH);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('generateMipmaps: failed to acquire 2D context');

    // Browser's 2D context already uses a box-ish filter for downscales when
    // imageSmoothingEnabled is true and quality is "low" — that approximates
    // a 2×2 box for halving.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(prev, 0, 0, currentW, currentH, 0, 0, nextW, nextH);
    const mip = canvas.transferToImageBitmap();
    chain.push(mip);

    prev = mip;
    currentW = nextW;
    currentH = nextH;

    // Guard against pathological inputs.
    if (chain.length > 20) break;
  }

  return chain;
}
