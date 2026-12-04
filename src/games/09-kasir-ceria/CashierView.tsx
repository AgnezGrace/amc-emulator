import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FC, type KeyboardEvent } from 'react';
import { ArrowRight, Banknote, Check, Clock3, Coins, ReceiptText, RotateCcw, ScanBarcode, Store, Sun } from 'lucide-react';
import type { AmcTouchViewProps } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import { DENOMINATIONS, GOODS, Register, money, SHIFT_LENGTH, type Command } from './register';
import { ShopScene } from './ShopScene';
import './cashier.css';

function GoodsIcon({ id }: { id: number }) {
  return <span className="kasir-good-icon" aria-hidden="true" style={{ backgroundPositionX: (id * 20) + '%' }} />;
}

function preserveButtonKeys(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
}

const CashierView: FC<AmcTouchViewProps> = ({
  initialSavedState, settingsOpen = false, editMode, onCloseSettings, bridgeRef,
}) => {
  const [till] = useState(() => new Register(initialSavedState));
  const [view, setView] = useState(till.state);
  const lastTick = useRef<number | null>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const paused = settingsOpen || editMode;
  const clockActive = !paused && (view.phase === 'scan' || view.phase === 'change');
  const syncTime = useCallback(() => {
    if (lastTick.current === null) return;
    const now = performance.now();
    till.tick(now - lastTick.current);
    lastTick.current = now;
  }, [till]);

  useLayoutEffect(() => {
    if (paused) resumeButton.current?.focus();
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
  }, [clockActive, paused, syncTime, till]);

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

  return (
    <div className="kasir-frame" lang="id" onKeyDown={preserveButtonKeys} onKeyUp={preserveButtonKeys}>
      <section className="kasir-game" aria-label="Kasir Ceria" data-phase={phase} inert={paused}>
        <header className="kasir-marquee">
          <div className="kasir-title"><span className="kasir-sun"><Sun size={25} strokeWidth={2.5} /></span><h1>Kasir Ceria</h1></div>
          <div className="kasir-score"><span>SKOR</span><strong>{String(view.score).padStart(4, '0')}</strong></div>
        </header>
        <div className="kasir-scene"><ShopScene customer={view.customer} seed={view.seed} result={result ? phase : null} /></div>

        <div className="kasir-paper">
          <div className="kasir-paper-head">
            <h2><ReceiptText size={16} aria-hidden="true" />{finished ? 'Rekap sif' : 'Pesanan #' + customerNo}</h2>
            {!finished && <span className={'kasir-timer' + (seconds <= 8 ? ' urgent' : '')} role="timer" aria-label={'Sisa waktu ' + seconds + ' detik'}><Clock3 size={13} />{seconds} dtk</span>}
          </div>
          {finished ? (
            <div className="kasir-shift-totals">
              <strong>{view.served}<small> / {SHIFT_LENGTH}</small></strong>
              <span>pelanggan terlayani</span>
            </div>
          ) : (
            <>
              <ul className="kasir-lines" aria-label="Daftar pesanan">
                {ticket.lines.map((line, i) => (
                  <li key={line.product} className={view.scanned[i] === line.quantity ? 'done' : ''}>
                    <GoodsIcon id={line.product} /><span>{GOODS[line.product].name}</span>
                    <small className="kasir-unit-price">{money(GOODS[line.product].price)}</small>
                    <b aria-label={view.scanned[i] + ' dari ' + line.quantity}>{view.scanned[i]}/{line.quantity}</b>
                  </li>
                ))}
              </ul>
              <div className="kasir-totals">
                <div><span>Total belanja</span><strong>{money(ticket.total)}</strong></div>
                <div><span>Uang pelanggan</span><strong>{money(ticket.tender)}</strong></div>
              </div>
            </>
          )}
        </div>

        <div className="kasir-deck" aria-label="Deck kasir">
          {result || finished ? (
            <div className="kasir-result">
              <span className="kasir-result-icon">{finished ? <Store /> : phase === 'served' ? <Check /> : <Clock3 />}</span>
              <h2>{finished ? 'Sif selesai!' : phase === 'served' ? 'Transaksi beres!' : 'Waktu habis'}</h2>
              <p>{finished ? 'Skor akhir ' + view.score + ' poin.' : 'Kembalian yang tepat ' + money(ticket.tender - ticket.total) + '.'}</p>
              <button type="button" className="kasir-primary" onClick={() => {
                if (finished) { till.reset(); setView(till.state); amcAudio.select(); }
                else press({ kind: 'next' });
              }}>{finished ? 'Buka sif baru' : view.customer === SHIFT_LENGTH ? 'Lihat rekap' : 'Pelanggan berikutnya'} <ArrowRight size={16} /></button>
            </div>
          ) : (
            <>
              <div className="kasir-deck-heading">
                <h2>{paying ? <Coins /> : <ScanBarcode />}{paying ? 'Laci uang' : 'Rak belanja'}</h2>
                <span>{paying ? 'Kembalian' : 'Pelanggan'} <b>{paying ? money(view.change) : customerNo + ' / ' + String(SHIFT_LENGTH).padStart(2, '0')}</b></span>
              </div>
              <p className={'kasir-notice' + (view.feedback ? ' error' : '')} role="status">{notice}</p>
              <div className={'kasir-keys' + (paying ? ' cash' : '')}>
                {paying ? DENOMINATIONS.map(value => (
                  <button key={value} type="button" className="kasir-cash-key" aria-label={'Tambah ' + money(value)} onClick={() => press({ kind: 'cash', value })}>
                    {value < 100 ? <Coins /> : <Banknote />}<b>{money(value).replace('.00', '')}</b>
                  </button>
                )) : GOODS.map((item, id) => (
                  <button key={id} type="button" className="kasir-good-key" aria-label={'Pindai ' + item.name} onClick={() => press({ kind: 'scan', product: id })}>
                    <GoodsIcon id={id} /><span><b>{item.name}</b><small>{money(item.price)}</small></span>
                  </button>
                ))}
              </div>
              {paying && <div className="kasir-cash-actions">
                <button type="button" className="kasir-clear" disabled={view.change === 0} onClick={() => press({ kind: 'clear' })}><RotateCcw size={14} /> Ulangi</button>
                <button type="button" className="kasir-primary" onClick={() => press({ kind: 'submit' })}>Serahkan <ArrowRight size={16} /></button>
              </div>}
            </>
          )}
        </div>
      </section>
      {paused && <div className="kasir-pause" role="dialog" aria-modal="true" aria-label="Jeda kasir">
        <div className="kasir-pause-card">
          <span className="kasir-result-icon"><Store /></span><h2>Kasir dijeda</h2>
          <p>Pindai barang sesuai jumlah pesanan. Kurangi uang pelanggan dengan total belanja, lalu pilih pecahan kembalian yang tepat.</p>
          <p>Layani 8 pelanggan dalam satu sif. Makin cepat transaksi selesai, makin besar skornya.</p>
          <button type="button" ref={resumeButton} className="kasir-primary" onClick={onCloseSettings}>Lanjut bermain <ArrowRight size={16} /></button>
        </div>
      </div>}
    </div>
  );
};

export default CashierView;
