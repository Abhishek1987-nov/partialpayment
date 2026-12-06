import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';
import {getOutstandingBalance} from './balance';

// Order index + order status pages: shows "Pay remaining balance" on orders
// that still have an outstanding amount (partial / advance payment orders).
// Clicking it opens the modal in PayBalanceModal.jsx.
export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const [balance, setBalance] = useState(undefined);

  useEffect(() => {
    getOutstandingBalance(shopify.orderId)
      .then(setBalance)
      .catch((error) => {
        console.error('pay-balance:', error);
        setBalance(null);
      });
  }, []);

  if (!balance) return null;

  return <s-button>{shopify.i18n.translate('payRemaining')}</s-button>;
}
