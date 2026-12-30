import { expect, type Locator } from '@playwright/test';

// 直接读分层 canvas 可能只读到轴标签。取浏览器合成后的图，遮住图例，排除右侧价格轴。
export async function siblingCurves(chart: Locator, legend: Locator): Promise<string[]> {
  // 图例按目录排，历史却是并发到达。分别量每个非选中结果的跨度，不能把两个点拼成线。
  const siblings = await legend.locator('[role="listitem"]:not([aria-current])')
    .evaluateAll(items => items.map(item => ({
      ticker: item.getAttribute('data-ticker'),
      hex: getComputedStyle(item).getPropertyValue('--outcome-color').trim(),
    })));
  if (!siblings.length || siblings.some(({ ticker, hex }) => !ticker || !/^#[\da-f]{6}$/i.test(hex))) {
    throw new Error('预测市场图例缺少可识别的同事件结果或颜色');
  }
  const png = await chart.screenshot({ mask: [legend], maskColor: '#888', scale: 'css' });
  return chart.evaluate(async (_, { siblings, data }) => {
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
    return siblings.filter(({ hex }) => {
      const rgb = hex.slice(1).match(/../g)!.map(channel => parseInt(channel, 16));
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
    }).map(({ ticker }) => ticker!);
  }, { siblings, data: png.toString('base64') });
}

/** 绑定本次实际画出的标的，关掉时所有叠线都要消失，重开后原标的也必须回来。 */
export async function checkSiblingOverlay(chart: Locator, legend: Locator, panel: Locator): Promise<string> {
  const curves = () => siblingCurves(chart, legend);
  let visible: string[] = [];
  await expect.poll(async () => {
    visible = await curves();
    return visible.length;
  }, { timeout: 10_000 }).toBeGreaterThan(0);
  const ticker = visible[0]!;
  const toggle = panel.getByTestId('prediction-overlay-toggle');
  const button = legend.getByTestId('prediction-legend-overlay');
  await toggle.uncheck();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(curves).toEqual([]);
  await toggle.check();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(curves, { timeout: 10_000 }).toContain(ticker);
  return ticker;
}
