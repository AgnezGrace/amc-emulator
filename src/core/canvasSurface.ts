type DrawCanvas = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

export function observeCanvas(canvas: HTMLCanvasElement | null) {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return null;

  const initialRect = canvas.getBoundingClientRect();
  let width = initialRect.width;
  let height = initialRect.height;
  let sizeChanged = true;
  let lastDpr = 0;
  const observer = new ResizeObserver(([entry]) => {
    width = entry.contentRect.width;
    height = entry.contentRect.height;
    sizeChanged = true;
  });
  observer.observe(canvas);

  return {
    draw(render: DrawCanvas, dpr: number, running: boolean) {
      if (width <= 0 || height <= 0) return;
      if (sizeChanged || dpr !== lastDpr) {
        const pixelWidth = Math.max(1, Math.round(width * dpr));
        const pixelHeight = Math.max(1, Math.round(height * dpr));
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        lastDpr = dpr;
        sizeChanged = false;
      } else if (!running) {
        return;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render(ctx, width, height);
    },
    disconnect: () => observer.disconnect(),
  };
}
