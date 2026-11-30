"use client";

import { useEffect, useState } from "react";
import { Check, Crown, Medal, Shield } from "lucide-react";
import Script from "next/script";
import Link from "next/link";
import { useAuth } from "@/components/auth-context";
import ProfileNav from "@/components/profile-nav";
import { api, type BillingInterval, type BillingRecord, type PlanFeatures, type Subscription, type SubscriptionPlan, type Tier, type Usage } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

type Dashboard = { subscription: Subscription; features: PlanFeatures & { tier: Tier | null; name: string }; usage: Usage; billing: BillingRecord[] };
type CheckoutResponse = { checkout: { mode: "mock" | "razorpay"; key?: string; subscriptionId?: string; name?: string; description?: string; prefill?: { name: string; email: string } }; subscription?: Subscription; record?: BillingRecord; scheduled?: boolean };
type RazorpayResult = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
type CheckoutPreview = { tier: Tier; billingInterval: BillingInterval; amountDueInPaise: number; scheduled: boolean; effectiveAt: string; renewalAt: string; pendingTier: Tier | null; pendingBillingInterval: BillingInterval | null };

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, callback: (response: { error?: { description?: string } }) => void) => void } }
}

function date(value: string | null) { return value ? new Date(value).toLocaleDateString("en-IN") : "—"; }
function money(value: number, currency = "INR") { return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value / 100); }

