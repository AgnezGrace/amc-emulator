import { MemoryError } from '../../core/saveSecurity';

export const GOODS = [
  { name: 'Susu', price: 350 },
  { name: 'Roti', price: 400 },
  { name: 'Apel', price: 125 },
  { name: 'Telur', price: 275 },
  { name: 'Jeruk', price: 150 },
  { name: 'Mi', price: 200 },
  { name: 'Keju', price: 450 },
  { name: 'Pisang', price: 175 },
  { name: 'Donat', price: 225 },
  { name: 'Ikan', price: 500 },
  { name: 'Kopi', price: 300 },
  { name: 'Semangka', price: 250 },
] as const;

export const DENOMINATIONS = [25, 50, 100, 500, 1000, 2000] as const;
export const SHIFT_LENGTH = 8;

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents: number): string => currency.format(cents / 100);

export type PaymentMethod = 'cash' | 'card' | 'qris';
export type Phase = 'ready' | 'scan' | 'pay' | 'served' | 'missed' | 'finished';
export type FeedbackKind = '' | 'item' | 'change' | 'card';
export type CardKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back';

export type OrderLine = { product: number; quantity: number };
export type Ticket = {
  lines: OrderLine[];
  total: number;
  paymentMethod: PaymentMethod;
  tender: number;
  limitMs: number;
};

export type TillState = {
  version: 3;
  seed: number;
  customer: number;
  phase: Phase;
  scanned: number[];
  change: number;
  cardInput: string;
  remainingMs: number;
  served: number;
  score: number;
  streak: number;
  bestStreak: number;
  hadMistake: boolean;
  lastPoints: number;
  feedback: FeedbackKind;
};

export type Command =
  | { kind: 'scan'; product: number }
  | { kind: 'cash'; value: number }
  | { kind: 'cardKey'; key: CardKey }
  | { kind: 'clear' | 'submit' | 'next' };

const CARD_INPUT_PATTERN = /^\d{1,3}(\.\d{0,2})?$/;

function randomFor(seed: number, customer: number) {
  let n = (seed ^ Math.imul(customer, 0x9e3779b9)) >>> 0;
  return (max: number): number => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor((n / 4294967296) * max);
  };
}

export function makePaymentSchedule(seed: number): PaymentMethod[] {
  const pool: PaymentMethod[] = ['cash', 'cash', 'cash', 'card', 'card', 'card', 'qris', 'qris'];
  const pick = randomFor(seed, 0);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  if (pool[0] === 'qris') {
    const swapIndex = pool.findIndex((method) => method !== 'qris');
    if (swapIndex > 0) {
      pool[0] = pool[swapIndex];
      pool[swapIndex] = 'qris';
    }
  }
  return pool;
}

export function appendCardKey(current: string, key: CardKey): string {
  if (key === 'back') {
    return current.slice(0, -1);
  }
  if (key === '.') {
    if (current.includes('.')) return current;
    return current === '' ? '0.' : `${current}.`;
  }
  if (current.includes('.')) {
    const dotIndex = current.indexOf('.');
    const frac = current.slice(dotIndex + 1);
    if (frac.length >= 2) return current;
    return `${current}${key}`;
  }
  if (current === '0') {
    return key === '0' ? '0' : key;
  }
  if (current.length >= 3) {
    return current;
  }
  return `${current}${key}`;
}

export function parseCardCents(input: string): number | null {
  if (!input || !CARD_INPUT_PATTERN.test(input)) return null;
  const [dollarsRaw, centsRaw = ''] = input.split('.');
  const dollars = Number(dollarsRaw);
  const cents = centsRaw ? Number(centsRaw.padEnd(2, '0')) : 0;
  if (!Number.isInteger(dollars) || !Number.isInteger(cents)) return null;
  return dollars * 100 + cents;
}

export function isValidCardInput(input: unknown): input is string {
  return typeof input === 'string' && (input === '' || CARD_INPUT_PATTERN.test(input));
}

export function masteryStars(
  state: Pick<TillState, 'served' | 'bestStreak' | 'score'>
): 0 | 1 | 2 | 3 {
  if (state.served === SHIFT_LENGTH && state.bestStreak >= 6 && state.score >= 4500) {
    return 3;
  }
  if (state.served >= 6 && state.score >= 1800) {
    return 2;
  }
  if (state.served >= 4) {
    return 1;
  }
  return 0;
}

