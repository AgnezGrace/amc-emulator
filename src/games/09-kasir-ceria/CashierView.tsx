import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FC } from 'react';
import { ArrowRight, Banknote, Check, CircleCheck, Clock3, Coins, Pause, ReceiptText, RotateCcw, ScanBarcode, ShoppingBasket, Star, UsersRound } from 'lucide-react';
import type { AmcDeckViewProps } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import { DENOMINATIONS, GOODS, Register, money, SHIFT_LENGTH, type Command } from './register';
import { ShopScene } from './ShopScene';
import './cashier.css';

function GoodsIcon({ id }: { id: number }) {
  return <span className="kasir-good-icon" aria-hidden="true" style={{ backgroundPositionX: (id * 20) + '%' }} />;
}

const CashierView: FC<AmcDeckViewProps> = ({
  initialSavedState, paused, mirrored, renderModules, bridgeRef,
}) => {
  const [till] = useState(() => new Register(initialSavedState));
  const [view, setView] = useState(till.state);
  const lastTick = useRef<number | null>(null);
  const clockActive = !paused && (view.phase === 'scan' || view.phase === 'change');
  const syncTime = useCallback(() => {
    if (lastTick.current === null) return;
    const now = performance.now();
    till.tick(now - lastTick.current);
    lastTick.current = now;
  }, [till]);

  useLayoutEffect(() => {
    if (!clockActive) return;
    // Keep elapsed time in the till. Only repaint the receipt when its visible second changes.
    const updateClock = () => {
      syncTime();
      const next = till.state;
      setView(old => old.phase !== next.phase || Math.ceil(old.remainingMs / 1000) !== Math.ceil(next.remainingMs / 1000) ? next : old);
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

  useEffect(() => {
    bridgeRef.current = {
      serialize: () => { syncTime(); return till.serialize(); },
      deserialize: raw => {
        const ok = till.deserialize(raw);
        if (ok) {
          if (lastTick.current !== null) lastTick.current = performance.now();
          setView(till.state);
        }
        return ok;
      },
      reset: () => { till.reset(); setView(till.state); },
      getStatus: () => paused ? { score: till.state.score, state: 'paused' } : till.getStatus(),
    };
  }, [bridgeRef, paused, syncTime, till]);

  useEffect(() => {
    document.body.dataset.gameState = paused ? 'paused' : till.getStatus().state;
  }, [paused, till, view.phase]);

  function press(command: Command) {
    if (paused || document.hidden) return;
    syncTime();
    const previous = till.state;
    till.act(command);
    const current = till.state;
    if (current !== previous) {
      if (current.feedback || current.phase === 'missed') amcAudio.hit();
      else if (current.phase === 'served') amcAudio.score();
      else amcAudio.click();
    }
    setView(current);
  }

  const ticket = till.ticket;
  const { phase } = view;
  const finished = phase === 'finished';
  const result = phase === 'missed' || phase === 'served';
  const paying = phase === 'change';
  const seconds = Math.ceil(view.remainingMs / 1000);
  const feedback = view.feedback === 'item' ? 'Salah barang · −2 s' : view.feedback === 'change' ? 'Cek kembalian · −3 s' : '';
  const orderStatus = phase === 'served' ? 'Lunas' : phase === 'missed' ? 'Waktu habis' : paying ? 'Pesanan' : 'Pindai barang';
  const OrderIcon = phase === 'served' ? CircleCheck : phase === 'missed' ? Clock3 : ShoppingBasket;
  const change = result ? money(ticket.tender - ticket.total) : paying ? money(view.change) : '—';

  const status = (
    <header className="kasir-panel kasir-hud amc-module-slot" lang="id" aria-label="Status permainan">
      <span aria-label={'Pelanggan ' + view.customer + ' dari ' + SHIFT_LENGTH}>
        <UsersRound aria-hidden="true" />{view.customer}<small>/ {SHIFT_LENGTH}</small>
      </span>
      <span aria-label={'Skor ' + view.score}><Star aria-hidden="true" />{view.score}</span>
      <span role="timer" aria-label={'Sisa waktu ' + seconds + ' detik'} className={clockActive && seconds <= 8 ? 'urgent' : ''}>
        <Clock3 aria-hidden="true" />0:{String(seconds).padStart(2, '0')}
      </span>
    </header>
  );
  const screen = (
    <section className="kasir-screen" lang="id" aria-label="Layar kasir" data-phase={phase}>
      <ShopScene customer={view.customer} seed={view.seed} result={result ? phase : null} />
      {paused && <div className="kasir-paused" role="status"><Pause aria-hidden="true" />Jeda</div>}
    </section>
  );
  const details = finished ? (
    <section className="kasir-panel kasir-summary amc-module-slot" lang="id" aria-label="Hasil sif">
      <h2><ReceiptText aria-hidden="true" />Sif selesai</h2>
      <dl className="kasir-stats">
        <div><dt>Terlayani</dt><dd>{view.served} / {SHIFT_LENGTH}</dd></div>
        <div><dt>Terlewat</dt><dd>{SHIFT_LENGTH - view.served}</dd></div>
      </dl>
    </section>
  ) : (
    <>
      <section className="kasir-panel kasir-ticket amc-module-slot" lang="id" aria-label="Struk pesanan">
        <table>
          <thead><tr>
            <th scope="col"><span className="kasir-order-status" data-state={feedback ? 'error' : phase} role="status">
              <OrderIcon aria-hidden="true" />{feedback || orderStatus}
            </span></th>
            <th scope="col">Harga satuan</th>
            <th scope="col"><ScanBarcode aria-hidden="true" /><span className="sr-only">Dipindai</span></th>
          </tr></thead>
          <tbody>
            {ticket.lines.map((line, i) => {
              const item = GOODS[line.product];
              const count = view.scanned[i];
              return (
                <tr key={line.product}>
                  <th scope="row"><span><GoodsIcon id={line.product} />{item.name}</span></th>
                  <td>{money(item.price)}</td>
                  <td><span className="kasir-count" data-complete={count === line.quantity} aria-label={count + ' dari ' + line.quantity}>
                    {count === line.quantity && <Check aria-hidden="true" />}{count}/{line.quantity}
                  </span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <dl className="kasir-panel kasir-stats kasir-totals amc-module-slot" lang="id" aria-label="Pembayaran">
        <div><dt>Total</dt><dd>{money(ticket.total)}</dd></div>
        <div><dt>Dibayar</dt><dd>{money(ticket.tender)}</dd></div>
        <div><dt>Kembalian</dt><dd>{change}</dd></div>
      </dl>
    </>
  );

  const controls = (
    <div className="kasir-controls" lang="id" role="group" aria-label="Kontrol kasir" inert={paused} dir={mirrored ? 'rtl' : 'ltr'}>
      {finished || result ? (
        <button type="button" className="kasir-advance amc-key-press" onClick={() => {
          if (finished) { till.reset(); setView(till.state); amcAudio.select(); }
          else press({ kind: 'next' });
        }}>
          {finished ? 'Main lagi' : view.customer === SHIFT_LENGTH ? 'Hasil' : 'Lanjut'}
          {finished ? <RotateCcw aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
        </button>
      ) : (
        <>
          <div className="kasir-keys" role="group" aria-label={paying ? 'Laci uang' : 'Rak belanja'}>
            {paying ? DENOMINATIONS.map(value => (
              <button key={value} type="button" className="kasir-cash-key amc-key-press" aria-label={'Tambah ' + money(value)} onClick={() => press({ kind: 'cash', value })}>
                {value < 100 ? <Coins aria-hidden="true" /> : <Banknote aria-hidden="true" />}<b>{money(value).replace('.00', '')}</b>
              </button>
            )) : GOODS.map((item, id) => (
              <button key={item.name} type="button" className="kasir-good-key amc-key-press" aria-label={'Pindai ' + item.name + ', ' + money(item.price)} onClick={() => press({ kind: 'scan', product: id })}>
                <GoodsIcon id={id} /><span><b>{item.name}</b><small>{money(item.price)}</small></span>
              </button>
            ))}
          </div>
          {paying && <div className="kasir-cash-actions">
            <button type="button" className="amc-key-press" disabled={view.change === 0} onClick={() => press({ kind: 'clear' })}><RotateCcw aria-hidden="true" />Ulangi</button>
            <button type="button" className="amc-key-press kasir-submit" onClick={() => press({ kind: 'submit' })}>Serahkan <Check aria-hidden="true" /></button>
          </div>}
        </>
      )}
    </div>
  );
  return renderModules({ status, screen, details, controls, compactControls: result || finished });
};

export default CashierView;
