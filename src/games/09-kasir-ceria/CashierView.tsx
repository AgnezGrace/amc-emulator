import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FC } from 'react';
import {
  ArrowRight,
  Banknote,
  Check,
  Clock3,
  Coins,
  CreditCard,
  Delete,
  Flame,
  Pause,
  QrCode,
  ReceiptText,
  RotateCcw,
  ScanBarcode,
  ShoppingBasket,
  Star,
  UsersRound,
  X,
} from 'lucide-react';
import type { AmcDeckViewProps } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  DENOMINATIONS,
  GOODS,
  Register,
  masteryStars,
  money,
  SHIFT_LENGTH,
  type CardKey,
  type Command,
} from './register';
import { GoodsArt } from './GoodsArt';
import { ShopScene } from './ShopScene';
import './cashier.css';

function QrisGraphic() {
  return (
    <svg className="kasir-qris-svg" viewBox="0 0 52 52" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="48" height="48" rx="12" fill="#EFF6FF" stroke="#BFDBFE" strokeWidth="2" />
      <rect x="9" y="9" width="13" height="13" rx="2.5" stroke="#1D4ED8" strokeWidth="2.4" />
      <rect x="13" y="13" width="5" height="5" rx="0.8" fill="#1D4ED8" />
      <rect x="30" y="9" width="13" height="13" rx="2.5" stroke="#1D4ED8" strokeWidth="2.4" />
      <rect x="34" y="13" width="5" height="5" rx="0.8" fill="#1D4ED8" />
      <rect x="9" y="30" width="13" height="13" rx="2.5" stroke="#1D4ED8" strokeWidth="2.4" />
      <rect x="13" y="34" width="5" height="5" rx="0.8" fill="#1D4ED8" />
      <rect x="28" y="28" width="5" height="5" rx="1" fill="#2563EB" />
      <rect x="36" y="28" width="7" height="5" rx="1" fill="#2563EB" />
      <rect x="28" y="36" width="7" height="7" rx="1" fill="#0F766E" />
      <rect x="38" y="36" width="5" height="7" rx="1" fill="#2563EB" />
    </svg>
  );
}