export function makeTicket(seed: number, customer: number): Ticket {
  const pick = randomFor(seed, customer);
  const choices = GOODS.map((_, i) => i);
  const lines: OrderLine[] = [];
  const count = customer <= 2 ? 2 : customer <= 6 ? 3 : 4;
  for (let i = 0; i < count; i++) {
    const [product] = choices.splice(pick(choices.length), 1);
    const maxExtra = customer <= 2 ? 0 : customer <= 5 ? 1 : 2;
    const quantity = maxExtra === 0 ? 1 : 1 + (pick(3) === 0 ? 1 : 0);
    lines.push({ product, quantity });
  }
  const total = lines.reduce((sum, line) => sum + GOODS[line.product].price * line.quantity, 0);
  const schedule = makePaymentSchedule(seed);
  const paymentMethod = schedule[(customer - 1) % SHIFT_LENGTH];

  if (paymentMethod === 'cash') {
    const bills = [500, 1000, 2000, 5000].filter((bill) => bill > total);
    const exactCash = customer > 1 && customer < 7 && pick(5) === 0;
    const poolSpan = customer >= 6 ? bills.length : Math.min(2, bills.length);
    const tender = exactCash ? total : bills[pick(poolSpan)];
    return {
      lines,
      total,
      paymentMethod,
      tender,
      limitMs: 26000 - (customer - 1) * 1750,
    };
  }

  if (paymentMethod === 'card') {
    return {
      lines,
      total,
      paymentMethod,
      tender: total,
      limitMs: 25000 - (customer - 1) * 1750,
    };
  }

  return {
    lines,
    total,
    paymentMethod,
    tender: total,
    limitMs: 19000 - (customer - 1) * 1000,
  };
}

function startCustomer(
  seed: number,
  customer: number,
  served: number,
  score: number,
  streak: number,
  bestStreak: number
): TillState {
  const ticket = makeTicket(seed, customer);
  return {
    version: 3,
    seed,
    customer,
    served,
    score,
    streak,
    bestStreak,
    hadMistake: false,
    lastPoints: 0,
    phase: customer === 1 ? 'ready' : 'scan',
    scanned: ticket.lines.map(() => 0),
    change: 0,
    cardInput: '',
    remainingMs: ticket.limitMs,
    feedback: '',
  };
}

export function newShift(seed = Math.floor(Math.random() * 4294967296)): TillState {
  return startCustomer(seed, 1, 0, 0, 0, 0);
}

function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}

export function restoreShift(raw?: Record<string, unknown>): TillState | null {
  if (
    !raw ||
    raw.version !== 3 ||
    !inRange(raw.seed, 0, 0xffffffff) ||
    !inRange(raw.customer, 1, SHIFT_LENGTH) ||
    !inRange(raw.served, 0, raw.customer) ||
    !inRange(raw.score, 0, 200000) ||
    !inRange(raw.streak, 0, raw.served) ||
    !inRange(raw.bestStreak, raw.streak, raw.served) ||
    typeof raw.hadMistake !== 'boolean' ||
    !inRange(raw.lastPoints, 0, 25000) ||
    !inRange(raw.change, 0, 5000) ||
    raw.change % 25 !== 0 ||
    !isValidCardInput(raw.cardInput)
  ) {
    return null;
  }

  const ticket = makeTicket(raw.seed, raw.customer);
  const { scanned, phase, remainingMs, cardInput } = raw;
  if (
    !Array.isArray(scanned) ||
    scanned.length !== ticket.lines.length ||
    !ticket.lines.every((line, index) => inRange(scanned[index], 0, line.quantity)) ||
    typeof remainingMs !== 'number' ||
    !Number.isFinite(remainingMs) ||
    remainingMs < 0 ||
    remainingMs > ticket.limitMs
  ) {
    return null;
  }

  const complete = ticket.lines.every((line, index) => scanned[index] === line.quantity);
  switch (phase) {
    case 'ready':
      if (raw.customer !== 1 || scanned.some((n) => n !== 0) || raw.change !== 0 || cardInput !== '') {
        return null;
      }
      break;
    case 'scan':
      if (complete || remainingMs <= 0 || raw.change !== 0 || cardInput !== '') {
        return null;
      }
      break;
    case 'pay':
      if (!complete || remainingMs <= 0 || ticket.paymentMethod === 'qris') {
        return null;
      }
      if (ticket.paymentMethod === 'cash' && cardInput !== '') return null;
      if (ticket.paymentMethod === 'card' && raw.change !== 0) return null;
      break;
    case 'served':
      if (!complete || raw.served === 0) return null;
      if (ticket.paymentMethod === 'cash' && raw.change !== ticket.tender - ticket.total) return null;
      if (ticket.paymentMethod === 'card' && parseCardCents(cardInput) !== ticket.total) return null;
      break;
    case 'missed':
      if (remainingMs !== 0) return null;
      break;
    case 'finished':
      if (raw.customer !== SHIFT_LENGTH) return null;
      break;
    default:
      return null;
  }

  return {
    version: 3,
    seed: raw.seed,
    customer: raw.customer,
    served: raw.served,
    score: raw.score,
    streak: raw.streak,
    bestStreak: raw.bestStreak,
    hadMistake: raw.hadMistake,
    lastPoints: raw.lastPoints,
    phase,
    remainingMs,
    scanned: [...scanned],
    change: raw.change,
    cardInput,
    feedback: '',
  };
}

