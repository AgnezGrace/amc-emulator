import { fields, integer, bool } from '../../core/saveFields';
import type { FC } from 'react';
import type {
  AmcGameDefinition,
  AmcGameEngine,
  AmcInputState,
} from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  ALPHA_DASH_TIME,
  LASER_HALF_WIDTH,
  createStarBreakerState,
  deserializeStarBreaker,
  resetStarBreakerState,
  serializeStarBreaker,
  stepStarBreaker,
  type EnemyEntity,
  type PowerUpKind,
  type StarBreakerSoundEvents,
} from './engine';
import {
  DRONE_FRAMES,
  EXPLOSION_FRAMES,
  HEAVY_FRAMES,
  PLAYER_FRAMES,
  SCOUT_FRAMES,
  drawSprite,
  getAlphaSprite,
  getStarBreakerSheet,
  type SpriteKey,
} from './spriteAtlas';

interface StarParticle {
  x: number;
  y: number;
  speed: number;
  size: number;
  alpha: number;
  tint: string;
}

const POWERUP_SPRITE_MAP: Record<PowerUpKind, SpriteKey> = {
  power: 'badgePower',
  speed: 'badgeSpeed',
  shield: 'badgeShield',
  heal: 'badgeHeal',
};

const StarBreakerIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path
      d="M32 8L37 22L53 36L53 41L39 36L38 45L34 45L34 41L30 41L30 45L26 45L25 36L11 41L11 36L27 22L32 8Z"
      fill="currentColor"
    />
    <path d="M27 48L29.5 56L32 48H27Z" fill="currentColor" opacity="0.6" />
    <path d="M32 48L34.5 56L37 48H32Z" fill="currentColor" opacity="0.6" />
  </svg>
);

function createStarfield(count: number): StarParticle[] {
  const tints = ['#E2E8F0', '#BAE6FD', '#93C5FD', '#FDE68A'];
  const stars: StarParticle[] = [];
  for (let i = 0; i < count; i += 1) {
    const layer = i % 3;
    stars.push({
      x: ((i * 73 + 17) % 100) / 100,
      y: ((i * 41 + 29) % 100) / 100,
      speed: layer === 0 ? 0.08 : layer === 1 ? 0.17 : 0.32,
      size: layer === 0 ? 1.2 : layer === 1 ? 1.8 : 2.5,
      alpha: layer === 0 ? 0.35 : layer === 1 ? 0.58 : 0.85,
      tint: tints[i % tints.length],
    });
  }
  return stars;
}

function playSoundEvents(sounds: StarBreakerSoundEvents): void {
  if (sounds.select) amcAudio.select();
  if (sounds.click) amcAudio.click();
  if (sounds.shot) amcAudio.playTone(620, 38, 'square', 0.032, 330);
  if (sounds.heavyShot) amcAudio.playTone(440, 62, 'sawtooth', 0.04, 190);
  if (sounds.crescent) amcAudio.playTone(300, 120, 'triangle', 0.065, 780);
  if (sounds.enemyHit) amcAudio.playTone(260, 26, 'square', 0.024, 180);
  if (sounds.enemyKill) amcAudio.score();
  if (sounds.bossKill) {
    amcAudio.playTone(180, 220, 'sawtooth', 0.08, 60);
    amcAudio.score();
  }
  if (sounds.shieldBreak) amcAudio.playTone(520, 110, 'triangle', 0.06, 210);
  if (sounds.playerHit) amcAudio.hit();
  if (sounds.pickup) amcAudio.playTone(540, 95, 'sine', 0.055, 960);
  if (sounds.waveClear) amcAudio.select();
}

// The two ships use the same 202 × 250 frame and on-screen width.
const FIGHTER_WIDTH = 0.155;

