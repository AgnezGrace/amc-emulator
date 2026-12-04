// Prices and change are stored as integer US cents. Every amount can be made with the till.
export const GOODS = [
  { name: 'Susu', price: 350 },
  { name: 'Roti', price: 400 },
  { name: 'Apel', price: 125 },
  { name: 'Telur', price: 275 },
  { name: 'Jeruk', price: 150 },
  { name: 'Mi', price: 200 },
] as const;
export const DENOMINATIONS = [25, 50, 100, 500, 1000, 2000] as const;
export const SHIFT_LENGTH = 8;

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents: number) => currency.format(cents / 100);

type Phase = 'ready' | 'scan' | 'change' | 'served' | 'missed' | 'finished';
type OrderLine = { product: number; quantity: number };
type Ticket = { lines: OrderLine[]; total: number; tender: number; limitMs: number };
export type TillState = {
  version: 1;
  seed: number;
  customer: number;
  phase: Phase;
  scanned: number[];
  change: number;
  remainingMs: number;
  served: number;
  score: number;
  feedback: '' | 'item' | 'change';
};
export type Command =
  | { kind: 'scan'; product: number }
  | { kind: 'cash'; value: number }
  | { kind: 'clear' | 'submit' | 'next' };

function randomFor(seed: number, customer: number) {
  let n = (seed ^ Math.imul(customer, 0x9e3779b9)) >>> 0;
  return (max: number): number => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor((n / 4294967296) * max);
  };
}

export function makeTicket(seed: number, customer: number): Ticket {
  const pick = randomFor(seed, customer);
  const choices = GOODS.map((_, i) => i);
  const lines: OrderLine[] = [];
  const count = customer < 4 ? 2 : 3;
  for (let i = 0; i < count; i++) {
    const [product] = choices.splice(pick(choices.length), 1);
    lines.push({ product, quantity: customer < 3 ? 1 : 1 + pick(2) });
  }
  const total = lines.reduce((sum, line) => sum + GOODS[line.product].price * line.quantity, 0);
  const bills = [500, 1000, 2000, 5000].filter((bill) => bill > total);
  const tender = customer > 1 && pick(6) === 0 ? total : bills[pick(Math.min(2, bills.length))];
  return { lines, total, tender, limitMs: 30000 - (customer - 1) * 1500 };
}

function startCustomer(seed: number, customer: number, served: number, score: number): TillState {
  const ticket = makeTicket(seed, customer);
  return {
    version: 1, seed, customer, served, score,
    phase: customer === 1 ? 'ready' : 'scan',
    scanned: ticket.lines.map(() => 0),
    change: 0, remainingMs: ticket.limitMs, feedback: '',
  };
}

export function newShift(seed = Math.floor(Math.random() * 4294967296)): TillState {
  return startCustomer(seed, 1, 0, 0);
}

function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}

export function restoreShift(raw?: Record<string, unknown>): TillState | null {
  if (!raw || raw.version !== 1 || !inRange(raw.seed, 0, 0xffffffff) ||
      !inRange(raw.customer, 1, SHIFT_LENGTH) || !inRange(raw.served, 0, raw.customer) ||
      !inRange(raw.score, 0, 100000) || !inRange(raw.change, 0, 5000) || raw.change % 25 !== 0) return null;
  const ticket = makeTicket(raw.seed, raw.customer);
  const { scanned, phase, remainingMs } = raw;
  if (!Array.isArray(scanned) || scanned.length !== ticket.lines.length ||
      !ticket.lines.every((line, index) => inRange(scanned[index], 0, line.quantity)) ||
      typeof remainingMs !== 'number' || !Number.isFinite(remainingMs) ||
      remainingMs < 0 || remainingMs > ticket.limitMs) return null;
  const complete = ticket.lines.every((line, index) => scanned[index] === line.quantity);
  switch (phase) {
    case 'ready':
      if (raw.customer !== 1 || scanned.some(n => n !== 0)) return null;
      break;
    case 'scan':
      if (complete || remainingMs <= 0) return null;
      break;
    case 'change':
      if (!complete || remainingMs <= 0) return null;
      break;
    case 'served':
      if (!complete || raw.served === 0 || raw.change !== ticket.tender - ticket.total) return null;
      break;
    case 'missed':
      if (remainingMs !== 0) return null;
      break;
    case 'finished':
      if (raw.customer !== SHIFT_LENGTH) return null;
      break;
    default: return null;
  }
  return { version: 1, seed: raw.seed, customer: raw.customer, served: raw.served, score: raw.score,
    phase, remainingMs, scanned: [...scanned], change: raw.change, feedback: '' };
}

export function elapse(state: TillState, ms: number): TillState {
  if ((state.phase !== 'scan' && state.phase !== 'change') || ms <= 0) return state;
  const remainingMs = Math.max(0, state.remainingMs - ms);
  return remainingMs === 0 ? { ...state, remainingMs, phase: 'missed', feedback: '' } : { ...state, remainingMs };
}

export function operate(state: TillState, ticket: Ticket, action: Command): TillState {
  switch (action.kind) {
    case 'scan': {
      if (state.phase !== 'ready' && state.phase !== 'scan') return state;
      const index = ticket.lines.findIndex(line => line.product === action.product);
      if (index < 0 || state.scanned[index] >= ticket.lines[index].quantity) {
        return elapse({ ...state, phase: 'scan', feedback: 'item' }, 2000);
      }
      const scanned = [...state.scanned];
      scanned[index]++;
      const complete = ticket.lines.every((line, i) => line.quantity === scanned[i]);
      return { ...state, scanned, phase: complete ? 'change' : 'scan', feedback: '' };
    }
    case 'cash':
      if (state.phase !== 'change' || !DENOMINATIONS.some(n => n === action.value) || state.change + action.value > 5000) return state;
      return { ...state, change: state.change + action.value, feedback: '' };
    case 'clear':
      return state.phase === 'change' ? { ...state, change: 0, feedback: '' } : state;
    case 'submit':
      if (state.phase !== 'change') return state;
      if (state.change !== ticket.tender - ticket.total) {
        return elapse({ ...state, change: 0, feedback: 'change' }, 3000);
      }
      return { ...state, phase: 'served', feedback: '', served: state.served + 1,
        score: state.score + 100 + Math.ceil(state.remainingMs / 1000) * 5 };
    case 'next':
      if (state.phase !== 'served' && state.phase !== 'missed') return state;
      return state.customer === SHIFT_LENGTH ? { ...state, phase: 'finished' } :
        startCustomer(state.seed, state.customer + 1, state.served, state.score);
  }
}

export class Register {
  state: TillState;
  ticket: Ticket;

  constructor(saved?: Record<string, unknown>) {
    this.state = restoreShift(saved) ?? newShift();
    this.ticket = makeTicket(this.state.seed, this.state.customer);
  }

  private replace(state: TillState) {
    this.state = state;
    this.ticket = makeTicket(state.seed, state.customer);
  }

  act(action: Command) {
    const next = operate(this.state, this.ticket, action);
    if (next.customer !== this.state.customer) this.replace(next);
    else this.state = next;
  }

  tick(ms: number) { this.state = elapse(this.state, ms); }
  reset = () => this.replace(newShift());
  serialize = () => ({ ...this.state, scanned: [...this.state.scanned] });
  deserialize = (raw: Record<string, unknown>) => {
    const restored = restoreShift(raw);
    if (!restored) return false;
    this.replace(restored);
    return true;
  };
  getStatus = () => ({
    score: this.state.score,
    state: this.state.phase === 'finished' ? 'gameover' as const : 'playing' as const,
  });
}
