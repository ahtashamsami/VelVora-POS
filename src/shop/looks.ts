// "Looks": the shop builds styled looks from the live stock by itself.
// Pieces of one colour family (e.g. all the maroons) become one look, mixing
// categories where it can, so a customer sees the whole look and can buy any
// piece from it straight away.
import type { ShopProduct, ShopVariant } from './api.ts';

export interface LookItem {
  product: ShopProduct;
  color: string;
  /** In-stock variants of this product in this colour (one per size). */
  variants: ShopVariant[];
}

export interface Look {
  id: string;
  title: string;
  line: string;
  items: LookItem[];
}

const FAMILIES: Array<{ id: string; re: RegExp; title: string; line: string }> = [
  { id: 'wine', re: /maroon|mehroon|meroon|burgundy|wine/i, title: 'Velvet evening', line: 'Deep wine silk and lace for slow nights in.' },
  { id: 'noir', re: /black/i, title: 'After dark', line: 'Black satin, soft lace, nothing extra.' },
  { id: 'rouge', re: /red/i, title: 'Red letter night', line: 'A bold red for the evenings you remember.' },
  { id: 'blush', re: /pink|rose|peach/i, title: 'Blush morning', line: 'Soft pinks for slow, easy mornings.' },
  { id: 'ivory', re: /white|ivory|cream/i, title: 'Soft white', line: 'Ivory and cream, light as a Sunday.' },
  { id: 'blue', re: /blue|navy/i, title: 'Blue hour', line: 'Cool blues for calm, quiet evenings.' },
  { id: 'plum', re: /plum|purple|lilac|lavender/i, title: 'Plum wine', line: 'Dusky plum and purple, rich and easy.' },
  { id: 'green', re: /green|sage|mint/i, title: 'Garden calm', line: 'Sage and sea greens to unwind in.' },
  { id: 'skin', re: /skin|nude|beige/i, title: 'Second skin', line: 'Smooth shaping that disappears under clothes.' },
  { id: 'earth', re: /grey|gray|brown|coffee|mocha/i, title: 'Quiet neutrals', line: 'Greys and browns for everyday ease.' },
];

const CATEGORY_ORDER = ['Lingerie', 'Nighty', 'Sleepwear', 'Bra', 'Underwear', 'Pantie', 'Shapewear'];

/** Family of the main colour: "Red-Black" is a red piece with black trim. */
function familyOf(color: string) {
  const main = color.split(/\s*[-+/&]\s*/).find((part) => FAMILIES.some((f) => f.re.test(part)));
  return main ? FAMILIES.find((f) => f.re.test(main)) : undefined;
}

const MAX_LOOKS = 6;
const MAX_ITEMS = 3;

export function buildLooks(products: ShopProduct[]): Look[] {
  const buckets = new Map<string, LookItem[]>();
  for (const product of products) {
    const byColor = new Map<string, ShopVariant[]>();
    for (const v of product.variants) {
      if (!v.inStock) continue;
      byColor.set(v.color, [...(byColor.get(v.color) ?? []), v]);
    }
    const seenFamilies = new Set<string>();
    for (const [color, variants] of byColor) {
      const fam = familyOf(color);
      if (!fam || seenFamilies.has(fam.id)) continue;
      seenFamilies.add(fam.id);
      buckets.set(fam.id, [...(buckets.get(fam.id) ?? []), { product, color, variants }]);
    }
  }

  const rank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };

  const looks: Array<{ look: Look; size: number }> = [];
  for (const fam of FAMILIES) {
    const cands = buckets.get(fam.id);
    if (!cands || cands.length < 2) continue;
    // Prefer a mix of categories: one per category first, then fill up.
    const sorted = [...cands].sort((a, b) => rank(a.product.category) - rank(b.product.category) || b.product.price - a.product.price);
    const picked: LookItem[] = [];
    const cats = new Set<string>();
    for (const c of sorted) {
      if (picked.length >= MAX_ITEMS) break;
      if (!cats.has(c.product.category)) {
        picked.push(c);
        cats.add(c.product.category);
      }
    }
    for (const c of sorted) {
      if (picked.length >= MAX_ITEMS) break;
      if (!picked.includes(c)) picked.push(c);
    }
    looks.push({ look: { id: fam.id, title: fam.title, line: fam.line, items: picked }, size: cands.length });
  }

  // Biggest looks first, then keep the first few.
  return looks
    .sort((a, b) => b.size - a.size)
    .slice(0, MAX_LOOKS)
    .map((l) => l.look);
}
