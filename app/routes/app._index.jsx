import { useEffect } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  NAMESPACE,
  TAG_PARTIAL,
  TAG_ADVANCE_PENDING,
  TAG_ADVANCE_RECEIVED,
  BALANCE_DUE_OPTIONS,
  getSettings,
  saveSettings,
  syncPaymentCustomization,
} from "../partial-cod.server";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const { settings } = await getSettings(admin);
  // Make sure the checkout Function (deposit + hide COD) is switched on
  const checkout = await syncPaymentCustomization(admin, settings, { onlyIfMissing: true });

  const res = await admin.graphql(
    `#graphql
    query PartialCodOrders($query: String!) {
      orders(first: 50, query: $query, sortKey: CREATED_AT, reverse: true) {
        nodes {
          id
          name
          createdAt
          displayFinancialStatus
          displayFulfillmentStatus
          customer { displayName }
          totalPriceSet { shopMoney { amount currencyCode } }
          totalOutstandingSet { shopMoney { amount currencyCode } }
          advance: metafield(namespace: "${NAMESPACE}", key: "advance_amount") { value }
          balance: metafield(namespace: "${NAMESPACE}", key: "balance_amount") { value }
          status: metafield(namespace: "${NAMESPACE}", key: "advance_status") { value }
        }
      }
    }`,
    { variables: { query: `tag:${TAG_PARTIAL}` } },
  );
  const json = await res.json();
  return {
    settings,
    checkout,
    balanceDueOptions: BALANCE_DUE_OPTIONS,
    orders: json.data?.orders?.nodes || [],
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "settings") {
    const saved = await saveSettings(admin, {
      enabled: form.get("enabled") === "on" || form.get("enabled") === "1",
      threshold: form.get("threshold"),
      percent: form.get("percent"),
      recordAsShopifyPayment:
        form.get("recordAsShopifyPayment") === "on" ||
        form.get("recordAsShopifyPayment") === "1",
      balanceDue: form.get("balanceDue"),
    });
    const checkout = await syncPaymentCustomization(admin, saved);
    if (!checkout.ok) {
      return {
        ok: false,
        message: `Settings saved, but checkout rules could not be updated: ${checkout.error}`,
        settings: saved,
      };
    }
    return { ok: true, message: "Settings saved", settings: saved };
  }

  const id = String(form.get("orderId"));

  if (intent === "advance") {
    const { settings } = await getSettings(admin);
    const amount = String(form.get("amount"));
    const currencyCode = String(form.get("currency"));

    // Optional: record the advance as a real Shopify payment.
    // Shopify only allows a custom amount on Shopify Plus stores.
    if (settings.recordAsShopifyPayment) {
      const r = await admin.graphql(
        `#graphql
        mutation RecordAdvance($id: ID!, $amount: MoneyInput) {
          orderCreateManualPayment(id: $id, amount: $amount, paymentMethodName: "COD advance") {
            userErrors { message }
          }
        }`,
        { variables: { id, amount: { amount, currencyCode } } },
      );
      const j = await r.json();
      const err = j.errors?.[0]?.message || j.data?.orderCreateManualPayment?.userErrors?.[0]?.message;
      if (err) return { ok: false, message: `Shopify refused the payment: ${err}` };
    }

    await admin.graphql(
      `#graphql
      mutation AdvanceReceived($id: ID!, $mf: [MetafieldsSetInput!]!) {
        tagsRemove(id: $id, tags: ["${TAG_ADVANCE_PENDING}"]) { userErrors { message } }
        tagsAdd(id: $id, tags: ["${TAG_ADVANCE_RECEIVED}"]) { userErrors { message } }
        metafieldsSet(metafields: $mf) { userErrors { message } }
      }`,
      {
        variables: {
          id,
          mf: [{ ownerId: id, namespace: NAMESPACE, key: "advance_status", type: "single_line_text_field", value: "received" }],
        },
      },
    );
    return { ok: true, message: "Advance marked as received" };
  }

  if (intent === "paid") {
    const r = await admin.graphql(
      `#graphql
      mutation MarkPaid($input: OrderMarkAsPaidInput!) {
        orderMarkAsPaid(input: $input) { userErrors { message } }
      }`,
      { variables: { input: { id } } },
    );
    const j = await r.json();
    const err = j.data?.orderMarkAsPaid?.userErrors?.[0]?.message;
    if (err) return { ok: false, message: err };
    return { ok: true, message: "Order marked as fully paid" };
  }

  return { ok: false, message: "Unknown action" };
};

const money = (amount, currency) => {
  if (amount == null || amount === "") return "—";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(amount));
  } catch {
    return `${amount} ${currency}`;
  }
};

