import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FC } from 'react';
import { ArrowRight, Banknote, Check, Clock3, Coins, ReceiptText, RotateCcw, Star, UsersRound } from 'lucide-react';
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
  const customerNo = String(view.customer).padStart(2, '0');
  const notice = view.feedback === 'item' ? 'Barang tidak sesuai · −2 detik' :
    view.feedback === 'change' ? 'Kembalian belum tepat · −3 detik' :
    paying ? 'Pilih pecahan uang, lalu serahkan.' :
    phase === 'ready' ? 'Ketuk barang pesanan untuk mulai.' : 'Ketuk barang sesuai pesanan.';

  const screen = (
    <section className="kasir-screen" lang="id" aria-label="Layar kasir" data-phase={phase}>
      <header className="kasir-hud">
        <span aria-label={'Pelanggan ' + view.customer + ' dari ' + SHIFT_LENGTH}>
          <UsersRound aria-hidden="true" />{customerNo}<small>/ {String(SHIFT_LENGTH).padStart(2, '0')}</small>
        </span>
        <span className="kasir-score" aria-label={'Skor ' + view.score}>
          <Star aria-hidden="true" />{String(view.score).padStart(4, '0')}
        </span>
        <span className={'kasir-timer' + (!paused && seconds <= 8 ? ' urgent' : '')} role="timer" aria-label={'Sisa waktu ' + seconds + ' detik'}>
          <Clock3 aria-hidden="true" />{seconds} dtk
        </span>
      </header>
      <div className="kasir-scene"><ShopScene customer={view.customer} seed={view.seed} result={result ? phase : null} /></div>
      {finished || result ? (
        <div className="kasir-result" role="status">
          {phase === 'missed' ? <Clock3 /> : finished ? <ReceiptText /> : <Check />}
          <h2>{finished ? 'Sif selesai!' : phase === 'served' ? 'Transaksi beres!' : 'Waktu habis'}</h2>
          {finished ? <p>{view.served} / {SHIFT_LENGTH} pelanggan terlayani · {view.score} poin</p> :
            <p>Kembalian yang tepat <strong>{money(ticket.tender - ticket.total)}</strong></p>}
        </div>
      ) : (
        <div className="kasir-receipt">
          <h2><ReceiptText aria-hidden="true" />Pesanan #{customerNo}</h2>
          <ul className="kasir-lines" aria-label="Daftar pesanan">
            {ticket.lines.map((line, i) => (
              <li key={line.product} className={view.scanned[i] === line.quantity ? 'done' : ''}>
                <GoodsIcon id={line.product} />
                <span>{GOODS[line.product].name}</span>
                <small>{money(GOODS[line.product].price)}</small>
                <b aria-label={view.scanned[i] + ' dari ' + line.quantity}>{view.scanned[i]}/{line.quantity}</b>
              </li>
            ))}
          </ul>
          <dl className="kasir-totals">
            <div><dt>Total belanja</dt><dd>{money(ticket.total)}</dd></div>
            <div><dt>Uang pelanggan</dt><dd>{money(ticket.tender)}</dd></div>
            {paying && <div><dt>Kembalian</dt><dd>{money(view.change)}</dd></div>}
          </dl>
          <p className={'kasir-notice' + (view.feedback ? ' error' : '')} role="status">{notice}</p>
        </div>
      )}
      {paused && <div className="kasir-paused" role="status">Permainan dijeda</div>}
    </section>
  );

  const key = 'amc-keycap amc-key-press';
  const primary = 'amc-keycap-accent amc-key-press kasir-primary';
  const controls = (
    <div className="kasir-controls" lang="id" role="group" aria-label="Kontrol kasir" inert={paused} dir={mirrored ? 'rtl' : 'ltr'}>
      {finished || result ? (
        <button type="button" className={primary} onClick={() => {
          if (finished) { till.reset(); setView(till.state); amcAudio.select(); }
          else press({ kind: 'next' });
        }}>
          {finished ? 'Buka sif baru' : view.customer === SHIFT_LENGTH ? 'Lihat rekap' : 'Pelanggan berikutnya'} <ArrowRight />
        </button>
      ) : (
        <>
          <div className="kasir-keys" role="group" aria-label={paying ? 'Laci uang' : 'Rak belanja'}>
            {paying ? DENOMINATIONS.map(value => (
              <button key={value} type="button" className={key + ' kasir-cash-key'} aria-label={'Tambah ' + money(value)} onClick={() => press({ kind: 'cash', value })}>
                {value < 100 ? <Coins /> : <Banknote />}<b>{money(value).replace('.00', '')}</b>
              </button>
            )) : GOODS.map((item, id) => (
              <button key={item.name} type="button" className={key + ' kasir-good-key'} aria-label={'Pindai ' + item.name} onClick={() => press({ kind: 'scan', product: id })}>
                <GoodsIcon id={id} /><span><b>{item.name}</b><small>{money(item.price)}</small></span>
              </button>
            ))}
          </div>
          {paying && <div className="kasir-cash-actions">
            <button type="button" className={key} disabled={view.change === 0} onClick={() => press({ kind: 'clear' })}><RotateCcw />Ulangi</button>
            <button type="button" className={primary} onClick={() => press({ kind: 'submit' })}>Serahkan <ArrowRight /></button>
          </div>}
        </>
      )}
    </div>
  );
  return renderModules(screen, controls);
};

export default CashierView;
