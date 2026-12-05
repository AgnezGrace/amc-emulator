import { lazy, Suspense } from 'react';
import type { AmcGameDefinition } from '../../types/amc';
import { Register, acceptsCashierSave } from './register';
import { drawMarket } from './ShopScene';

const CashierView = lazy(() => import('./CashierView'));

const cashierGame: AmcGameDefinition = {
  id: 'kasir-ceria',
  title: 'Kasir Ceria',
  order: 9,
  consoleModel: 'cashier-deck',
  legacyConsoleModels: ['touch-direct'],
  acceptsSave: acceptsCashierSave,
  playerModes: [1],
  Icon: ({ className }) => (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M12 39L19 24H41L51 39V49C51 51 49 52 47 52H14C12 52 11 50 11 48V41Z" fill="#A2B7F8" stroke="#354A74" strokeWidth="3" strokeLinejoin="round" />
      <rect x="18" y="10" width="23" height="16" rx="3" fill="#354A74" />
      <rect x="21" y="13" width="17" height="8" rx="1" fill="#BBEFF7" />
      <path d="M30 16H35M22 31H27M31 31H36M21 35H26M30 35H35M13 41H49" stroke="#354A74" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="25" y="45" width="12" height="2.5" rx="1" fill="#ECF5FF" />
    </svg>
  ),
  createEngine: ({ savedState }) => {
    const till = new Register(savedState);
    return {
      update(dt) { till.tick(dt * 1000); },
      renderMain(ctx, w, h) {
        const { seed, customer, phase } = till.state;
        drawMarket(ctx, w, h, { seed, customer, result: phase === 'served' || phase === 'missed' ? phase : null });
      },
      serialize: till.serialize, deserialize: till.deserialize, reset: till.reset, getStatus: till.getStatus,
    };
  },
  DeckView: props => (
    <Suspense fallback={props.renderModules({ screen: <span role="status">Memuat…</span>, controls: null })}>
      <CashierView {...props} />
    </Suspense>
  ),
};
export default cashierGame;
