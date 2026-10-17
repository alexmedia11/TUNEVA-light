(() => {
  "use strict";

  /* =====================================================
     1. SETTINGS AND HELPERS
  ===================================================== */

  const settings = window.TUNEVA_SETTINGS;
  const STORAGE_KEY = "tuneva-request";

  if (!settings) {
    console.error("TUNEVA settings could not be loaded.");
    return;
  }

  const plans = settings.plans;

  const money = (amount) =>
    new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      maximumFractionDigits: 0
    }).format(amount);

  function createReference() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);

    const randomPart = Array.from(
      bytes,
      (byte) => byte.toString(16).padStart(2, "0")
    ).join("");

    // The reference does not contain the customer's plan.
    return `PAY${Date.now()}${randomPart}`;
  }

  function saveRequest(request) {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(request)
    );
  }

  function readRequest() {
    try {
      const request = JSON.parse(
        sessionStorage.getItem(STORAGE_KEY) || "null"
      );

      if (!request) return null;

      const validPlan = Object.prototype.hasOwnProperty.call(
        plans,
        request.plan
      );

      const validDetails = ["name", "email", "phone"].every(
        (field) =>
          typeof request[field] === "string" &&
          request[field].trim().length > 0
      );

      return validPlan && validDetails ? request : null;
    } catch {
      return null;
    }
  }

  /* =====================================================
     2. SIGNUP PAGE
     Stores a request in this browser tab.
     Does not create an account.
  ===================================================== */

  const signupForm = document.getElementById("signup-form");

  if (signupForm) {
    const previousRequest = readRequest();
    const formStatus = document.getElementById("form-status");

    if (previousRequest) {
      signupForm.elements.namedItem("name").value =
        previousRequest.name;

      signupForm.elements.namedItem("email").value =
        previousRequest.email;

      signupForm.elements.namedItem("phone").value =
        previousRequest.phone;

      signupForm.elements.namedItem("plan").value =
        previousRequest.plan;
    }

    const selectedPlan = new URLSearchParams(
      window.location.search
    ).get("plan");

    if (
      selectedPlan &&
      Object.prototype.hasOwnProperty.call(plans, selectedPlan)
    ) {
      signupForm.elements.namedItem("plan").value = selectedPlan;
    }

    signupForm.addEventListener("submit", (event) => {
      event.preventDefault();

      if (!signupForm.reportValidity()) return;

      const formData = new FormData(signupForm);

      const request = {
        name: String(formData.get("name") || "").trim(),
        email: String(formData.get("email") || "").trim(),
        phone: String(formData.get("phone") || "").trim(),
        plan: String(formData.get("plan") || "")
      };

      if (
        request.name.length < 2 ||
        !Object.prototype.hasOwnProperty.call(plans, request.plan)
      ) {
        formStatus.textContent =
          "Please enter your name and select a valid plan.";
        return;
      }

      /*
       * Preserve an existing payment attempt.
       * Editing signup must not erase a possibly paid reference.
       */
      if (previousRequest?.attempts?.length) {
        formStatus.textContent =
          "A payment was already started for this request. " +
          "Use the payment page to contact us before changing it.";

        window.location.href = "payment.html";
        return;
      }

      request.attempts = [];

      try {
        saveRequest(request);
        window.location.href = "payment.html";
      } catch {
        formStatus.textContent =
          "Your browser could not save these details. " +
          "Please allow browser storage and try again.";
      }
    });
  }

  /* =====================================================
     3. PAYMENT PAGE
  ===================================================== */

  const paymentContent =
    document.getElementById("payment-content");

  if (!paymentContent) return;

  const request = readRequest();
  const missing = document.getElementById("missing");

  if (!request) {
    missing.hidden = false;
    return;
  }

  paymentContent.hidden = false;

  const plan = plans[request.plan];

  const payButton = document.getElementById("pay-button");
  const paymentStatus =
    document.getElementById("payment-status");
  const messageBox =
    document.getElementById("request-message");
  const telegramLink =
    document.getElementById("telegram");

  const username = String(
    settings.telegramUsername || ""
  ).trim().replace(/^@/, "");

  const contactReady = /^[A-Za-z0-9_]{5,32}$/.test(username);
  const keyReady = Boolean(settings.squadPublicKey);

  let checkoutOpen = false;

  request.attempts = Array.isArray(request.attempts)
    ? request.attempts
    : [];

  document.getElementById("amount").textContent =
    money(plan.amount);

  document.getElementById("request-summary").textContent = [
    `Name: ${request.name}`,
    `Email: ${request.email}`,
    `Phone: ${request.phone}`,
    `Plan: ${plan.label}`
  ].join("\n");

  if (contactReady) {
    telegramLink.href = `https://t.me/${username}`;
    telegramLink.hidden = false;
  }

  function hasReportedCompletion() {
    return request.attempts.some(
      (attempt) => attempt.status === "reported-complete"
    );
  }

  function updateMessage() {
    const references = request.attempts.length
      ? request.attempts
          .map((attempt) => attempt.reference)
          .join(", ")
      : "No checkout started";

    const status = hasReportedCompletion()
      ? "Checkout reported completion; awaiting manual verification."
      : "Please check my payment status manually.";

    messageBox.value = [
      "Hello, please review my TUNEVA registration request.",
      "",
      `Name: ${request.name}`,
      `Email: ${request.email}`,
      `Phone: ${request.phone}`,
      `Plan: ${plan.label}`,
      `Expected amount: ${money(plan.amount)}`,
      `Payment reference(s): ${references}`,
      "",
      status
    ].join("\n");
  }

  function updateButton() {
    payButton.disabled =
      checkoutOpen ||
      !contactReady ||
      !keyReady ||
      hasReportedCompletion();

    payButton.textContent = hasReportedCompletion()
      ? "Awaiting manual confirmation"
      : checkoutOpen
        ? "Checkout is open…"
        : request.attempts.length
          ? "Try checkout again"
          : `Pay ${money(plan.amount)} with Squad`;
  }

  updateMessage();
  updateButton();

  if (!contactReady || !keyReady) {
    document.getElementById("payment-notice").textContent =
      "Checkout is not ready yet. The website owner must add " +
      "the payment key and Telegram username in js/settings.js.";
  } else if (hasReportedCompletion()) {
    paymentStatus.textContent =
      "Checkout previously reported completion. " +
      "Copy your request and contact us on Telegram.";
  } else if (request.attempts.length) {
    paymentStatus.textContent =
      "An earlier checkout was started. If you were debited, " +
      "contact us on Telegram before paying again.";
  }

  /* =====================================================
     4. OPEN SQUAD CHECKOUT
  ===================================================== */

  payButton.addEventListener("click", () => {
    if (
      checkoutOpen ||
      !contactReady ||
      !keyReady ||
      hasReportedCompletion()
    ) {
      return;
    }

    if (typeof window.squad !== "function") {
      paymentStatus.textContent =
        "Squad checkout did not load. Check your connection " +
        "and refresh this page.";
      return;
    }

    if (request.attempts.length) {
      const retry = window.confirm(
        "Only continue if the earlier payment was not completed " +
        "and you were not debited. If unsure, cancel and contact " +
        "us on Telegram. Start another checkout?"
      );

      if (!retry) return;
    }

    const attempt = {
      reference: createReference(),
      status: "started"
    };

    request.attempts.push(attempt);

    // Save the reference before opening any live checkout.
    try {
      saveRequest(request);
    } catch {
      request.attempts.pop();

      paymentStatus.textContent =
        "We could not save your payment reference. " +
        "Enable browser storage before continuing.";
      return;
    }

    checkoutOpen = true;
    updateMessage();
    updateButton();

    paymentStatus.textContent = "Opening Squad checkout…";

    try {
      const checkout = new window.squad({
        key: settings.squadPublicKey,

        email: request.email,
        customer_name: request.name,

        // Squad expects kobo: ₦9,000 becomes 900000.
        amount: Math.round(plan.amount * 100),
        currency_code: "NGN",

        transaction_ref: attempt.reference,

        // Only the phone number is added as metadata.
        // Do not add the plan name or referral URL here.
        metadata: {
          phone_number: request.phone
        },

        // Merchant bears the gateway charge.
        pass_charge: false,

        onLoad: () => {
          paymentStatus.textContent =
            "Complete your payment inside Squad checkout.";
        },

        onClose: () => {
          checkoutOpen = false;
          updateButton();

          if (!hasReportedCompletion()) {
            paymentStatus.textContent =
              "Checkout closed. If you were debited, copy your " +
              "request and contact us before trying again.";
          }
        },

        onSuccess: () => {
          checkoutOpen = false;

          /*
           * A browser callback is NOT proof of payment.
           * Only mark it as reported, never verified.
           */
          attempt.status = "reported-complete";

          let storageWarning = "";

          try {
            saveRequest(request);
          } catch {
            storageWarning =
              " Copy your reference now; browser storage failed.";
          }

          updateMessage();
          updateButton();

          paymentStatus.textContent =
            "Checkout reported completion. Copy your request " +
            "and open Telegram for manual confirmation." +
            storageWarning;
        }
      });

      checkout.setup();
      checkout.open();
    } catch {
      checkoutOpen = false;
      updateButton();

      paymentStatus.textContent =
        "Checkout could not open correctly. If you were debited, " +
        "contact us on Telegram before attempting payment again.";
    }
  });

  /* =====================================================
     5. COPY TELEGRAM CONFIRMATION MESSAGE
  ===================================================== */

  document.getElementById("copy-message").addEventListener(
    "click",
    async () => {
      const status = document.getElementById("copy-status");

      try {
        await navigator.clipboard.writeText(messageBox.value);

        status.textContent =
          "Copied. Open Telegram and paste the message into our chat.";
      } catch {
        messageBox.focus();
        messageBox.select();

        status.textContent =
          "The message is selected. Copy it manually, then " +
          "paste it into our Telegram chat.";
      }
    }
  );
})();