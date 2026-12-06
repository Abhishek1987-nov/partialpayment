import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';
import {getOutstandingBalance} from './balance';

// Modal opened from the "Pay remaining balance" order action.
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

  const t = shopify.i18n.translate;

  if (balance === undefined) {
    return (
      <s-customer-account-action heading={t('heading')}>
        <s-spinner />
      </s-customer-account-action>
    );
  }

  if (!balance) {
    return (
      <s-customer-account-action heading={t('heading')}>
        <s-text>{t('nothingDue')}</s-text>
        <s-button slot="primary-action" onClick={() => shopify.close()}>
          {t('close')}
        </s-button>
      </s-customer-account-action>
    );
  }

  const amount = shopify.i18n.formatCurrency(balance.amount, {
    currency: balance.currencyCode,
  });

  return (
    <s-customer-account-action heading={t('heading')}>
      <s-stack direction="block" gap="base">
        <s-text>{t('summary', {order: balance.name, amount})}</s-text>
        <s-text color="subdued">{t('note')}</s-text>
      </s-stack>
      <s-button slot="primary-action" variant="primary" href={balance.url}>
        {t('payNow', {amount})}
      </s-button>
      <s-button slot="secondary-actions" onClick={() => shopify.close()}>
        {t('close')}
      </s-button>
    </s-customer-account-action>
  );
}
