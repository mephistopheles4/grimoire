# A folder with three unrelated parts, and nothing that says which files the person means.
set -eu
mkdir -p shop/cart shop/search shop/admin

cat > shop/cart/checkout.ts <<'EOF'
import { total } from './total';
export async function checkout(cart: Item[]) {
  const paid = await cards.charge(total(cart));
  if (!paid) throw new CardDeclined();
  return paid.receipt;
}
EOF
cat > shop/cart/total.ts <<'EOF'
export const total = (cart: Item[]) => cart.reduce((sum, i) => sum + i.price * i.count, 0);
EOF
cat > shop/search/query.ts <<'EOF'
import { rank } from './rank';
export async function search(words: string) {
  return rank(await index.find(words), words);
}
EOF
cat > shop/search/rank.ts <<'EOF'
export const rank = (hits: Hit[], words: string) => hits.sort((a, b) => b.score(words) - a.score(words));
EOF
cat > shop/admin/restock.ts <<'EOF'
export async function restock(sku: string, count: number) {
  await db.update('stock', sku, { count });
}
EOF
