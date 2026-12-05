import { memo, useEffect, useRef } from 'react';
import shopUrl from './art/shop.png';
import customersUrl from './art/customers.png?no-inline';
import { SHIFT_LENGTH, type PaymentMethod, type TillState } from './register';

function loadImage(url: string) {
  const image = new Image();
  image.src = url;
  return image;
}

let art: { shop: HTMLImageElement; people: HTMLImageElement } | undefined;
function getArt() {
  return (art ??= { shop: loadImage(shopUrl), people: loadImage(customersUrl) });
}

type SceneProps = Pick<TillState, 'customer' | 'seed'> & {
  result: 'served' | 'missed' | null;
  payingMethod?: PaymentMethod | null;
};

export function drawMarket(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: SceneProps,
  arrival = 1
) {
  const { shop, people } = getArt();
  ctx.save();
  ctx.scale(width / 320, height / 170);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#babcdf';
  ctx.fillRect(0, 0, 320, 170);
  if (shop.naturalWidth) ctx.drawImage(shop, 0, 0);
  if (people.naturalWidth) {
    const places = [150, 89, 31, -28];
    for (let slot = 2; slot >= 0; slot--) {
      if (scene.customer + slot > SHIFT_LENGTH) continue;
      const sprite = ((scene.seed % 6) + scene.customer + slot - 1) % 6;
      const x = Math.round(places[slot + 1] + (places[slot] - places[slot + 1]) * arrival);
      const floor = 132 - slot * 3;
      const step = Math.round(Math.abs(Math.sin(arrival * Math.PI * 3)) * 2);
      ctx.fillStyle = '#61628c66';
      ctx.beginPath();
      ctx.ellipse(x, floor, 18 - slot, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      const w = 46 - slot * 2;
      const h = Math.round((w * 56) / 36);
      ctx.drawImage(
        people,
        sprite * 36,
        0,
        36,
        56,
        x - Math.floor(w / 2),
        floor - h - step,
        w,
        h
      );
      if (slot === 0 && arrival === 1) {
        const y = floor - h - 12;
        ctx.fillStyle = '#433c60';
        ctx.fillRect(x - 6, y, 15, 11);
        ctx.fillRect(x - 2, y + 10, 4, 3);
        ctx.fillStyle = '#eef1ff';
        ctx.fillRect(x - 5, y + 1, 13, 9);
        if (scene.result === 'served') {
          ctx.fillStyle = '#0f766e';
          ctx.fillRect(x - 3, y + 5, 3, 2);
          ctx.fillRect(x, y + 7, 2, 1);
          ctx.fillRect(x + 1, y + 5, 2, 2);
          ctx.fillRect(x + 3, y + 3, 2, 2);
        } else if (scene.result === 'missed') {
          ctx.fillStyle = '#be123c';
          ctx.fillRect(x, y + 2, 2, 4);
          ctx.fillRect(x, y + 7, 2, 1);
        } else if (scene.payingMethod === 'cash') {
          ctx.fillStyle = '#15803d';
          ctx.fillRect(x - 3, y + 3, 9, 5);
          ctx.fillStyle = '#dcfce7';
          ctx.fillRect(x - 2, y + 4, 7, 3);
          ctx.fillStyle = '#15803d';
          ctx.fillRect(x + 1, y + 5, 1, 1);
        } else if (scene.payingMethod === 'card') {
          ctx.fillStyle = '#2563eb';
          ctx.fillRect(x - 3, y + 3, 9, 5);
          ctx.fillStyle = '#dbeafe';
          ctx.fillRect(x - 3, y + 4, 9, 1);
          ctx.fillRect(x - 2, y + 6, 3, 1);
        } else {
          ctx.fillStyle = '#376e86';
          for (const dx of [-3, 1, 5]) ctx.fillRect(x + dx, y + 5, 2, 2);
        }
      }
    }
  }
  ctx.restore();
}

export const ShopScene = memo(function ShopScene({
  customer,
  seed,
  result,
  payingMethod,
}: SceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previousCustomer = useRef(customer);
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const assets = getArt();
    const animate =
      previousCustomer.current !== customer &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    previousCustomer.current = customer;
    const start = performance.now();
    let frame = 0;
    const paint = () => {
      cancelAnimationFrame(frame);
      const t = animate ? Math.min(1, (performance.now() - start) / 480) : 1;
      drawMarket(ctx, 320, 170, { customer, seed, result, payingMethod }, 1 - (1 - t) ** 2);
      if (t < 1) frame = requestAnimationFrame(paint);
    };
    assets.shop.addEventListener('load', paint);
    assets.people.addEventListener('load', paint);
    paint();
    return () => {
      cancelAnimationFrame(frame);
      assets.shop.removeEventListener('load', paint);
      assets.people.removeEventListener('load', paint);
    };
  }, [customer, seed, result, payingMethod]);
  return (
    <canvas
      ref={canvasRef}
      width={320}
      height={170}
      role="img"
      aria-label="Kasir di balik meja kasir dan pelanggan yang mengantre"
    />
  );
});
