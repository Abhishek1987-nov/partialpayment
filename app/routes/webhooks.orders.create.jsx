import { authenticate } from "../shopify.server";
import {
  NAMESPACE,
  TAG_PARTIAL,
  TAG_ADVANCE_PENDING,
  TAG_ADVANCE_RECEIVED,
  getSettings,
  splitAmount,
} from "../partial-cod.server";

// Fires for every new order. If the customer picked "Partial COD" in the
// cart modal, the order carries the hidden attribute _pcod_choice=partial.
// We recompute the advance on the FINAL order total (incl. shipping),
// tag the order and save advance / balance as order metafields.
export const action = async ({ request }) => {
  const { shop, topic, payload, admin } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  if (!admin) return new Response(); // app uninstalled / no session

  const attrs = Object.fromEntries(
    (payload.note_attributes || []).map((a) => [a.name, a.value]),
  );
  if (attrs._pcod_choice !== "partial") return new Response();

  const { settings } = await getSettings(admin);
  const total = Number(payload.total_price);

  // Shopify Plus deposit flow: the "partial-payment-terms" checkout Function
  // set payment terms with a deposit, so the advance was already charged at
  // checkout and the rest is outstanding. Use the real amounts.
  const outstanding = Number(payload.total_outstanding);
  const depositPaid =
    ["partially_paid", "paid"].includes(payload.financial_status) &&
    Number.isFinite(outstanding) &&
    outstanding < total;

  if (!depositPaid && (!settings.enabled || total < settings.threshold)) {
    return new Response();
  }

  const orderGid = payload.admin_graphql_api_id;
  const { advance, balance } = depositPaid
    ? {
        advance: (Math.round((total - outstanding) * 100) / 100).toFixed(2),
        balance: outstanding.toFixed(2),
      }
    : splitAmount(total, settings.percent);
  const advanceStatus = depositPaid ? "received" : "pending";

  const res = await admin.graphql(
    `#graphql
    mutation TagPartialCod($id: ID!, $tags: [String!]!, $metafields: [MetafieldsSetInput!]!) {
      tagsAdd(id: $id, tags: $tags) { userErrors { message } }
      metafieldsSet(metafields: $metafields) { userErrors { message } }
    }`,
    {
      variables: {
        id: orderGid,
        tags: [TAG_PARTIAL, depositPaid ? TAG_ADVANCE_RECEIVED : TAG_ADVANCE_PENDING],
        metafields: [
          { ownerId: orderGid, namespace: NAMESPACE, key: "advance_percent", type: "number_integer", value: String(settings.percent) },
          { ownerId: orderGid, namespace: NAMESPACE, key: "advance_amount", type: "number_decimal", value: advance },
          { ownerId: orderGid, namespace: NAMESPACE, key: "balance_amount", type: "number_decimal", value: balance },
          { ownerId: orderGid, namespace: NAMESPACE, key: "advance_status", type: "single_line_text_field", value: advanceStatus },
        ],
      },
    },
  );
  const json = await res.json();
  if (json.errors) console.error("Partial COD tagging failed", json.errors);

  return new Response();
};
