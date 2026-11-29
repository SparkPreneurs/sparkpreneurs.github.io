const endpoint = 'https://script.google.com/macros/s/AKfycbxKXAVsu9JOKM-6U-P5o-15dm4QAjKIFuN1eLdBg5fSx4lvnU7TJ-vxoNI5qFHdnnnmhQ/exec';
const programCode = 'winter_2027_confident_young_voices';
const checkoutEnabled = false;
const form = document.querySelector('[data-voices-form]');
const status = document.querySelector('[data-voices-status]');
const button = form.querySelector('button[type="submit"]');
const money = (cents) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const subtotal = today <= '2026-12-30' ? 36500 : 39500;
const total = subtotal + Math.round(subtotal * 0.13);
document.querySelector('[data-voices-price]').textContent = `${money(subtotal)} + ${money(total - subtotal)} HST`;
document.querySelector('[data-voices-total]').textContent = `${money(total)} total`;
async function post(data) {
  const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...data, programCode }) });
  if (!response.ok) throw new Error('Unable to reach the registration service. Please try again.');
  return response.json();
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!checkoutEnabled) return;
  if (!form.reportValidity()) return;
  const fields = new FormData(form);
  button.disabled = true; status.textContent = 'Preparing secure payment…';
  const returnUrl = location.hostname === 'localhost' && location.port === '8765' ? 'http://localhost:8765/programs/confident-young-voices/' : 'https://sparkpreneurs.ca/programs/confident-young-voices/';
  try {
    const result = await post({ action: 'createCheckoutSession', selectedItemCodes: [fields.get('itemCode')], studentName: fields.get('studentName'), studentGrade: fields.get('studentGrade'), parentName: fields.get('parentName'), parentEmail: fields.get('parentEmail'), phone: fields.get('phone'), displayedAmountCents: total, successUrl: returnUrl, cancelUrl: `${returnUrl}?checkout=cancelled` });
    if (!result.success) throw new Error(result.error || 'Unable to start checkout.');
    const url = new URL(result.checkoutUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Invalid payment address.');
    location.assign(url.href);
  } catch (error) { status.textContent = error.message || 'Unable to start checkout. Please try again.'; button.disabled = !checkoutEnabled; }
});
const params = new URLSearchParams(location.search);
if (params.get('checkout') === 'cancelled') status.textContent = 'Checkout was cancelled. You can try again when you are ready.';
const sessionId = params.get('session_id');
if (sessionId) {
  status.textContent = 'Checking your payment…'; button.disabled = true;
  post({ action: 'verifyCheckoutSession', stripeSessionId: sessionId }).then((result) => {
    status.textContent = result.success && result.paymentStatus === 'paid' ? 'Payment verified. Your registration has been received.' : 'Payment has not been confirmed. Please contact the studio if you need help.';
  }).catch(() => { status.textContent = 'We could not verify your payment yet. Please contact the studio.'; }).finally(() => { button.disabled = !checkoutEnabled; });
}