export default function SubscriptionPlans() {
  const { user, loading: authLoading, signIn, refreshUser } = useAuth();
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [billingEnabled, setBillingEnabled] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [renderedAt] = useState(() => Date.now());
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("monthly");

  async function loadDashboard() {
    if (!user) return;
    setDashboard(await api<Dashboard>("/api/me/subscription"));
  }

  useEffect(() => {
    api<{ plans: SubscriptionPlan[]; mockCheckoutEnabled: boolean; billingEnabled: boolean }>("/api/subscriptions/plans")
      .then(result => { setPlans(result.plans); setCheckoutAvailable(result.billingEnabled || result.mockCheckoutEnabled); setBillingEnabled(result.billingEnabled); })
      .catch(cause => setError(notifyError(cause, "Could not load subscription plans.")));
  }, []);
  useEffect(() => {
    if (!user) return;
    let active = true;
    api<Dashboard>("/api/me/subscription").then(result => { if (active) setDashboard(result); }).catch(cause => setError(notifyError(cause, "Could not load subscription details.")));
    return () => { active = false; };
  }, [user]);

  async function confirmPayment(result: RazorpayResult) {
    await api("/api/me/subscription/checkout/confirm", { method: "POST", body: JSON.stringify(result) });
    await Promise.all([refreshUser(), loadDashboard()]);
    notifySuccess("Payment verified and subscription updated.");
  }

  async function subscribe(tier: Tier) {
    if (!user) { signIn(); return; }
    const busyKey = `${tier}-${billingInterval}`; setBusy(busyKey); setError("");
    try {
      const preview = await api<CheckoutPreview>("/api/me/subscription/preview", { method: "POST", body: JSON.stringify({ tier, billingInterval }) });
      const confirmed = window.confirm(`${preview.scheduled ? "Schedule" : "Start"} ${tier[0].toUpperCase()}${tier.slice(1)} (${billingInterval})\n\nPayable: ${money(preview.amountDueInPaise)}\nEffective: ${date(preview.effectiveAt)}\nRenewal/term end: ${date(preview.renewalAt)}${preview.pendingTier ? `\nPending change: ${preview.pendingTier} · ${preview.pendingBillingInterval}` : ""}`);
      if (!confirmed) { setBusy(""); return; }
      const result = await api<CheckoutResponse>("/api/me/subscription/checkout", { method: "POST", body: JSON.stringify({ tier, billingInterval, requestId: crypto.randomUUID() }) });
      if (result.checkout.mode === "mock") {
        await Promise.all([refreshUser(), loadDashboard()]);
        notifySuccess(result.scheduled ? "Plan change scheduled for the next billing date." : "Demo subscription updated. No payment was charged.");
        setBusy("");
        return;
      }
      if (!window.Razorpay || !result.checkout.key || !result.checkout.subscriptionId) throw new Error("Secure checkout is still loading. Try again in a moment.");
      let paymentHandled = false;
      const instance = new window.Razorpay({
        key: result.checkout.key, subscription_id: result.checkout.subscriptionId, name: result.checkout.name,
        description: result.checkout.description, prefill: result.checkout.prefill, theme: { color: "#065fd4" },
        handler: (payment: RazorpayResult) => {
          paymentHandled = true;
          void confirmPayment(payment).catch(cause => setError(notifyError(cause, "Could not verify payment."))).finally(() => setBusy(""));
        },
        modal: { ondismiss: () => {
          if (paymentHandled) return;
          setBusy("");
          void loadDashboard().catch(cause => setError(notifyError(cause, "Could not refresh subscription details.")));
        } },
      });
      instance.on("payment.failed", response => { paymentHandled = true; setBusy(""); setError(response.error?.description || "Payment failed."); });
      instance.open();
    } catch (cause) { setError(notifyError(cause, "Could not start subscription checkout.")); setBusy(""); }
  }

  async function cancel() {
    setBusy("cancel"); setError("");
    try {
      await api("/api/me/subscription/cancel", { method: "POST", body: JSON.stringify({}) });
      await Promise.all([refreshUser(), loadDashboard()]); notifySuccess("Automatic renewal canceled. Your paid access remains until the current period ends.");
    } catch (cause) { setError(notifyError(cause, "Could not cancel renewal.")); }
    finally { setBusy(""); }
  }

  const subscription = dashboard?.subscription || user?.subscription;
  const activeTier = subscription?.status === "active" ? subscription.tier : null;
  return <div className="profile-container">
    {billingEnabled && <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />}
    <ProfileNav />
    <div className="profile-title"><div><h1>Subscription</h1><p>Manage access, billing, and renewals</p></div></div>
    {subscription && <section className="subscription-summary">
      <div><span>Current plan</span><strong>{activeTier ? `${activeTier[0].toUpperCase()}${activeTier.slice(1)}` : "Free"}</strong></div>
      <div><span>Remaining validity</span><strong>{subscription.expiresAt ? `${Math.max(0, Math.ceil((new Date(subscription.expiresAt).getTime() - renderedAt) / 86400000))} days` : "No expiry"}</strong></div>
      <div><span>Next renewal</span><strong>{subscription.cancelAtPeriodEnd ? "Canceled" : date(subscription.nextRenewalAt)}</strong></div>
      <div><span>Pending change</span><strong>{subscription.pendingTier ? `${subscription.pendingTier} · ${subscription.pendingBillingInterval || "monthly"}` : "None"}</strong></div>
      {activeTier && subscription.autoRenew && !subscription.cancelAtPeriodEnd && <button type="button" disabled={Boolean(busy)} onClick={() => void cancel()}>{busy === "cancel" ? "Canceling…" : "Cancel renewal"}</button>}
    </section>}
    {subscription?.cancelAtPeriodEnd && <p className="expired-plan-banner">Renewal is canceled. Paid features remain available through {date(subscription.expiresAt)}, then the account changes to Free.</p>}
    {!checkoutAvailable && <div className="demo-checkout-note"><strong>Checkout unavailable</strong><span>Razorpay plan IDs and credentials must be configured by the server administrator.</span></div>}
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}
    <fieldset className="billing-interval-picker"><legend>Billing term</legend>{(["monthly", "quarterly", "yearly"] as BillingInterval[]).map(interval =>
      <label key={interval}><input type="radio" name="billing-term" value={interval} checked={billingInterval === interval} onChange={() => setBillingInterval(interval)} /><span>{interval[0].toUpperCase() + interval.slice(1)}</span></label>)}</fieldset>
    <div className="plan-grid">{plans.map(plan => {
      const TierIcon = plan.tier === "bronze" ? Medal : plan.tier === "silver" ? Shield : plan.tier === "gold" ? Crown : Shield;
      const current = plan.tier === activeTier && billingInterval === (subscription?.billingInterval || "monthly") || plan.tier === null && !activeTier;
      const price = plan.tier ? plan.prices?.[billingInterval] ?? plan.priceInPaise : 0;
      const available = !plan.tier || plan.availableIntervals?.includes(billingInterval);
      return <article key={plan.tier || "free"} className={`plan-card plan-${plan.tier || "free"}`}>
        <div className="plan-heading"><span className="plan-icon"><TierIcon aria-hidden="true" /></span><h2>{plan.name}</h2></div>
        <p className="plan-price">{price ? money(price) : "Free"}{price > 0 && <span>/{billingInterval === "monthly" ? "month" : billingInterval === "quarterly" ? "3 months" : "year"}</span>}</p>
        {plan.features.map(feature => <p key={feature}><Check size={18} /> {feature}</p>)}
        {plan.tier && <button type="button" disabled={current || !available || !checkoutAvailable || Boolean(busy) || authLoading} onClick={() => void subscribe(plan.tier as Tier)}>
          {current ? "Current plan and term" : !available ? "Term unavailable" : busy === `${plan.tier}-${billingInterval}` ? "Opening checkout…" : activeTier ? `Change to ${plan.name}` : subscription?.previousTier === plan.tier ? `Renew ${plan.name}` : `Choose ${plan.name}`}
        </button>}
      </article>;
    })}</div>
    {dashboard && <section className="available-features"><h2>Available features</h2><ul>{dashboard.features.features.map(feature => <li key={feature}><Check size={17} />{feature}</li>)}</ul></section>}
    <section className="billing-history"><h2>Billing history</h2>{dashboard?.billing.length ? <div className="billing-table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Plan</th><th>Term</th><th>Amount</th><th>Status</th></tr></thead><tbody>{dashboard.billing.map(record => <tr key={record.id}><td><Link href={`/profile/subscription/invoices/${record.id}`}>{record.invoiceNumber}</Link></td><td>{date(record.createdAt)}</td><td>{record.tier}</td><td>{record.billingInterval}</td><td>{money(record.amountInPaise, record.currency)}</td><td>{record.status}</td></tr>)}</tbody></table></div> : <p>No billing records yet.</p>}</section>
  </div>;
}
