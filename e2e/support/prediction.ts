import type { Locator } from '@playwright/test';

// 直接读分层 canvas 可能只读到轴标签。取浏览器合成后的图，遮住图例，排除右侧价格轴。
export async function hasSiblingCurve(chart: Locator, legend: Locator): Promise<boolean> {
  const color = await legend.locator('[role="listitem"]:not([aria-current])').first()
    .evaluate(item => getComputedStyle(item).getPropertyValue('--outcome-color').trim());
  const png = await chart.screenshot({ mask: [legend], maskColor: '#888', scale: 'css' });
  return chart.evaluate(async (_, { hex, data }) => {
    const rgb = hex.slice(1).match(/../g)!.map(channel => parseInt(channel, 16));
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const copy = document.createElement('canvas');
    copy.width = Math.floor(image.width * 0.8);
    copy.height = image.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, copy.width, copy.height).data;
    // 至少横跨 20 个像素，单个标记不能算一条曲线。
    let min = copy.width;
    let max = -1;
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i]! - rgb[0]!) < 25 && Math.abs(pixels[i + 1]! - rgb[1]!) < 25
        && Math.abs(pixels[i + 2]! - rgb[2]!) < 25) {
        const x = (i / 4) % copy.width;
        min = Math.min(min, x);
        max = Math.max(max, x);
        if (max - min >= 20) return true;
      }
    }
    return false;
  }, { hex: color, data: png.toString('base64') });
}
