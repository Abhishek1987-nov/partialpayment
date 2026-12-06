// Shared helper: reads the order's outstanding balance and the Shopify
// payment link for it from the Customer Account API.
const QUERY = `query PayBalanceOrder($id: ID!) {
  order(id: $id) {
    id
    name
    paymentInformation {
      paymentCollectionUrl
      totalOutstandingAmount { amount currencyCode }
    }
  }
}`;

/**
 * @param {string} orderId
 * @returns {Promise<null | {name: string, url: string, amount: number, currencyCode: string}>}
 */
export async function getOutstandingBalance(orderId) {
  const res = await fetch("shopify://customer-account/api/2026-10/graphql.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { id: orderId } }),
  });
  const json = await res.json();
  if (json.errors?.length) console.error("pay-balance: query failed", json.errors);

  const order = json.data?.order;
  const info = order?.paymentInformation;
  const amount = Number(info?.totalOutstandingAmount?.amount || 0);
  if (!info?.paymentCollectionUrl || !(amount > 0)) return null;

  return {
    name: order.name,
    url: info.paymentCollectionUrl,
    amount,
    currencyCode: info.totalOutstandingAmount.currencyCode,
  };
}
