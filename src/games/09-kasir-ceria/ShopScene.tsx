import { memo, useEffect, useRef } from 'react';
import shopUrl from './art/shop.png';
import customersUrl from './art/customers.png?no-inline';
import { SHIFT_LENGTH, type TillState } from './register';

function loadImage(url: string) {
  const image = new Image();
  image.src = url;
  return image;
}

let art: { shop: HTMLImageElement; people: HTMLImageElement } | undefined;
function getArt() {
  return art ??= { shop: loadImage(shopUrl), people: loadImage(customersUrl) };
}

type SceneProps = Pick<TillState, 'customer' | 'seed'> & { result: 'served' | 'missed' | null };

export function drawMarket(ctx: CanvasRenderingContext2D, width: number, height: number, scene: SceneProps, arrival = 1) {
  const { shop, people } = getArt();
  ctx.save();
  ctx.scale(width / 320, height / 152);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#f5d7a4';
  ctx.fillRect(0, 0, 320, 152);
  if (shop.naturalWidth) ctx.drawImage(shop, 0, 0);
  if (people.naturalWidth) {
    const places = [150, 89, 31, -28];
    for (let slot = 2; slot >= 0; slot--) {
      if (scene.customer + slot > SHIFT_LENGTH) continue;
      const sprite = (scene.seed % 6 + scene.customer + slot - 1) % 6;
      const x = Math.round(places[slot + 1] + (places[slot] - places[slot + 1]) * arrival);
      const floor = 132 - slot * 3;
      const step = Math.round(Math.abs(Math.sin(arrival * Math.PI * 3)) * 2);
      ctx.fillStyle = '#a77e6766';
      ctx.beginPath();
      ctx.ellipse(x, floor, 18 - slot, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      const w = 46 - slot * 2;
      const h = Math.round(w * 56 / 36);
      ctx.drawImage(people, sprite * 36, 0, 36, 56, x - Math.floor(w / 2), floor - h - step, w, h);
      if (slot === 0 && arrival === 1) {
        const y = floor - h - 12;
        ctx.fillStyle = '#66534b';
        ctx.fillRect(x - 6, y, 15, 11);
        ctx.fillRect(x - 2, y + 10, 4, 3);
        ctx.fillStyle = '#fff3ca';
        ctx.fillRect(x - 5, y + 1, 13, 9);
        ctx.fillStyle = scene.result === 'missed' ? '#b65c46' : '#4d806b';
        if (scene.result === 'served') {
          ctx.fillRect(x - 3, y + 5, 3, 2); ctx.fillRect(x, y + 7, 2, 1);
          ctx.fillRect(x + 1, y + 5, 2, 2); ctx.fillRect(x + 3, y + 3, 2, 2);
        } else if (scene.result === 'missed') {
          ctx.fillRect(x, y + 2, 2, 4); ctx.fillRect(x, y + 7, 2, 1);
        } else {
          for (const dx of [-3, 1, 5]) ctx.fillRect(x + dx, y + 5, 2, 2);
        }
      }
    }
  }
  ctx.restore();
}

export const ShopScene = memo(function ShopScene({ customer, seed, result }: SceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previousCustomer = useRef(customer);
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const assets = getArt();
    const animate = previousCustomer.current !== customer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    previousCustomer.current = customer;
    const start = performance.now();
    let frame = 0;
    const paint = () => {
      cancelAnimationFrame(frame);
      const t = animate ? Math.min(1, (performance.now() - start) / 480) : 1;
      drawMarket(ctx, 320, 152, { customer, seed, result }, 1 - (1 - t) ** 2);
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
  }, [customer, seed, result]);
  return <canvas ref={canvasRef} width={320} height={152} role="img" aria-label="Kasir di balik mesin kasir Toko Mentari dan pelanggan yang mengantre" />;
});
