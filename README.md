# Partial Payment Shopify App

A Shopify app that lets eligible customers pay an advance at checkout and settle the remaining order balance later. Store owners configure the minimum cart total, advance percentage, and when the balance is due from the app's embedded admin page.

## Features

- Offers shoppers a choice between paying an advance or the full amount from a cart popup.
- Applies the advance as Shopify payment terms through a Cart Payment Methods Transform Function.
- Hides Cash on Delivery (COD) at checkout when the cart total meets the configured threshold. Below the threshold, normal payment methods, including COD, remain available.
- Sets the remaining balance due on fulfillment or at a configured net term (7, 15, 30, 45, 60, or 90 days).
- Shows eligible orders and outstanding balances in the app, with actions to mark the advance received or the order fully paid.
- Adds a "Pay remaining balance" action to Shopify customer accounts for orders with an outstanding balance.

## Requirements

- Node.js `>=20.19 <22` or `>=22.12` and npm.
- Shopify CLI, a Shopify Partner account, and a development store.
- A store configured for the Shopify checkout and customer account extensions used by this app.

## Local Development

1. Install dependencies:

   ```sh
   npm install
   ```

2. Link this project to your Shopify app if it is not already linked:

   ```sh
   npm run config:link
   ```

3. Generate the Prisma client and apply database migrations:

   ```sh
   npm run setup
   ```

4. Start the Shopify development server:

   ```sh
   npm run dev
   ```

Use the URL provided by Shopify CLI to open and install the app on your development store. The CLI supplies the app's development environment and tunnel.

## Store Setup

1. Open **Apps > Partial Payment** in Shopify admin and enable partial payment.
2. Set the minimum cart total, advance percentage (1-99%), and balance due date, then save.
3. In **Online Store > Themes > Customize**, enable the **Partial COD popup** app embed for the active theme. The popup's labels, text, accent color, and express-checkout visibility can be edited in the theme editor.
4. Deploy the app extensions and enable the **Pay remaining balance** customer account extension in the store's customer account editor, if it is not already active.
5. In **Settings > Payments > Payment customizations**, make sure **Partial payment - advance deposit & hide COD** is enabled.

The cart popup cannot run when a shopper bypasses the cart. The theme embed hides express checkout buttons by default for this reason; this can be changed in the theme editor.

## How It Works

The popup saves the shopper's choice to the cart. At checkout, the payment Function reads the saved settings and cart total. If the total is below the threshold, it leaves payment methods unchanged. At or above the threshold, it hides COD; when the shopper selected partial payment, it also applies the configured percentage as the deposit and sets the balance terms.

Orders created from the partial-payment flow are tagged and store advance and balance details as order metafields. The app admin lists these orders so staff can track and update payment status. Customers can use their Shopify account order page to follow the payment link for an outstanding balance.

The optional setting to record an advance as a Shopify manual payment requires Shopify Plus. Without it, staff can still mark the advance as received in the app for tracking.

## Project Structure and Extension Types

| Path | Shopify extension type | Purpose |
| --- | --- | --- |
| `app/` | App | Embedded Shopify admin app, configuration, and webhook routes |
| `extensions/partial-cod-modal/` | `theme` | Theme app embed with the cart payment-choice popup |
| `extensions/partial-payment-terms/` | `function` | Cart payment methods transform that hides COD and applies deposit terms |
| `extensions/pay-balance/` | `ui_extension` | Customer account order action for paying an outstanding balance |
| `prisma/` | App storage | Database schema and migrations for app session storage |

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start local development with Shopify CLI |
| `npm run setup` | Generate Prisma client and apply migrations |
| `npm run build` | Build the app for production |
| `npm run typecheck` | Generate route types and run TypeScript checks |
| `npm run lint` | Run ESLint |
| `npm run deploy` | Deploy the app and its extensions through Shopify CLI |
| `npm test --workspace=partial-payment-terms` | Run the checkout Function tests |

## Deployment

Configure the production app URL, OAuth redirect URLs, database, and required environment variables for your hosting provider. Run the Prisma setup command as part of deployment, then build and deploy:

```sh
npm run setup
npm run build
npm run deploy
```

For hosting requirements and Shopify's deployment options, see the [Shopify app deployment guide](https://shopify.dev/docs/apps/launch/deployment). The included `Dockerfile` builds the app with Node.js 20 and runs the Prisma setup before starting the server.

## Troubleshooting

- **Checkout rules are not active:** Run `npm run dev` or `npm run deploy` so Shopify registers the `partial-payment-terms` Function, then reload the app and check the payment customization in Shopify admin.
- **The popup does not appear:** Confirm the theme app embed is enabled on the published theme and partial payment is enabled in the app settings. The popup requires the cart page.
- **Prisma reports missing session tables:** Run `npm run setup` against the configured database.

## Useful Links

- [Shopify app development](https://shopify.dev/docs/apps/getting-started)
- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli)
- [Shopify Functions](https://shopify.dev/docs/api/functions)
- [Customer account UI extensions](https://shopify.dev/docs/api/customer-account-ui-extensions)
- [Shopify app deployment](https://shopify.dev/docs/apps/launch/deployment)