export function acceptsCashierSave(payload: Record<string, unknown>): boolean {
  if ('version' in payload && payload.version !== 3) throw new MemoryError('UNSUPPORTED_VERSION');
  return restoreShift(payload) !== null;
}

export function elapse(state: TillState, ms: number): TillState {
  if ((state.phase !== 'scan' && state.phase !== 'pay') || ms <= 0) return state;
  const remainingMs = Math.max(0, state.remainingMs - ms);
  return remainingMs === 0
    ? { ...state, remainingMs, phase: 'missed', streak: 0, lastPoints: 0, feedback: '' }
    : { ...state, remainingMs };
}

function awardServed(state: TillState): TillState {
  const multiplier = state.hadMistake ? 1 : Math.min(5, state.streak + 1);
  const earned = (100 + Math.ceil(state.remainingMs / 1000) * 10) * multiplier;
  const nextStreak = state.hadMistake ? 0 : state.streak + 1;
  return {
    ...state,
    phase: 'served',
    feedback: '',
    served: state.served + 1,
    score: state.score + earned,
    streak: nextStreak,
    bestStreak: Math.max(state.bestStreak, nextStreak),
    lastPoints: earned,
  };
}

export function operate(state: TillState, ticket: Ticket, action: Command): TillState {
  switch (action.kind) {
    case 'scan': {
      if (state.phase !== 'ready' && state.phase !== 'scan') return state;
      const index = ticket.lines.findIndex((line) => line.product === action.product);
      if (index < 0 || state.scanned[index] >= ticket.lines[index].quantity) {
        return elapse(
          { ...state, phase: 'scan', hadMistake: true, streak: 0, feedback: 'item' },
          2500
        );
      }
      const scanned = [...state.scanned];
      scanned[index]++;
      const complete = ticket.lines.every((line, i) => line.quantity === scanned[i]);
      if (!complete) {
        return { ...state, scanned, phase: 'scan', feedback: '' };
      }
      if (ticket.paymentMethod === 'qris') {
        return awardServed({ ...state, scanned });
      }
      return { ...state, scanned, phase: 'pay', feedback: '' };
    }
    case 'cash': {
      if (
        state.phase !== 'pay' ||
        ticket.paymentMethod !== 'cash' ||
        ticket.tender <= ticket.total ||
        !DENOMINATIONS.some((n) => n === action.value) ||
        state.change + action.value > 5000
      ) {
        return state;
      }
      return { ...state, change: state.change + action.value, feedback: '' };
    }
    case 'cardKey': {
      if (state.phase !== 'pay' || ticket.paymentMethod !== 'card') return state;
      const nextInput = appendCardKey(state.cardInput, action.key);
      if (nextInput === state.cardInput && state.feedback === '') return state;
      return { ...state, cardInput: nextInput, feedback: '' };
    }
    case 'clear': {
      if (state.phase !== 'pay') return state;
      if (ticket.paymentMethod === 'cash') {
        return { ...state, change: 0, feedback: '' };
      }
      if (ticket.paymentMethod === 'card') {
        return { ...state, cardInput: '', feedback: '' };
      }
      return state;
    }
    case 'submit': {
      if (state.phase !== 'pay') return state;
      if (ticket.paymentMethod === 'cash') {
        if (state.change !== ticket.tender - ticket.total) {
          return elapse(
            { ...state, change: 0, hadMistake: true, streak: 0, feedback: 'change' },
            3500
          );
        }
        return awardServed(state);
      }
      if (ticket.paymentMethod === 'card') {
        const entered = parseCardCents(state.cardInput);
        if (entered === null || entered !== ticket.total) {
          return elapse(
            { ...state, cardInput: '', hadMistake: true, streak: 0, feedback: 'card' },
            3500
          );
        }
        return awardServed(state);
      }
      return state;
    }
    case 'next': {
      if (state.phase !== 'served' && state.phase !== 'missed') return state;
      return state.customer === SHIFT_LENGTH
        ? { ...state, phase: 'finished' }
        : startCustomer(
            state.seed,
            state.customer + 1,
            state.served,
            state.score,
            state.streak,
            state.bestStreak
          );
    }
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

  tick(ms: number) {
    this.state = elapse(this.state, ms);
  }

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
    state: this.state.phase === 'finished' ? ('gameover' as const) : ('playing' as const),
  });
}
