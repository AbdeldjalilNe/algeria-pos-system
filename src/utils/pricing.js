export function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizeRemise(discountType, discountValue) {
  const rawVal = Number(discountValue);
  if (!Number.isFinite(rawVal) || rawVal <= 0) {
    return { discountType: null, discountValue: 0 };
  }
  const type = discountType === 'PERCENT' || discountType === 'AMOUNT' ? discountType : null;
  if (!type) {
    return { discountType: null, discountValue: 0 };
  }
  const safeVal = type === 'PERCENT' ? Math.min(100, roundMoney(rawVal)) : roundMoney(rawVal);
  if (safeVal <= 0) return { discountType: null, discountValue: 0 };
  return { discountType: type, discountValue: safeVal };
}

export function hasProductRemise(product) {
  if (!product) return false;
  const base = Number(product.sellingPrice || 0);
  const val = Number(product.discountValue || 0);
  return base > 0 && val > 0 && (product.discountType === 'PERCENT' || product.discountType === 'AMOUNT');
}

export function getEffectiveSellingPrice(product) {
  const base = Math.max(0, roundMoney(Number(product?.sellingPrice || 0)));
  if (!hasProductRemise(product)) return base;
  const val = Number(product.discountValue || 0);
  const net =
    product.discountType === 'PERCENT'
      ? base * (1 - Math.min(100, val) / 100)
      : base - val;
  return Math.max(0, roundMoney(net));
}

export function formatRemiseBadge(product, currency = 'DA') {
  if (!hasProductRemise(product)) return '';
  const val = roundMoney(Number(product.discountValue || 0));
  return product.discountType === 'PERCENT' ? `-${val}%` : `-${val} ${currency}`;
}

