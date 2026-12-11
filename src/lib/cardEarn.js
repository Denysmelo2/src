// cardEarn — the user's own card inside a route's total (owner's tests,
// 21/11/2026, A2; handover docs/HANDOVER_CLAUDE_CODE_2026-11-21-testes-do-dono.md).
//
// Until now /compare showed one line, "+ ~£1.00 if you pay with a 1%
// card", fixed at 1% and out of the total (owner, 05/11/2026, option a).
// A user who saved a card now gets that card's earnings inside the total:
//   * the best card the user saved (user_cards.card_provider ->
//     platform.code), valued per £1 spent: 'pct' = rate / 100, 'avios' =
//     rate × £0.0092, 'points' = rate × card_point_value_gbp (src 0047);
//   * the card earns on the money that leaves the card: the full amount on
//     a cashback or points route; the price of the gift card on a gift-
//     card route; what is paid after the code on a student route;
//   * a JamDoughnut Pump Up paid by bank transfer (or points) leaves the
//     card out: nothing is paid by card;
//   * no saved card with a rate: nothing changes, the old line stays out
//     of the total.
//
// A card that earns Avios or points shows them as Avios or points, not £
// (handover docs/HANDOVER_CLAUDE_CODE_2026-12-11d-avios-do-cartao-e-bloco-estudante.md):
//   * the big number adds the card's Avios in the Avios route format,
//     "£23.50 + 85 Avios"; a route that already earns Avios adds them up,
//     "£15.00 + 425 Avios";
//   * the line below: "incl. 85 Avios from your Barclaycard Avios (≈ £0.78
//     when used on flights)"; points: "incl. 120 points from your Amex Gold
//     (≈ £0.60)";
//   * Avios and points are whole numbers, rounded down; their £ value
//     (Avios × £0.0092, points × card_point_value_gbp) stays in gbpReturn,
//     so the ranking is still by £;
//   * a cashback card ('pct') stays in £.
//
// Pure functions, no imports from '@/': tests/cardEarn.test.js runs them
// under plain Node.

export const GBP_PER_AVIOS = 0.0092;

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** £ earned per £1 spent with a platform card row, or 0. */
export function cardValuePerPound(card) {
  const rate = num(card?.card_earn_rate);
  if (rate <= 0) return 0;
  switch (String(card?.card_earn_unit || '').toLowerCase()) {
    case 'pct':
      return rate / 100;
    case 'avios':
      return rate * GBP_PER_AVIOS;
    case 'points': {
      const v = num(card?.card_point_value_gbp);
      return v > 0 ? rate * v : 0;
    }
    default:
      return 0;
  }
}

/**
 * The best card the user saved, or null.
 * userCards: user_cards rows ({card_provider}); platformCards: platform
 * rows of type 'card' ({code, name, card_earn_rate, card_earn_unit,
 * card_point_value_gbp}). A tie keeps the card saved first.
 */
export function bestUserCard(userCards, platformCards) {
  const byCode = new Map((platformCards || []).map((p) => [String(p.code || '').toLowerCase(), p]));
  let best = null;
  for (const uc of userCards || []) {
    const p = byCode.get(String(uc?.card_provider || '').toLowerCase());
    const perPound = cardValuePerPound(p);
    if (perPound > 0 && (!best || perPound > best.perPound)) {
      best = {
        code: p.code,
        name: p.name || p.code,
        rate: num(p.card_earn_rate),
        unit: String(p.card_earn_unit).toLowerCase(),
        perPound,
      };
    }
  }
  return best;
}

/** "1%", "1.5 Avios/£", "1 pt/£". */
export function cardRateText(card) {
  if (!card) return '';
  const r = Math.round(card.rate * 100) / 100;
  if (card.unit === 'pct') return `${r}%`;
  if (card.unit === 'avios') return `${r} Avios/£`;
  return `${r} pt/£`;
}

const giftPctOf = (layers) =>
  (layers || []).filter((l) => l?.kind === 'gift_card').reduce((s, l) => s + num(l.discountPct), 0);
const paidByBank = (pumpUp) => !!pumpUp && pumpUp.byCard === false;

/**
 * The £ that leaves the card on a /compare route item, or 0.
 * item: { source: 'auto', strategy } or { source: 'curated', curated: { live } }.
 */
export function cardSpend(item, amount) {
  const a = num(amount);
  if (a <= 0 || !item) return 0;
  if (item.source === 'curated') {
    const live = item.curated?.live;
    if (paidByBank(live?.pumpUp)) return 0;
    const gift = (live?.liveParts || [])
      .filter((p) => p.kind === 'gift_card')
      .reduce((s, p) => s + num(p.value), 0);
    return round2(a * (1 - Math.min(gift, 100) / 100));
  }
  const s = item.strategy;
  if (!s) return 0;
  if (paidByBank(s.pumpUp)) return 0;
  if (s.type === 'student') {
    const paid = num(s.paidAmount);
    const gift = giftPctOf((s.layers || []).filter((l) => l?.kind === 'gift_card'));
    return round2(paid * (1 - Math.min(gift, 100) / 100));
  }
  const gift = giftPctOf(s.layers);
  return round2(a * (1 - Math.min(gift, 100) / 100));
}

