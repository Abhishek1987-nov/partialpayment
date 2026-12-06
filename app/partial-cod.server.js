// Shared helpers for the Partial COD feature.
// Settings live in an app-data metafield on the AppInstallation so the
// theme app embed can read them in Liquid: app.metafields.partial_cod.settings

export const NAMESPACE = "partial_cod";
export const TAG_PARTIAL = "partial-cod";
export const TAG_ADVANCE_PENDING = "advance-pending";
export const TAG_ADVANCE_RECEIVED = "advance-received";

export const DEFAULT_SETTINGS = {
  enabled: true,
  threshold: 1000, // order total at/above which the modal appears
  percent: 20, // advance %
  recordAsShopifyPayment: false, // Shopify Plus only (orderCreateManualPayment amount)
  balanceDue: "fulfillment", // when the remaining balance falls due
};

export const BALANCE_DUE_OPTIONS = [
  { value: "fulfillment", label: "When the order is fulfilled" },
  { value: "net_7", label: "7 days after the order" },
  { value: "net_15", label: "15 days after the order" },
  { value: "net_30", label: "30 days after the order" },
];

export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  s.enabled = Boolean(s.enabled);
  s.threshold = Math.max(0, Number(s.threshold) || DEFAULT_SETTINGS.threshold);
  // Shopify deposits must be between 1 and 99 %
  s.percent = Math.min(99, Math.max(1, Number(s.percent) || DEFAULT_SETTINGS.percent));
  s.recordAsShopifyPayment = Boolean(s.recordAsShopifyPayment);
  if (!BALANCE_DUE_OPTIONS.some((o) => o.value === s.balanceDue)) {
    s.balanceDue = DEFAULT_SETTINGS.balanceDue;
  }
  return s;
}

export async function getSettings(admin) {
  const res = await admin.graphql(
    `#graphql
    query PartialCodSettings {
      currentAppInstallation {
        id
        metafield(namespace: "${NAMESPACE}", key: "settings") { jsonValue }
      }
    }`,
  );
  const json = await res.json();
  const inst = json.data.currentAppInstallation;
  return {
    installationId: inst.id,
    settings: normalizeSettings(inst.metafield?.jsonValue),
  };
}

export async function saveSettings(admin, settings) {
  const { installationId } = await getSettings(admin);
  const clean = normalizeSettings(settings);
  const res = await admin.graphql(
    `#graphql
    mutation SavePartialCodSettings($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message }
      }
    }`,
    {
      variables: {
        metafields: [
          {
            ownerId: installationId,
            namespace: NAMESPACE,
            key: "settings",
            type: "json",
            value: JSON.stringify(clean),
          },
        ],
      },
    },
  );
  const json = await res.json();
  const errors = json.data.metafieldsSet.userErrors;
  if (errors.length) throw new Error(errors.map((e) => e.message).join(", "));
  return clean;
}

export function splitAmount(total, percent) {
  const t = Number(total) || 0;
  const advance = Math.round(t * percent) / 100; // 2-dp
  const balance = Math.round((t - advance) * 100) / 100;
  return { advance: advance.toFixed(2), balance: balance.toFixed(2) };
}

// ---------------------------------------------------------------------------
// Payment customization (Shopify Function "partial-payment-terms")
// The function hides Cash on Delivery for carts at/above the threshold and,
// when the shopper chose partial payment, sets payment terms with a deposit
// so checkout charges only the advance (Shopify Plus). It reads its config
// from a metafield on the payment customization, kept in sync with settings.
// ---------------------------------------------------------------------------
export const FUNCTION_HANDLE = "partial-payment-terms";
const FUNCTION_CONFIG_NAMESPACE = "$app:partial-payment-terms";
const FUNCTION_CONFIG_KEY = "function-configuration";
const CUSTOMIZATION_TITLE = "Partial payment – advance deposit & hide COD";

function functionConfig(settings) {
  const { enabled, threshold, percent, balanceDue } = normalizeSettings(settings);
  return JSON.stringify({ enabled, threshold, percent, balanceDue });
}

async function findCustomization(admin) {
  const res = await admin.graphql(
    `#graphql
    query PartialPaymentCustomizations {
      paymentCustomizations(first: 50) {
        nodes { id title enabled }
      }
    }`,
  );
  const json = await res.json();
  if (json.errors) throw new Error(json.errors.map((e) => e.message).join(", "));
  return (json.data.paymentCustomizations?.nodes || []).find(
    (n) => n.title === CUSTOMIZATION_TITLE,
  );
}

/**
 * Creates the payment customization on first use and pushes the current
 * settings into its config metafield. With { onlyIfMissing: true } an
 * existing customization is left untouched. Never throws: returns
 * { ok, id, enabled, error }.
 */
export async function syncPaymentCustomization(admin, settings, { onlyIfMissing = false } = {}) {
  try {
    const metafield = {
      namespace: FUNCTION_CONFIG_NAMESPACE,
      key: FUNCTION_CONFIG_KEY,
      type: "json",
      value: functionConfig(settings),
    };
    const existing = await findCustomization(admin);
    if (existing && onlyIfMissing) {
      return { ok: true, id: existing.id, enabled: existing.enabled };
    }

    if (!existing) {
      const res = await admin.graphql(
        `#graphql
        mutation CreatePartialPaymentCustomization($input: PaymentCustomizationInput!) {
          paymentCustomizationCreate(paymentCustomization: $input) {
            paymentCustomization { id enabled }
            userErrors { field message }
          }
        }`,
        {
          variables: {
            input: {
              functionHandle: FUNCTION_HANDLE,
              title: CUSTOMIZATION_TITLE,
              enabled: true,
              metafields: [metafield],
            },
          },
        },
      );
      const json = await res.json();
      const err =
        json.errors?.[0]?.message ||
        json.data?.paymentCustomizationCreate?.userErrors?.[0]?.message;
      if (err) return { ok: false, error: err };
      const pc = json.data.paymentCustomizationCreate.paymentCustomization;
      return { ok: true, id: pc.id, enabled: pc.enabled };
    }

    const res = await admin.graphql(
      `#graphql
      mutation UpdatePartialPaymentConfig($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { message } }
      }`,
      { variables: { metafields: [{ ...metafield, ownerId: existing.id }] } },
    );
    const json = await res.json();
    const err =
      json.errors?.[0]?.message || json.data?.metafieldsSet?.userErrors?.[0]?.message;
    if (err) return { ok: false, id: existing.id, enabled: existing.enabled, error: err };
    return { ok: true, id: existing.id, enabled: existing.enabled };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