const CashierView: FC<AmcDeckViewProps> = ({
  initialSavedState,
  paused,
  mirrored,
  renderModules,
  bridgeRef,
}) => {
  const [till] = useState(() => new Register(initialSavedState));
  const [view, setView] = useState(till.state);
  const lastTick = useRef<number | null>(null);
  const clockActive = !paused && (view.phase === 'scan' || view.phase === 'pay');

  const syncTime = useCallback(() => {
    if (lastTick.current === null) return;
    const now = performance.now();
    till.tick(now - lastTick.current);
    lastTick.current = now;
  }, [till]);

  useLayoutEffect(() => {
    if (!clockActive) return;
    const updateClock = () => {
      syncTime();
      const next = till.state;
      setView((old) =>
        old.phase !== next.phase ||
        Math.ceil(old.remainingMs / 1000) !== Math.ceil(next.remainingMs / 1000)
          ? next
          : old
      );
    };
    const onVisibility = () => {
      updateClock();
      lastTick.current = document.hidden ? null : performance.now();
    };
    onVisibility();
    const timer = window.setInterval(updateClock, 150);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      syncTime();
      lastTick.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clockActive, syncTime, till]);

  const press = useCallback(
    (command: Command) => {
      if (paused || document.hidden) return;
      syncTime();
      const previous = till.state;
      till.act(command);
      const current = till.state;
      if (current !== previous) {
        if (current.feedback || current.phase === 'missed') {
          amcAudio.hit();
        } else if (current.phase === 'served') {
          amcAudio.score();
        } else if (previous.phase !== 'pay' && current.phase === 'pay') {
          amcAudio.select();
        } else {
          amcAudio.click();
        }
      }
      setView(current);
    },
    [paused, syncTime, till]
  );

  useEffect(() => {
    bridgeRef.current = {
      serialize: () => {
        syncTime();
        return till.serialize();
      },
      deserialize: (raw) => {
        const ok = till.deserialize(raw);
        if (ok) {
          if (lastTick.current !== null) lastTick.current = performance.now();
          setView(till.state);
        }
        return ok;
      },
      reset: () => {
        till.reset();
        setView(till.state);
      },
      getStatus: () =>
        paused ? { score: till.state.score, state: 'paused' } : till.getStatus(),
    };
  }, [bridgeRef, paused, syncTime, till]);

  useEffect(() => {
    document.body.dataset.gameState = paused ? 'paused' : till.getStatus().state;
  }, [paused, till, view.phase]);

  const ticket = till.ticket;
  const { phase } = view;
  const isCardPay = phase === 'pay' && ticket.paymentMethod === 'card';

  useEffect(() => {
    if (!isCardPay || paused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        press({ kind: 'cardKey', key: e.key as CardKey });
      } else if (e.key === '.' || e.key === ',') {
        e.preventDefault();
        press({ kind: 'cardKey', key: '.' });
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        press({ kind: 'cardKey', key: 'back' });
      } else if (e.key === 'c' || e.key === 'C' || e.key === 'Delete') {
        e.preventDefault();
        press({ kind: 'clear' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        press({ kind: 'submit' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCardPay, paused, press]);

  const finished = phase === 'finished';
  const result = phase === 'missed' || phase === 'served';
  const isScanning = phase === 'ready' || phase === 'scan';
  const isPaying = phase === 'pay';
  const isCashPay = isPaying && ticket.paymentMethod === 'cash';
  const needsChange = isCashPay && ticket.tender > ticket.total;
  const isExactCash = isCashPay && ticket.tender === ticket.total;
  const isQrisServed = phase === 'served' && ticket.paymentMethod === 'qris';

  const seconds = Math.ceil(view.remainingMs / 1000);
  const timeRatio = Math.max(0, Math.min(1, view.remainingMs / Math.max(1, ticket.limitMs)));
  const totalItems = ticket.lines.reduce((sum, line) => sum + line.quantity, 0);
  const scannedItems = view.scanned.reduce((sum, count) => sum + count, 0);

  const stageKey = isScanning ? 'scan' : isPaying ? `pay-${ticket.paymentMethod}` : phase;
  const deckKey = finished
    ? 'finished'
    : result
      ? 'result'
      : isScanning
        ? 'scan'
        : isCardPay
          ? 'card'
          : needsChange
            ? 'cash-change'
            : 'cash-exact';

  const compactControls = result || finished || isExactCash;
  const edcDisplay = view.cardInput ? `$${view.cardInput}` : '$0.00';
  const edcHasValue = view.cardInput.length > 0;
  const penaltyLabel =
    view.feedback === 'item'
      ? '−2.5s'
      : view.feedback === 'change' || view.feedback === 'card'
        ? '−3.5s'
        : '';

  const PayMethodIcon =
    ticket.paymentMethod === 'cash'
      ? Banknote
      : ticket.paymentMethod === 'card'
        ? CreditCard
        : QrCode;

  const starsEarned = masteryStars(view);

  const status = (
    <header className="kasir-panel kasir-hud amc-module-slot" lang="id" aria-label="Status permainan">
      <div className="kasir-hud-row">
        <span aria-label={`Pelanggan ${view.customer} dari ${SHIFT_LENGTH}`}>
          <UsersRound aria-hidden="true" />
          {view.customer}
          <small>/{SHIFT_LENGTH}</small>
        </span>
        <span aria-label={`Skor ${view.score}`}>
          <Star aria-hidden="true" />
          {view.score}
          {view.streak >= 2 && (
            <em className="kasir-streak" aria-label={`Kombo kali ${Math.min(5, view.streak)}`}>
              <Flame aria-hidden="true" />×{Math.min(5, view.streak)}
            </em>
          )}
        </span>
        <span
          role="timer"
          aria-label={`Sisa waktu ${seconds} detik`}
          className={clockActive && seconds <= 7 ? 'urgent' : ''}
        >
          <Clock3 aria-hidden="true" />
          0:{String(seconds).padStart(2, '0')}
        </span>
      </div>
      <div className="kasir-time-rail" aria-hidden="true">
        <div
          className="kasir-time-fill"
          data-tone={timeRatio <= 0.3 ? 'urgent' : timeRatio <= 0.55 ? 'warn' : 'ok'}
          style={{ transform: `scaleX(${finished ? 0 : timeRatio})` }}
        />
      </div>
    </header>
  );

  const screen = (
    <section
      className="kasir-screen"
      lang="id"
      aria-label="Layar kasir"
      data-phase={phase}
      data-payment={ticket.paymentMethod}
    >
      <ShopScene
        customer={view.customer}
        seed={view.seed}
        result={result ? phase : null}
        payingMethod={isPaying ? ticket.paymentMethod : null}
      />
      {paused && (
        <div className="kasir-paused" role="status" aria-label="Jeda">
          <Pause aria-hidden="true" />
        </div>
      )}
    </section>
  );

  const details = finished ? (
    <section className="kasir-panel kasir-summary amc-module-slot" lang="id" aria-label="Hasil sif">
      <div className="kasir-stars" aria-label={`${starsEarned} dari 3 bintang`}>
        {[1, 2, 3].map((n) => (
          <Star
            key={n}
            aria-hidden="true"
            className="kasir-star-icon"
            data-lit={n <= starsEarned}
          />
        ))}
      </div>
      <div className="kasir-summary-grid">
        <div aria-label={`Skor akhir ${view.score}`}>
          <Star aria-hidden="true" />
          <strong>{view.score}</strong>
        </div>
        <div aria-label={`Terlayani ${view.served} dari ${SHIFT_LENGTH}`}>
          <UsersRound aria-hidden="true" />
          <strong>
            {view.served}/{SHIFT_LENGTH}
          </strong>
        </div>
        <div aria-label={`Kombo terbaik ${view.bestStreak}`}>
          <Flame aria-hidden="true" />
          <strong>×{Math.max(1, Math.min(5, view.bestStreak))}</strong>
        </div>
      </div>
    </section>
  ) : (
    <section
      key={`${view.customer}-${stageKey}`}
      className={`kasir-panel kasir-stage-card kasir-stage-enter amc-module-slot ${
        view.feedback ? 'amc-nudge' : ''
      }`}
      lang="id"
      aria-label={isScanning ? 'Pesanan barang' : 'Pembayaran'}
      data-stage={stageKey}
    >
      <div className="kasir-stage-head">
        <div className="kasir-step-rail" aria-hidden="true">
          <span
            className="kasir-step-node"
            data-state={isScanning ? 'active' : phase === 'missed' && scannedItems < totalItems ? 'error' : 'done'}
          >
            {isScanning ? <ShoppingBasket /> : <Check />}
          </span>
          <span className="kasir-step-line" data-done={!isScanning} />
          <span
            className="kasir-step-node"
            data-state={
              isPaying
                ? 'active'
                : phase === 'served'
                  ? 'done'
                  : phase === 'missed'
                    ? 'error'
                    : 'idle'
            }
          >
            {phase === 'served' ? (
              <Check />
            ) : phase === 'missed' ? (
              <X />
            ) : isScanning ? (
              <Coins />
            ) : (
              <PayMethodIcon />
            )}
          </span>
        </div>

        <div className="kasir-head-signal" role="status">
          {penaltyLabel ? (
            <span className="kasir-signal-err" aria-label={`Salah ${penaltyLabel}`}>
              <X aria-hidden="true" />
              {penaltyLabel}
            </span>
          ) : isScanning ? (
            <span className="kasir-signal-muted" aria-label={`${scannedItems} dari ${totalItems}`}>
              <ScanBarcode aria-hidden="true" />
              {scannedItems}/{totalItems}
            </span>
          ) : phase === 'served' ? (
            <span className="kasir-signal-ok" aria-label={`Tambah ${view.lastPoints} poin`}>
              +{view.lastPoints}
            </span>
          ) : phase === 'missed' ? (
            <span className="kasir-signal-err" aria-label="Waktu habis">
              <Clock3 aria-hidden="true" />
              0:00
            </span>
          ) : (
            <span className="kasir-signal-muted" aria-label={`${totalItems} barang`}>
              <PayMethodIcon aria-hidden="true" />
              {money(ticket.total)}
            </span>
          )}
        </div>
      </div>

      {isScanning && (
        <div
          className="kasir-order-grid"
          data-count={ticket.lines.length}
          aria-label="Daftar barang pesanan"
        >
          {ticket.lines.map((line, i) => {
            const item = GOODS[line.product];
            const count = view.scanned[i];
            const done = count === line.quantity;
            return (
              <div
                key={line.product}
                className="kasir-order-slot"
                data-done={done}
                data-product={line.product}
                data-qty={line.quantity}
                aria-label={`${item.name}, ${count} dari ${line.quantity}`}
              >
                <div className="kasir-order-art">
                  <GoodsArt id={line.product} className="kasir-order-svg" />
                  {done && (
                    <span className="kasir-slot-check" aria-hidden="true">
                      <Check />
                    </span>
                  )}
                </div>
                <span className="kasir-slot-price">{money(item.price)}</span>
                <div className="kasir-pips" aria-hidden="true">
                  {Array.from({ length: line.quantity }, (_, pipIdx) => (
                    <span key={pipIdx} className="kasir-pip" data-filled={pipIdx < count} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isCashPay && (
        <div className="kasir-pay-stage">
          {needsChange ? (
            <div className="kasir-equation" aria-label={`Dibayar ${money(ticket.tender)} dikurangi total ${money(ticket.total)}, kembalian ${money(view.change)}`}>
              <div className="kasir-eq-cell">
                <Banknote aria-hidden="true" />
                <strong data-testid="cash-tender">{money(ticket.tender)}</strong>
              </div>
              <span className="kasir-eq-op" aria-hidden="true">−</span>
              <div className="kasir-eq-cell">
                <ReceiptText aria-hidden="true" />
                <strong data-testid="cash-total">{money(ticket.total)}</strong>
              </div>
              <span className="kasir-eq-op" aria-hidden="true">=</span>
              <div className="kasir-eq-cell kasir-eq-target">
                <Coins aria-hidden="true" />
                <strong data-testid="cash-change">{money(view.change)}</strong>
              </div>
            </div>
          ) : (
            <div className="kasir-exact-row" aria-label={`Uang pas ${money(ticket.total)}`}>
              <div className="kasir-eq-cell">
                <Banknote aria-hidden="true" />
                <strong data-testid="cash-tender">{money(ticket.tender)}</strong>
              </div>
              <span className="kasir-eq-op" aria-hidden="true">=</span>
              <div className="kasir-eq-cell">
                <ReceiptText aria-hidden="true" />
                <strong data-testid="cash-total">{money(ticket.total)}</strong>
              </div>
              <span className="kasir-ok-badge" aria-hidden="true">
                <Check />
              </span>
            </div>
          )}
        </div>
      )}

      {isCardPay && (
        <div className="kasir-pay-stage">
          <div className="kasir-edc-row" aria-label="Mesin EDC">
            <div className="kasir-edc-bill">
              <ReceiptText aria-hidden="true" />
              <strong data-testid="card-total">{money(ticket.total)}</strong>
            </div>
            <ArrowRight className="kasir-edc-arrow" aria-hidden="true" />
            <div
              className="kasir-edc-lcd"
              aria-live="polite"
              aria-label={`Nominal EDC ${edcDisplay}`}
            >
              <CreditCard aria-hidden="true" />
              <strong data-empty={!edcHasValue}>
                {edcDisplay}
                <span className="kasir-edc-caret" aria-hidden="true" />
              </strong>
            </div>
          </div>
        </div>
      )}

      {phase === 'served' && (
        <div className="kasir-pay-stage">
          {isQrisServed ? (
            <div className="kasir-qris-visual" aria-label={`QRIS lunas ${money(ticket.total)}`}>
              <QrisGraphic />
              <ArrowRight className="kasir-edc-arrow" aria-hidden="true" />
              <strong className="kasir-done-amount">{money(ticket.total)}</strong>
              <span className="kasir-ok-badge" aria-hidden="true">
                <Check />
              </span>
            </div>
          ) : (
            <div className="kasir-qris-visual" aria-label={`Lunas ${money(ticket.total)}`}>
              <span className="kasir-method-icon" aria-hidden="true">
                <PayMethodIcon />
              </span>
              <strong className="kasir-done-amount">{money(ticket.total)}</strong>
              {ticket.paymentMethod === 'cash' && ticket.tender > ticket.total && (
                <span className="kasir-done-change">
                  <Coins aria-hidden="true" />
                  {money(ticket.tender - ticket.total)}
                </span>
              )}
              <span className="kasir-ok-badge" aria-hidden="true">
                <Check />
              </span>
            </div>
          )}
        </div>
      )}

      {phase === 'missed' && (
        <div className="kasir-pay-stage">
          <div className="kasir-qris-visual" aria-label={`Waktu habis ${money(ticket.total)}`}>
            <span className="kasir-err-badge" aria-hidden="true">
              <Clock3 />
            </span>
            <strong className="kasir-missed-amount">{money(ticket.total)}</strong>
            <span className="kasir-err-badge" aria-hidden="true">
              <X />
            </span>
          </div>
        </div>
      )}
    </section>
  );

  const controls = (
    <div
      key={`${view.customer}-${deckKey}`}
      className="kasir-controls kasir-deck-enter"
      lang="id"
      role="group"
      aria-label="Kontrol kasir"
      inert={paused}
      dir={mirrored ? 'rtl' : 'ltr'}
      data-deck-mode={deckKey}
    >
      {finished || result ? (
        <button
          type="button"
          className="kasir-advance amc-keycap-accent amc-key-press"
          aria-label={finished ? 'Main lagi' : view.customer === SHIFT_LENGTH ? 'Lihat hasil' : 'Pelanggan berikutnya'}
          onClick={() => {
            if (finished) {
              till.reset();
              setView(till.state);
              amcAudio.select();
            } else {
              press({ kind: 'next' });
            }
          }}
        >
          {finished ? <RotateCcw aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
        </button>
      ) : isScanning ? (
        <div className="kasir-shelf-grid" role="group" aria-label="Rak belanja">
          {GOODS.map((item, id) => (
            <button
              key={item.name}
              type="button"
              className="kasir-good-key amc-keycap amc-key-press"
              aria-label={`Pindai ${item.name}, ${money(item.price)}`}
              data-product-key={id}
              onClick={() => press({ kind: 'scan', product: id })}
            >
              <GoodsArt id={id} className="kasir-shelf-svg" />
              <small>{money(item.price)}</small>
            </button>
          ))}
        </div>
      ) : isExactCash ? (
        <button
          type="button"
          className="kasir-advance amc-keycap-accent amc-key-press"
          aria-label={`Terima tunai pas ${money(ticket.total)}`}
          onClick={() => press({ kind: 'submit' })}
        >
          <Banknote aria-hidden="true" />
          <span>{money(ticket.total)}</span>
          <Check aria-hidden="true" />
        </button>
      ) : isCashPay ? (
        <>
          <div className="kasir-cash-grid" role="group" aria-label="Laci uang kembalian">
            {DENOMINATIONS.map((value) => (
              <button
                key={value}
                type="button"
                className="kasir-cash-key amc-keycap amc-key-press"
                aria-label={`Tambah ${money(value)}`}
                onClick={() => press({ kind: 'cash', value })}
              >
                {value < 100 ? <Coins aria-hidden="true" /> : <Banknote aria-hidden="true" />}
                <b>{money(value).replace('.00', '')}</b>
              </button>
            ))}
          </div>
          <div className="kasir-cash-actions">
            <button
              type="button"
              className="amc-keycap amc-key-press"
              aria-label="Ulangi kembalian"
              disabled={view.change === 0}
              onClick={() => press({ kind: 'clear' })}
            >
              <RotateCcw aria-hidden="true" />
            </button>
            <button
              type="button"
              className="kasir-submit amc-keycap-accent amc-key-press"
              aria-label="Serahkan kembalian"
              onClick={() => press({ kind: 'submit' })}
            >
              <Check aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <div className="kasir-edc-pad" role="group" aria-label="Keypad mesin EDC">
          {(['1', '2', '3'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              className="kasir-edc-key amc-keycap amc-key-press"
              aria-label={`Angka ${digit}`}
              onClick={() => press({ kind: 'cardKey', key: digit })}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            className="kasir-edc-key kasir-edc-util amc-keycap amc-key-press"
            aria-label="Hapus satu angka"
            disabled={!edcHasValue}
            onClick={() => press({ kind: 'cardKey', key: 'back' })}
          >
            <Delete aria-hidden="true" />
          </button>

          {(['4', '5', '6'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              className="kasir-edc-key amc-keycap amc-key-press"
              aria-label={`Angka ${digit}`}
              onClick={() => press({ kind: 'cardKey', key: digit })}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            className="kasir-edc-key kasir-edc-util amc-keycap amc-key-press"
            aria-label="Hapus semua nominal"
            disabled={!edcHasValue}
            onClick={() => press({ kind: 'clear' })}
          >
            <RotateCcw aria-hidden="true" />
          </button>

          {(['7', '8', '9'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              className="kasir-edc-key amc-keycap amc-key-press"
              aria-label={`Angka ${digit}`}
              onClick={() => press({ kind: 'cardKey', key: digit })}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            className="kasir-edc-key kasir-edc-pay amc-keycap-accent amc-key-press"
            aria-label="Proses pembayaran kartu"
            disabled={!edcHasValue}
            onClick={() => press({ kind: 'submit' })}
          >
            <Check aria-hidden="true" />
          </button>

          <button
            type="button"
            className="kasir-edc-key kasir-edc-zero amc-keycap amc-key-press"
            aria-label="Angka 0"
            onClick={() => press({ kind: 'cardKey', key: '0' })}
          >
            0
          </button>
          <button
            type="button"
            className="kasir-edc-key amc-keycap amc-key-press"
            aria-label="Titik desimal"
            onClick={() => press({ kind: 'cardKey', key: '.' })}
          >
            .
          </button>
        </div>
      )}
    </div>
  );

  return renderModules({ status, screen, details, controls, compactControls });
};

export default CashierView;
