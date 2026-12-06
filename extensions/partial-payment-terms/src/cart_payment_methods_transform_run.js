// @ts-check

/**
 * @typedef {import("../generated/api").CartPaymentMethodsTransformRunInput} CartPaymentMethodsTransformRunInput
 * @typedef {import("../generated/api").CartPaymentMethodsTransformRunResult} CartPaymentMethodsTransformRunResult
 * @typedef {import("../generated/api").Operation} Operation
 */

// Partial payment rules (config comes from the app's admin page, saved on the
// payment customization's metafield):
//  - cart subtotal below `threshold`  -> do nothing (normal payment, COD allowed)
//  - cart subtotal at/above threshold -> hide Cash on Delivery
//      and, if the shopper picked "partial" in the cart popup
//      (cart attribute _pcod_choice=partial), set payment terms with a
//      `percent`% deposit so checkout only charges the advance now.

/** @type {CartPaymentMethodsTransformRunResult} */
const NO_CHANGES = { operations: [] };

const COD_NAME = /cash\s*on\s*delivery|\bcod\b/i;

/**
 * @param {CartPaymentMethodsTransformRunInput} input
 * @returns {CartPaymentMethodsTransformRunResult}
 */
export function cartPaymentMethodsTransformRun(input) {
  /** @type {{enabled?: boolean, threshold?: number, percent?: number, balanceDue?: string}} */
  let config = {};
  try {
    config = JSON.parse(input?.paymentCustomization?.metafield?.value ?? "{}") || {};
  } catch (e) {
    return NO_CHANGES;
  }
  if (config.enabled === false) return NO_CHANGES;

  const threshold = Number(config.threshold);
  if (!Number.isFinite(threshold)) return NO_CHANGES; // not configured yet

  const subtotal = Number(input.cart.cost.subtotalAmount.amount);
  if (subtotal < threshold) return NO_CHANGES;

  /** @type {Operation[]} */
  const operations = input.paymentMethods
    .filter((m) => COD_NAME.test(m.name))
    .map((m) => ({ paymentMethodHide: { paymentMethodId: m.id } }));

  if (input.cart.choice?.value === "partial") {
    // Shopify accepts a deposit between 1 and 99 %
    const percentage = Math.min(99, Math.max(1, Math.round(Number(config.percent) || 20)));
    operations.push({
      paymentTermsSet: { paymentTerms: balanceTerms(config.balanceDue, percentage) },
    });
  }

  return { operations };
}

/**
 * When the remaining balance falls due. The customer can pay it earlier
 * from their account (Orders -> Pay remaining balance).
 * @param {string | undefined} balanceDue
 * @param {number} percentage
 */
function balanceTerms(balanceDue, percentage) {
  const deposit = { percentage };
  const days = Number(String(balanceDue || "").replace("net_", ""));
  if ([7, 15, 30, 45, 60, 90].includes(days)) {
    return { net: { dueInDays: days, deposit } };
  }
  return { event: { trigger: /** @type {const} */ ("FULFILLMENT_CREATED"), deposit } };
}
