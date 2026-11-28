import { cookies, boxes } from '../data/menu';

export type CartItem =
  | { uid: string; kind: 'box'; boxId: string; cookies: string[] }
  | { uid: string; kind: 'loose'; cookies: string[] };

const KEY = 'gb-cart-v1';
const byId = new Map(cookies.map((c) => [c.id, c]));
export const cookieById = (id: string) => byId.get(id)!;
export const boxById = (id: string) => boxes.find((b) => b.id === id);

export const priceOf = (ids: string[]) => ids.reduce((s, id) => s + (byId.get(id)?.price ?? 0), 0);
export const money = (n: number) => `$${n.toLocaleString('es-MX')}`;

let cart: CartItem[] = load();
const listeners = new Set<(c: CartItem[]) => void>();

function load(): CartItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as CartItem[]) : [];
    return parsed.filter((it) => it.cookies.every((id) => byId.has(id)));
  } catch {
    return [];
  }
}
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(cart));
  } catch {
    /* storage unavailable — cart still works for this visit */
  }
}
function emit() {
  persist();
  listeners.forEach((fn) => fn(cart));
}

export const getCart = () => cart;
export const subscribe = (fn: (c: CartItem[]) => void) => {
  listeners.add(fn);
  fn(cart);
  return () => listeners.delete(fn);
};
type NewItem = CartItem extends infer T ? (T extends CartItem ? Omit<T, 'uid'> : never) : never;
export function addItem(item: NewItem) {
  cart = [...cart, { ...item, uid: Math.random().toString(36).slice(2, 9) } as CartItem];
  emit();
}
export function removeItem(uid: string) {
  cart = cart.filter((i) => i.uid !== uid);
  emit();
}
export function clearCart() {
  cart = [];
  emit();
}
export const cartTotal = (c = cart) => c.reduce((s, i) => s + priceOf(i.cookies), 0);
export const cartCount = (c = cart) => c.reduce((s, i) => s + i.cookies.length, 0);

export function itemTitle(item: CartItem) {
  return item.kind === 'box' ? boxById(item.boxId)?.name ?? 'Caja' : 'Galletas sueltas';
}
/** "2× Nutella, 1× Ferrero" */
export function itemSummary(ids: string[]) {
  const counts = new Map<string, number>();
  ids.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
  return [...counts].map(([id, n]) => `${n}× ${cookieById(id).name}`).join(', ');
}