function OrderRow({ order }) {
  const fetcher = useFetcher();
  const busy = fetcher.state !== "idle";
  const cur = order.totalPriceSet.shopMoney.currencyCode;
  const status = order.status?.value || "pending";
  const fullyPaid = order.displayFinancialStatus === "PAID";

  return (
    <s-table-row>
      <s-table-cell>{order.name}</s-table-cell>
      <s-table-cell>{order.customer?.displayName || "—"}</s-table-cell>
      <s-table-cell>{money(order.totalPriceSet.shopMoney.amount, cur)}</s-table-cell>
      <s-table-cell>{money(order.advance?.value, cur)}</s-table-cell>
      <s-table-cell>{money(order.totalOutstandingSet?.shopMoney?.amount ?? order.balance?.value, cur)}</s-table-cell>
      <s-table-cell>
        <s-badge tone={status === "received" ? "success" : "warning"}>
          {status === "received" ? "Advance received" : "Advance pending"}
        </s-badge>
      </s-table-cell>
      <s-table-cell>{order.displayFinancialStatus.replaceAll("_", " ").toLowerCase()}</s-table-cell>
      <s-table-cell>
        <s-stack direction="inline" gap="small-200">
          {status !== "received" && !fullyPaid && (
            <fetcher.Form method="post">
              <input type="hidden" name="intent" value="advance" />
              <input type="hidden" name="orderId" value={order.id} />
              <input type="hidden" name="amount" value={order.advance?.value || "0"} />
              <input type="hidden" name="currency" value={cur} />
              <s-button type="submit" {...(busy ? { loading: true } : {})}>Advance received</s-button>
            </fetcher.Form>
          )}
          {!fullyPaid && (
            <fetcher.Form method="post">
              <input type="hidden" name="intent" value="paid" />
              <input type="hidden" name="orderId" value={order.id} />
              <s-button type="submit" variant="secondary" {...(busy ? { loading: true } : {})}>
                Mark fully paid
              </s-button>
            </fetcher.Form>
          )}
        </s-stack>
      </s-table-cell>
    </s-table-row>
  );
}

export default function Index() {
  const { settings, checkout, balanceDueOptions, orders } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const saving = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
    }
  }, [fetcher.data, shopify]);

  return (
    <s-page heading="COD & Partial Payment">
      {!checkout?.ok && (
        <s-banner tone="critical" heading="Checkout rules are not active">
          <s-paragraph>
            The checkout Function that charges the advance and hides Cash on Delivery could not be
            set up: {checkout?.error || "unknown error"}. Run “shopify app deploy” (or “shopify app dev”)
            so the “partial-payment-terms” function exists, then reload this page.
          </s-paragraph>
        </s-banner>
      )}
      {checkout?.ok && checkout.enabled === false && (
        <s-banner tone="warning" heading="Checkout rules are turned off">
          <s-paragraph>
            Settings → Payments → Payment customizations: turn on “Partial payment – advance deposit & hide COD”.
          </s-paragraph>
        </s-banner>
      )}
      <s-section heading="Settings">
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="settings" />
          <s-stack direction="block" gap="base">
            <s-checkbox name="enabled" value="1" label="Enable partial payment" details="Shows the payment-choice popup on cart checkout and applies the checkout rules below." {...(settings.enabled ? { checked: true } : {})} />
            <s-number-field
              name="threshold"
              label="Partial payment amount (cart total at or above)"
              details="At or above this amount: partial payment is offered and Cash on Delivery is hidden. Below it: normal payment, COD allowed."
              value={String(settings.threshold)}
              min="0"
              step="1"
            />
            <s-number-field name="percent" label="Advance percentage (%)" details="Charged online at checkout (1–99 %). The rest stays outstanding on the order." value={String(settings.percent)} min="1" max="99" step="1" />
            <s-select name="balanceDue" label="Remaining balance due" details="Customers can pay earlier from their account (Orders → Pay remaining balance)." value={settings.balanceDue}>
              {balanceDueOptions.map((o) => (
                <s-option key={o.value} value={o.value} {...(o.value === settings.balanceDue ? { selected: true } : {})}>
                  {o.label}
                </s-option>
              ))}
            </s-select>
            <s-checkbox
              name="recordAsShopifyPayment"
              value="1"
              label="Record the advance as a Shopify payment (Shopify Plus only)"
              details="On Basic/Shopify plans leave this off: the app only tracks the advance with tags and metafields."
              {...(settings.recordAsShopifyPayment ? { checked: true } : {})}
            />
            <s-button type="submit" variant="primary" {...(saving ? { loading: true } : {})}>Save</s-button>
          </s-stack>
        </fetcher.Form>
      </s-section>

      <s-section heading={`Partial COD orders (${orders.length})`}>
        {orders.length === 0 ? (
          <s-paragraph>No partial-COD orders yet.</s-paragraph>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header>Order</s-table-header>
              <s-table-header>Customer</s-table-header>
              <s-table-header>Total</s-table-header>
              <s-table-header>Advance</s-table-header>
              <s-table-header>Balance due</s-table-header>
              <s-table-header>Advance</s-table-header>
              <s-table-header>Payment</s-table-header>
              <s-table-header>Actions</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {orders.map((o) => (
                <OrderRow key={o.id} order={o} />
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      <s-section slot="aside" heading="Setup">
        <s-unordered-list>
          <s-list-item>Online Store → Themes → Customize → App embeds → turn on “Partial COD popup”.</s-list-item>
          <s-list-item>Settings → Payments: use a gateway that supports deferred payments (Bogus gateway for testing; Shopify Payments, PayPal, Adyen or Stripe live). Cash on Delivery stays available only for carts below the partial payment amount.</s-list-item>
          <s-list-item>Partial payment orders are charged the advance at checkout; the rest stays outstanding. Customers pay it from their account (Orders → Pay remaining balance), or you collect it from the order page.</s-list-item>
          <s-list-item>Orders where the customer picks partial payment get the tag “partial-cod”.</s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