function drawAlpha(ctx: CanvasRenderingContext2D, enemy: EnemyEntity, x: number, y: number, width: number) {
  const sprite = getAlphaSprite();
  const dodge = enemy.dodge;
  const elapsed = dodge?.elapsed ?? Infinity;
  const bank = dodge && elapsed < ALPHA_DASH_TIME
    ? -Math.sign(dodge.toX - dodge.fromX) * Math.sin(Math.PI * elapsed / ALPHA_DASH_TIME) * 0.3
    : 0;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bank);
  ctx.scale(width / 202, width / 202);
  ctx.globalAlpha = enemy.flash > 0 ? 0.65 : 1;
  if (sprite) {
    // The first 41 rows contain only exhaust. Shorten the jets at their nozzles.
    const pulse = 0.7 + Math.sin(enemy.phase * 11) * 0.1;
    const thrust = elapsed < ALPHA_DASH_TIME ? 1 : Math.min(pulse, 0.15 + (elapsed - ALPHA_DASH_TIME) * 0.9);
    const flameHeight = 41 * thrust;
    ctx.drawImage(sprite, 0, 0, 202, 41, -101, -84 - flameHeight, 202, flameHeight);
    ctx.drawImage(sprite, 0, 41, 202, 209, -101, -84, 202, 209);
  } else {
    ctx.fillStyle = '#C4B5E8';
    ctx.beginPath();
    ctx.moveTo(-92, -44);
    ctx.lineTo(-55, -80);
    ctx.lineTo(55, -80);
    ctx.lineTo(92, -44);
    ctx.lineTo(36, 105);
    ctx.lineTo(22, 0);
    ctx.lineTo(-22, 0);
    ctx.lineTo(-36, 105);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawLaser(ctx: CanvasRenderingContext2D, x: number, startY: number, endY: number, halfWidth: number) {
  const length = startY - endY;
  if (length <= 0) return;
  const glowWidth = halfWidth * 2.6;
  const glow = ctx.createLinearGradient(x - glowWidth, 0, x + glowWidth, 0);
  glow.addColorStop(0, 'rgba(0, 110, 255, 0)');
  glow.addColorStop(0.3, 'rgba(0, 128, 255, 0.46)');
  glow.addColorStop(0.43, '#18D9FF');
  glow.addColorStop(0.5, '#EAFEFF');
  glow.addColorStop(0.57, '#18D9FF');
  glow.addColorStop(0.7, 'rgba(0, 128, 255, 0.46)');
  glow.addColorStop(1, 'rgba(0, 110, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - glowWidth, endY, glowWidth * 2, length);
  ctx.fillStyle = '#EAFEFF';
  ctx.fillRect(x - halfWidth * 0.32, endY, halfWidth * 0.64, length);
}

function createStarBreakerEngine(saved?: Record<string, unknown>): AmcGameEngine {
  const state = createStarBreakerState();
  const stars = createStarfield(56);
  getStarBreakerSheet();
  getAlphaSprite();

  if (saved) {
    deserializeStarBreaker(state, saved);
  }

  return {
    update(dt: number, input: AmcInputState) {
      const safeDt = Math.min(0.05, Math.max(0, dt));
      if (!state.paused && !state.gameOver) {
        const speedBoost = state.overdriveTimer > 0 ? 1.7 : state.beamBurstTimer > 0 ? 2.1 : 1;
        for (const s of stars) {
          s.y += s.speed * speedBoost * safeDt;
          if (s.y > 1.02) {
            s.y -= 1.04;
          }
        }
      }
      const sounds = stepStarBreaker(state, safeDt, input);
      playSoundEvents(sounds);
    },

    renderTopHud(ctx: CanvasRenderingContext2D, width: number, height: number) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      const pad = Math.max(12, width * 0.048);
      const midY = height * 0.5;

      ctx.fillStyle = '#18181B';
      ctx.font = `700 ${Math.round(Math.min(20, height * 0.34))}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(state.score).padStart(5, '0'), pad, midY);

      const modeTag = state.weaponMode === 0 ? 'S' : 'L';
      const centerLabel = state.boss.active
        ? `W${state.wave} BOSS`
        : `W${state.wave} ${modeTag}${state.powerLevel}`;
      ctx.textAlign = 'center';
      ctx.font = `700 ${Math.round(Math.min(13, height * 0.22))}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = state.boss.active ? '#DC2626' : '#3F3F46';
      ctx.fillText(centerLabel, width * 0.5, midY - height * 0.08);

      const barW = Math.min(72, width * 0.2);
      const barH = 4;
      const barX = width * 0.5 - barW / 2;
      const barY = midY + height * 0.16;
      const chargeRatio = 1 - Math.max(0, Math.min(1, state.specialCd / state.specialMaxCd));
      ctx.fillStyle = '#E4E4E7';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, 2);
      ctx.fill();
      ctx.fillStyle = chargeRatio >= 0.99 ? '#0284C7' : '#71717A';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW * chargeRatio, barH, 2);
      ctx.fill();

      const maxPips = Math.max(3, state.lives);
      const pipSize = Math.min(10, height * 0.19);
      for (let i = 0; i < maxPips; i += 1) {
        const cx = width - pad - i * (pipSize * 1.48) - pipSize * 0.5;
        ctx.beginPath();
        ctx.arc(cx, midY, pipSize * 0.44, 0, Math.PI * 2);
        if (i < state.lives) {
          ctx.fillStyle = '#18181B';
          ctx.fill();
        } else {
          ctx.strokeStyle = '#A1A1AA';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }

      if (state.shieldActive) {
        const sx = width - pad - maxPips * (pipSize * 1.48) - pipSize * 0.9;
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, midY, pipSize * 0.52, 0, Math.PI * 2);
        ctx.stroke();
      }
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number) {
      const sheet = getStarBreakerSheet();
      const unit = Math.min(width, height);

      ctx.save();
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#060A15');
      bgGrad.addColorStop(0.55, '#0B1326');
      bgGrad.addColorStop(1, '#111B33');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      if (state.shake > 0) {
        const amp = state.shake * state.shake * 7;
        ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
      }

      const nebulaY = ((state.elapsed * 0.04) % 1) * height;
      const nebGrad = ctx.createRadialGradient(
        width * 0.28,
        nebulaY,
        unit * 0.04,
        width * 0.28,
        nebulaY,
        unit * 0.52
      );
      nebGrad.addColorStop(0, 'rgba(37, 99, 235, 0.14)');
      nebGrad.addColorStop(1, 'rgba(37, 99, 235, 0)');
      ctx.fillStyle = nebGrad;
      ctx.fillRect(0, 0, width, height);

      for (const s of stars) {
        ctx.globalAlpha = s.alpha;
        ctx.fillStyle = s.tint;
        ctx.fillRect(s.x * width, s.y * height, s.size, s.size);
      }
      ctx.globalAlpha = 1;

      for (const pu of state.powerUps) {
        if (!pu.active) continue;
        const x = pu.x * width;
        const y = pu.y * height;
        const pulse = 1 + Math.sin(pu.age * 8) * 0.08;
        const sz = unit * 0.095 * pulse;

        ctx.save();
        const glow = ctx.createRadialGradient(x, y, sz * 0.15, x, y, sz * 0.85);
        glow.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
        glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, sz * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (sheet) {
          drawSprite(ctx, sheet, POWERUP_SPRITE_MAP[pu.kind], x, y, sz);
        } else {
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
        }
      }

      if (state.laserEndY !== null) {
        drawLaser(ctx, state.px * width, state.py * height, state.laserEndY * height, LASER_HALF_WIDTH * width);
      }

      for (const e of state.enemies) {
        const ex = e.x * width;
        const ey = e.y * height;

        if (e.telegraph > 0) {
          const chargeR = unit * (0.018 + (0.34 - e.telegraph) * 0.055);
          const chargeY = ey + unit * 0.04;
          const chargeGrad = ctx.createRadialGradient(ex, chargeY, 1, ex, chargeY, chargeR);
          chargeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
          chargeGrad.addColorStop(0.45, 'rgba(248, 113, 113, 0.85)');
          chargeGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.fillStyle = chargeGrad;
          ctx.beginPath();
          ctx.arc(ex, chargeY, chargeR, 0, Math.PI * 2);
          ctx.fill();
        }

        if (e.kind === 'alpha') {
          drawAlpha(ctx, e, ex, ey, unit * FIGHTER_WIDTH);
        } else if (sheet) {
          const animIdx = Math.floor(state.elapsed * 7 + e.id) % 3;
          const key =
            e.kind === 'carrier'
              ? HEAVY_FRAMES[animIdx]
              : e.kind === 'diver'
                ? DRONE_FRAMES[animIdx]
                : SCOUT_FRAMES[animIdx];
          const drawW =
            e.kind === 'carrier'
              ? unit * 0.155
              : e.kind === 'diver'
                ? unit * 0.132
                : unit * 0.125;
          drawSprite(ctx, sheet, key, ex, ey, drawW, undefined, {
            alpha: e.flash > 0 ? 0.65 : 1,
          });
        } else {
          ctx.fillStyle = '#F87171';
          ctx.beginPath();
          ctx.arc(ex, ey, unit * 0.04, 0, Math.PI * 2);
          ctx.fill();
        }

        if (e.maxHp > 1 && e.hp < e.maxHp) {
          const hpW = unit * 0.09;
          const hpY = ey - unit * 0.058;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
          ctx.fillRect(ex - hpW / 2, hpY, hpW, 3);
          ctx.fillStyle = '#EF4444';
          ctx.fillRect(ex - hpW / 2, hpY, hpW * Math.max(0, e.hp / e.maxHp), 3);
        }
      }

      if (state.boss.active) {
        const bx = state.boss.x * width;
        const by = state.boss.y * height;
        const bossW = unit * 0.5;
        if (sheet) {
          drawSprite(ctx, sheet, 'boss', bx, by, bossW, undefined, {
            alpha: state.boss.flash > 0 ? 0.72 : 1,
          });
        } else {
          ctx.fillStyle = '#DC2626';
          ctx.fillRect(bx - bossW / 2, by - bossW * 0.3, bossW, bossW * 0.6);
        }

        if (state.boss.defeatTimer <= 0) {
          const barW = width * 0.66;
          const barH = 7;
          const barX = (width - barW) / 2;
          const barY = 12;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
          ctx.strokeStyle = 'rgba(248, 113, 113, 0.6)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(barX, barY, barW, barH, 3.5);
          ctx.fill();
          ctx.stroke();

          const ratio = Math.max(0, state.boss.hp / state.boss.maxHp);
          const hpGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
          hpGrad.addColorStop(0, '#EF4444');
          hpGrad.addColorStop(1, '#F97316');
          ctx.fillStyle = hpGrad;
          ctx.beginPath();
          ctx.roundRect(barX + 1, barY + 1, Math.max(0, (barW - 2) * ratio), barH - 2, 2.5);
          ctx.fill();
        }
      }

      for (const p of state.projectiles) {
        if (!p.active) continue;
        const px = p.x * width;
        const py = p.y * height;

        if (!p.friendly) {
          const aura = ctx.createRadialGradient(px, py, unit * 0.005, px, py, unit * 0.038);
          aura.addColorStop(0, 'rgba(248, 113, 113, 0.95)');
          aura.addColorStop(0.55, 'rgba(239, 68, 68, 0.55)');
          aura.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(px, py, unit * 0.038, 0, Math.PI * 2);
          ctx.fill();
        }

        if (sheet) {
          if (p.visual === 'vfxCrescent') {
            drawSprite(ctx, sheet, 'vfxCrescent', px, py, unit * 0.24, undefined, {
              rotation: Math.PI / 2,
            });
          } else if (p.visual === 'shot5') {
            drawSprite(ctx, sheet, 'shot5', px, py, unit * 0.165);
          } else if (p.visual === 'shot3') {
            drawSprite(ctx, sheet, 'shot3', px, py, unit * 0.105);
          } else if (p.visual === 'shot2') {
            drawSprite(ctx, sheet, 'shot2', px, py, unit * 0.078);
          } else if (p.visual === 'shotMissile') {
            const angle = Math.atan2(p.vy, p.vx) + Math.PI / 2;
            drawSprite(ctx, sheet, 'shotMissile', px, py, unit * 0.055, undefined, {
              rotation: angle,
            });
          } else if (p.visual === 'shotOrb') {
            drawSprite(ctx, sheet, 'shotOrb', px, py, unit * 0.044);
          } else {
            const angle = Math.atan2(p.vy, p.vx) + Math.PI / 2;
            drawSprite(ctx, sheet, 'shot1', px, py, unit * 0.034, undefined, {
              rotation: angle,
            });
          }
        } else {
          ctx.fillStyle = p.friendly ? '#38BDF8' : '#F87171';
          ctx.fillRect(px - 2, py - 6, 4, 12);
        }
      }

      const blink = state.invuln > 0 && Math.floor(state.invuln * 18) % 2 !== 0;
      if (!blink || state.laserEndY !== null) {
        const sx = state.px * width;
        const sy = state.py * height;
        const shipW = unit * FIGHTER_WIDTH;

        if (sheet && state.beamBurstTimer > 0) {
          const burstAlpha = Math.min(1, state.beamBurstTimer / 0.25);
          drawSprite(ctx, sheet, 'vfxBeam', sx, sy + unit * 0.095, unit * 0.14, undefined, {
            flipY: true,
            alpha: burstAlpha * 0.9,
          });
        }

        if (sheet) {
          const flicker = Math.floor(state.elapsed * 20) % 2;
          const frameIdx =
            state.thrustLevel === 0
              ? flicker === 0
                ? 1
                : 0
              : state.thrustLevel === 1
                ? flicker === 0
                  ? 2
                  : 1
                : state.thrustLevel === 2
                  ? flicker === 0
                    ? 3
                    : 2
                  : 3;
          // Bank around the nose while firing so the beam stays attached to the cannon.
          const noseOffsetX = state.laserEndY !== null ? Math.sin(state.bank) * shipW * 0.58 : 0;
          drawSprite(ctx, sheet, PLAYER_FRAMES[frameIdx], sx - noseOffsetX, sy + unit * 0.014, shipW, undefined, {
            alpha: blink ? 0.65 : 1,
            rotation: state.bank,
          });
        } else {
          ctx.fillStyle = '#E2E8F0';
          ctx.beginPath();
          ctx.moveTo(sx, sy - unit * 0.05);
          ctx.lineTo(sx + unit * 0.045, sy + unit * 0.04);
          ctx.lineTo(sx - unit * 0.045, sy + unit * 0.04);
          ctx.closePath();
          ctx.fill();
        }

        if (state.shieldActive && sheet) {
          drawSprite(ctx, sheet, 'vfxShield', sx, sy, unit * 0.2, undefined, {
            rotation: state.elapsed * 1.4,
            alpha: 0.85,
          });
        }
      }

      for (const ex of state.explosions) {
        if (!ex.active) continue;
        const t = Math.max(0, Math.min(0.999, ex.age / ex.duration));
        const frameIdx = Math.floor(t * EXPLOSION_FRAMES.length);
        const frameKey = EXPLOSION_FRAMES[frameIdx];
        const drawSize = unit * 0.145 * ex.scale * (0.75 + frameIdx * 0.1);
        if (sheet) {
          drawSprite(ctx, sheet, frameKey, ex.x * width, ex.y * height, drawSize);
        } else {
          ctx.fillStyle = '#FB923C';
          ctx.beginPath();
          ctx.arc(ex.x * width, ex.y * height, drawSize * 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (const fl of state.flares) {
        if (!fl.active) continue;
        const alpha = Math.max(0, 1 - fl.age / fl.duration);
        if (sheet) {
          drawSprite(
            ctx,
            sheet,
            'vfxFlare',
            fl.x * width,
            fl.y * height,
            unit * 0.1 * fl.scale * (0.7 + (1 - alpha) * 0.6),
            undefined,
            { rotation: fl.rotation, alpha }
          );
        }
      }

      if (state.waveBannerTimer > 0 && !state.paused && !state.gameOver) {
        const bannerAlpha = Math.min(1, state.waveBannerTimer * 1.6);
        ctx.save();
        ctx.globalAlpha = bannerAlpha;
        ctx.fillStyle = state.boss.active ? '#F87171' : '#E2E8F0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(Math.min(22, width * 0.064))}px "IBM Plex Mono", monospace`;
        ctx.fillText(
          state.boss.active ? `WAVE ${state.wave} · DREADNOUGHT` : `WAVE ${state.wave}`,
          width / 2,
          height * 0.46
        );
        ctx.restore();
      }

      if (state.paused || state.gameOver) {
        ctx.fillStyle = 'rgba(6, 10, 21, 0.84)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(Math.min(28, width * 0.085))}px "IBM Plex Mono", monospace`;
        ctx.fillText(state.gameOver ? String(state.score) : 'II', width / 2, height / 2 - 14);
        if (state.gameOver) {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '600 12px "IBM Plex Mono", monospace';
          ctx.fillText(`BEST ${state.highScore}`, width / 2, height / 2 + 16);
          ctx.fillStyle = '#F8FAFC';
          ctx.beginPath();
          ctx.arc(width / 2, height / 2 + 52, 15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0B1326';
          ctx.beginPath();
          ctx.moveTo(width / 2 - 4, height / 2 + 46);
          ctx.lineTo(width / 2 + 7, height / 2 + 52);
          ctx.lineTo(width / 2 - 4, height / 2 + 58);
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.restore();
    },

    serialize() {
      return serializeStarBreaker(state);
    },

    deserialize(savedState: Record<string, unknown>) {
      return deserializeStarBreaker(state, savedState);
    },

    reset() {
      resetStarBreakerState(state);
    },

    getStatus() {
      return {
        score: state.score,
        state: state.gameOver ? 'gameover' : state.paused ? 'paused' : 'playing',
      };
    },
  };
}

const starBreakerGame: AmcGameDefinition = {
  id: 'star-breaker',
  title: 'Star Breaker',
  order: 1,
  consoleModel: 'classic-dual',
  acceptsSave: fields({ score: integer(), wave: integer(1) }, {
    highScore: integer(), lives: integer(), powerLevel: integer(1, 4), weaponMode: integer(0, 1), shieldActive: bool,
  }),
  playerModes: [1],
  Icon: StarBreakerIcon,
  createEngine: ({ savedState }) => createStarBreakerEngine(savedState),
};

export default starBreakerGame;
