/* Partial payment popup — intercepts cart checkout for carts at/above the
   partial payment amount, asks Partial (advance %) vs Full payment, saves the
   choice as cart attributes, then sends the customer to checkout. The checkout
   Function reads _pcod_choice: it hides COD and charges only the advance. */
(function () {
  if (window.__pcodLoaded) return;
  window.__pcodLoaded = true;

  var cfgEl = document.getElementById("pcod-config");
  if (!cfgEl) return;
  var cfg;
  try { cfg = JSON.parse(cfgEl.textContent); } catch (e) { return; }

  var r = cfg.remote || {};
  var S = {
    enabled: r.enabled !== false,
    threshold: Number(r.threshold) || 1000,
    percent: Number(r.percent) || 20,
  };
  if (!S.enabled) return;

  var ROOT = (window.Shopify && Shopify.routes && Shopify.routes.root) || "/";
  var bypass = false;

  var CHECKOUT_SELECTOR = [
    'button[name="checkout"]',
    'input[name="checkout"]',
    'a[href$="/checkout"]',
    'a[href*="/checkout?"]',
    "#CartDrawer-Checkout",
    "[data-pcod-checkout]",
  ].join(",");

  function fmt(minor, currency) {
    try {
      return new Intl.NumberFormat(document.documentElement.lang || undefined, {
        style: "currency",
        currency: currency || cfg.currency || "INR",
      }).format(minor / 100);
    } catch (e) {
      return (minor / 100).toFixed(2);
    }
  }

  function fill(str, vars) {
    return String(str || "").replace(/\{(\w+)\}/g, function (_, k) {
      return vars[k] != null ? vars[k] : "";
    });
  }

  function getCart() {
    return fetch(ROOT + "cart.js", { headers: { Accept: "application/json" }, credentials: "same-origin" })
      .then(function (res) { return res.json(); });
  }

  function setAttributes(attrs) {
    return fetch(ROOT + "cart/update.js", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ attributes: attrs }),
    });
  }

  function goCheckout() {
    bypass = true;
    window.location.href = ROOT + "checkout";
  }

  var CLEAR = {
    _pcod_choice: "",
    "Payment option": "",
    "Advance amount (est.)": "",
    "Balance on delivery (est.)": "",
    "Balance due later (est.)": "",
  };

  function handle(e) {
    if (bypass) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    getCart()
      .then(function (cart) {
        if (!cart || !cart.item_count) return goCheckout();
        // Same amount the checkout Function compares (items subtotal, before
        // order-level discounts and shipping)
        var subtotal = cart.items_subtotal_price != null ? cart.items_subtotal_price : cart.total_price;
        if (subtotal / 100 < S.threshold) {
          return setAttributes(CLEAR).then(goCheckout);
        }
        openModal(cart);
      })
      .catch(goCheckout); // never block checkout because of the app
  }

  // Capture phase so we run before the theme's own handlers
  document.addEventListener(
    "click",
    function (e) {
      var el = e.target.closest && e.target.closest(CHECKOUT_SELECTOR);
      if (el) handle(e);
    },
    true
  );
  document.addEventListener(
    "submit",
    function (e) {
      var form = e.target;
      var action = (form.getAttribute("action") || "").toLowerCase();
      var sub = e.submitter;
      if (action.indexOf("/checkout") !== -1 || (sub && sub.name === "checkout")) handle(e);
    },
    true
  );

  function openModal(cart) {
    var total = cart.total_price;
    var advance = Math.round((total * S.percent) / 100);
    var balance = total - advance;
    var cur = cart.currency;
    var vars = {
      percent: S.percent,
      advance: fmt(advance, cur),
      balance: fmt(balance, cur),
      total: fmt(total, cur),
    };

    var overlay = document.createElement("div");
    overlay.className = "pcod-overlay";
    overlay.style.setProperty("--pcod-accent", cfg.accent || "#111");
    overlay.innerHTML =
      '<div class="pcod-modal" role="dialog" aria-modal="true" aria-labelledby="pcod-title">' +
      '<button type="button" class="pcod-close" aria-label="Close">&times;</button>' +
      '<h2 class="pcod-title" id="pcod-title"></h2>' +
      '<p class="pcod-sub"></p>' +
      '<label class="pcod-opt is-active"><input type="radio" name="pcod" value="partial" checked>' +
      "<div><strong data-k=\"pl\"></strong><span data-k=\"pn\"></span></div></label>" +
      '<label class="pcod-opt"><input type="radio" name="pcod" value="full">' +
      "<div><strong data-k=\"fl\"></strong><span data-k=\"fn\"></span></div></label>" +
      '<button type="button" class="pcod-btn"></button>' +
      '<p class="pcod-foot">Shipping is added at checkout; the final advance is calculated on the order total. Cash on Delivery is not available for this order.</p>' +
      "</div>";

    // textContent everywhere → no HTML injection from settings
    overlay.querySelector(".pcod-title").textContent = cfg.title || "Choose how you want to pay";
    overlay.querySelector(".pcod-sub").textContent = "Order total: " + vars.total;
    overlay.querySelector('[data-k="pl"]').textContent = fill(cfg.partialLabel || "Pay {percent}% advance", vars);
    overlay.querySelector('[data-k="pn"]').textContent = fill(cfg.partialNote || "Pay {advance} now online, {balance} later.", vars);
    overlay.querySelector('[data-k="fl"]').textContent = fill(cfg.fullLabel || "Pay full amount now", vars);
    overlay.querySelector('[data-k="fn"]').textContent = fill(cfg.fullNote || "Pay {total} online at checkout.", vars);
    var btn = overlay.querySelector(".pcod-btn");
    btn.textContent = cfg.button || "Continue to checkout";

    var opts = overlay.querySelectorAll(".pcod-opt");
    opts.forEach(function (opt) {
      opt.querySelector("input").addEventListener("change", function () {
        opts.forEach(function (o) { o.classList.toggle("is-active", o.querySelector("input").checked); });
      });
    });

    function close() {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      document.documentElement.style.overflow = "";
    }
    function onKey(ev) { if (ev.key === "Escape") close(); }

    overlay.querySelector(".pcod-close").addEventListener("click", close);
    overlay.addEventListener("click", function (ev) { if (ev.target === overlay) close(); });
    document.addEventListener("keydown", onKey);

    btn.addEventListener("click", function () {
      var choice = overlay.querySelector('input[name="pcod"]:checked').value;
      btn.disabled = true;
      btn.textContent = "Please wait…";

      var attrs =
        choice === "partial"
          ? {
              _pcod_choice: "partial",
              "Payment option": "Partial payment (" + S.percent + "% advance)",
              "Advance amount (est.)": vars.advance,
              "Balance due later (est.)": vars.balance,
            }
          : Object.assign({}, CLEAR, {
              _pcod_choice: "full",
              "Payment option": "Full payment online",
            });

      setAttributes(attrs).then(goCheckout).catch(goCheckout);
    });

    document.body.appendChild(overlay);
    document.documentElement.style.overflow = "hidden";
    btn.focus();
  }
})();