const isUnitCard = (card) => card?.unit === 'avios' || card?.unit === 'points';

/** "Avios" or "points" for a card that earns them, else null. */
export function cardUnitLabel(card) {
  if (card?.unit === 'avios') return 'Avios';
  if (card?.unit === 'points') return 'points';
  return null;
}

/** Whole Avios or points the card earns on `spend` (rounded down); 0 for a
 *  cashback card. */
export function cardUnits(spend, card) {
  if (!isUnitCard(card) || !(num(spend) > 0) || !(num(card.rate) > 0)) return 0;
  // The epsilon keeps 85.0000001 → 85 and 84.99999999 → 85 (float noise).
  return Math.max(0, Math.floor(num(spend) * card.rate + 1e-9));
}

/** What the card earns on a spend of `spend`, in £. Avios and points are
 *  valued as the whole number the card gives. */
export function cardGain(spend, card) {
  if (!card || !(num(spend) > 0)) return 0;
  if (isUnitCard(card)) {
    const unitValue = num(card.rate) > 0 ? card.perPound / card.rate : 0;
    return round2(cardUnits(spend, card) * unitValue);
  }
  return round2(num(spend) * card.perPound);
}

/** Add `extra` £ to every "£x" in a display ("£3.00–£10.00", "£5.00 + 600
 *  Avios"); a display with no £ ("600 Avios") gets " + £x". */
export function addToDisplay(display, extra) {
  const e = num(extra);
  if (e <= 0) return display;
  const s = String(display || '');
  if (/£\d/.test(s)) return s.replace(/£(\d+(?:\.\d+)?)/g, (_, v) => `£${(num(v) + e).toFixed(2)}`);
  return s ? `${s} + £${e.toFixed(2)}` : `£${e.toFixed(2)}`;
}

const fmtInt = (v) => Math.round(num(v)).toLocaleString('en-GB');

/** Add `units` Avios or points to a display: "£23.50" → "£23.50 + 85 Avios";
 *  a display that already has Avios adds them up ("£15.00 + 340 Avios" →
 *  "£15.00 + 425 Avios"); points of another programme are never added up. */
export function addUnitsToDisplay(display, units, label) {
  const u = Math.floor(num(units));
  if (u <= 0 || !label) return display;
  const s = String(display || '');
  if (label === 'Avios') {
    const re = /(\d[\d,]*)\s+Avios\b/;
    const m = s.match(re);
    if (m) return s.replace(re, `${fmtInt(num(m[1].replace(/,/g, '')) + u)} Avios`);
  }
  return s ? `${s} + ${fmtInt(u)} ${label}` : `${fmtInt(u)} ${label}`;
}

/**
 * A /compare route item with the user's card in its total:
 * { ...item, gbpReturn: base + card, gbpReturnDisplay, baseGbpReturn,
 *   cardGbp, cardName, cardUnits, cardUnitLabel }. gbpReturn always holds
 * the card's £ value (the ranking); the display shows Avios or points for
 * a card that earns them. Without a card, the item unchanged.
 */
export function withCard(item, amount, card) {
  if (!item || !card) return item;
  const spend = cardSpend(item, amount);
  const gbp = cardGain(spend, card);
  const label = cardUnitLabel(card);
  const units = label ? cardUnits(spend, card) : 0;
  const base = { ...item, baseGbpReturn: num(item.gbpReturn), cardName: card.name, cardUnits: units, cardUnitLabel: label };
  if (gbp <= 0) return { ...base, cardGbp: 0 };
  return {
    ...base,
    gbpReturn: round2(num(item.gbpReturn) + gbp),
    gbpReturnDisplay: label
      ? addUnitsToDisplay(item.gbpReturnDisplay, units, label)
      : addToDisplay(item.gbpReturnDisplay, gbp),
    cardGbp: gbp,
  };
}

/** "85 Avios from your Barclaycard Avios", "£1.00 from your Amex", or null.
 *  `gbpNote`: how the £ value of Avios or points is written after it. */
export function cardEarnText(item, { avios = 'when used on flights' } = {}) {
  if (!(item?.cardGbp > 0)) return null;
  const name = item.cardName || 'card';
  if (item.cardUnitLabel && item.cardUnits > 0) {
    const note = item.cardUnitLabel === 'Avios' && avios ? ` ${avios}` : '';
    return `${fmtInt(item.cardUnits)} ${item.cardUnitLabel} from your ${name} (≈ £${item.cardGbp.toFixed(2)}${note})`;
  }
  return `£${item.cardGbp.toFixed(2)} from your ${name}`;
}

/** "incl. £1.00 from your Chase UK Debit", "incl. 85 Avios from your
 *  Barclaycard Avios (≈ £0.78 when used on flights)", or null. */
export function cardInclLine(item) {
  const t = cardEarnText(item);
  return t ? `incl. ${t}` : null;
}
