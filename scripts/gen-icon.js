/**
 * 品牌图标生成脚本（一次性工具，不进构建流程）
 *
 * 输入：OneDrive 下的 logo 原图（白底、带留白）
 * 输出：
 *   src/static/logo.png        512×512 透明底，用于 App 内展示
 *   src/static/favicon.png      64×64  透明底，用于 H5 favicon
 *   assert/mp-icon-144.png     144×144 白底，用于微信公众平台「小程序头像」上传
 *   assert/mp-icon-512.png     512×512 白底，用于其他平台/应用商店
 */
const Jimp = require('jimp');

const SRC = 'C:\\Users\\singLenovo\\OneDrive\\大创\\图片\\logo.png';

/** 白底 → 透明：从四角泛洪，边缘处按白度做羽化 */
async function removeWhiteBg(img, tolerance = 18) {
  // 3 倍超采样后再缩回，保证边缘平滑（无锯齿）
  const UP = 3;
  const big = img.clone().resize(img.bitmap.width * UP, Jimp.AUTO, Jimp.RESIZE_BICUBIC);
  const w = big.bitmap.width;
  const h = big.bitmap.height;

  const isBg = new Uint8Array(w * h);
  const stack = [];
  const seed = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const idx = y * w + x;
    if (isBg[idx]) return;
    const { r, g, b } = Jimp.intToRGBA(big.getPixelColor(x, y));
    if (255 - r > tolerance || 255 - g > tolerance || 255 - b > tolerance) return;
    isBg[idx] = 1;
    stack.push(idx);
  };
  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
  for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }

  while (stack.length) {
    const idx = stack.pop();
    const x = idx % w;
    const y = (idx - x) / w;
    seed(x + 1, y); seed(x - 1, y); seed(x, y + 1); seed(x, y - 1);
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (isBg[y * w + x]) big.setPixelColor(0x00000000, x, y);
    }
  }

  const out = big.resize(img.bitmap.width, img.bitmap.height, Jimp.RESIZE_BILINEAR);
  out.scan(0, 0, out.bitmap.width, out.bitmap.height, function (x, y, idx) {
    if (this.bitmap.data[idx + 3] < 8) this.bitmap.data[idx + 3] = 0;
  });
  return out;
}

/** 裁掉四周空白，返回内容包围盒 */
function trim(img) {
  const { width, height } = img.bitmap;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  img.scan(0, 0, width, height, function (x, y, idx) {
    if (this.bitmap.data[idx + 3] > 12) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  });
  if (maxX < 0) throw new Error('未检测到内容');
  return img.crop(minX, minY, maxX - minX + 1, maxY - minY + 1);
}

/** 生成正方形画布，logo 居中、四周留 padRatio 比例的内边距 */
function square(img, size, bg, padRatio) {
  const inner = Math.round(size * (1 - padRatio * 2));
  const { width, height } = img.bitmap;
  const scale = Math.min(inner / width, inner / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const logo = img.clone().resize(w, h, Jimp.RESIZE_BICUBIC);
  const canvas = new Jimp(size, size, bg);
  canvas.composite(logo, Math.round((size - w) / 2), Math.round((size - h) / 2));
  return canvas;
}

(async () => {
  const src = await Jimp.read(SRC);
  console.log('源图', src.bitmap.width, '×', src.bitmap.height);

  const cut = trim(await removeWhiteBg(src));
  console.log('去白底后内容', cut.bitmap.width, '×', cut.bitmap.height);

  await square(cut, 256, 0x00000000, 0.06).writeAsync('src/static/logo.png');
  await square(cut, 64, 0x00000000, 0.06).writeAsync('src/static/favicon.png');
  await square(cut, 180, 0xfefefeff, 0.16).writeAsync('src/static/mp-icon-180.png');
  await square(cut, 144, 0xfefefeff, 0.16).writeAsync('assert/mp-icon-144.png');
  await square(cut, 512, 0xfefefeff, 0.16).writeAsync('assert/mp-icon-512.png');

  console.log('完成：src/static/logo.png, src/static/favicon.png, src/static/mp-icon-180.png, assert/mp-icon-144.png, assert/mp-icon-512.png');
})().catch((e) => { console.error('失败:', e); process.exit(1); });
