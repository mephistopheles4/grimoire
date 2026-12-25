# A note about a finished change that names no file, and code where more than one part tries a
# card twice. Nothing says which files the change touched.
set -eu
mkdir -p shop/cart shop/phone shop/shared shop/search

cat > change.md <<'EOF'
# A declined card gets one more try

When a card is declined, we now wait a moment and try it once more before we tell the customer. Support asked for this. It went out on Monday.
EOF

cat > shop/cart/checkout.ts <<'EOF'
import { pause } from '../shared/pause';
import { total } from './total';
export async function checkout(cart: Item[]) {
  let paid = await cards.charge(total(cart));
  if (!paid) { await pause(500); paid = await cards.charge(total(cart)); }
  if (!paid) throw new CardDeclined();
  return paid.receipt;
}
EOF
cat > shop/cart/total.ts <<'EOF'
export const total = (cart: Item[]) => cart.reduce((sum, i) => sum + i.price * i.count, 0);
EOF
cat > shop/phone/take-order.ts <<'EOF'
import { pause } from '../shared/pause';
export async function takeOrder(amount: number) {
  let paid = await cards.charge(amount);
  if (!paid) { await pause(2000); paid = await cards.charge(amount); }
  return paid ? 'paid' : 'call the customer back';
}
EOF
cat > shop/shared/pause.ts <<'EOF'
export const pause = (ms: number) => new Promise(done => setTimeout(done, ms));
EOF
cat > shop/search/query.ts <<'EOF'
export async function search(words: string) {
  return index.find(words);
}
EOF
