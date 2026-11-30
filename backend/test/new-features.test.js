import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { SUBSCRIPTION_PLANS } from "../config/subscriptions.js";
import { addBillingInterval, planPrice } from "../services/subscriptions.js";
import { contentAccess } from "../services/content-access.js";
import { createMediaQueue } from "../services/media-queue.js";

const paidUser = tier => ({ subscription: { tier, status: "active", expiresAt: new Date("2099-01-01T00:00:00Z") } });

test("all nine paid tier and billing-term prices use exact 1x, 3x, and 12x totals", () => {
  const expected = {
    bronze: { monthly: 9900, quarterly: 29700, yearly: 118800 },
    silver: { monthly: 19900, quarterly: 59700, yearly: 238800 },
    gold: { monthly: 49900, quarterly: 149700, yearly: 598800 },
  };
  for (const [tier, intervals] of Object.entries(expected)) for (const [interval, amount] of Object.entries(intervals)) {
    assert.equal(planPrice(tier, interval, SUBSCRIPTION_PLANS), amount);
  }
});

test("quarterly and yearly terms use calendar-month arithmetic at month end", () => {
  assert.equal(addBillingInterval(new Date("2027-01-31T12:00:00Z"), "quarterly").toISOString(), "2027-04-30T12:00:00.000Z");
  assert.equal(addBillingInterval(new Date("2028-02-29T12:00:00Z"), "yearly").toISOString(), "2029-02-28T12:00:00.000Z");
});

test("early release and course-only access are re-evaluated from the current subscription", () => {
  const now = new Date("2027-06-01T10:00:00Z");
  const early = { paidReleaseAt: new Date("2027-06-01T09:00:00Z"), publicReleaseAt: new Date("2027-06-02T09:00:00Z"), courseOnly: false };
  assert.equal(contentAccess(early, null, SUBSCRIPTION_PLANS, now).code, "EARLY_ACCESS_REQUIRED");
  assert.equal(contentAccess(early, paidUser("bronze"), SUBSCRIPTION_PLANS, now).allowed, true);
  const course = { courseOnly: true };
  assert.equal(contentAccess(course, null, SUBSCRIPTION_PLANS, now).code, "COURSE_REQUIRED");
  assert.equal(contentAccess(course, paidUser("gold"), SUBSCRIPTION_PLANS, now).allowed, true);
});

test("media queue gives paid requests four turns while preserving a Free turn", async () => {
  const queue = createMediaQueue({ concurrency: 1, limit: 10 });
  const request = () => new EventEmitter();
  const first = await queue.acquire(request(), false);
  const paid = Array.from({ length: 4 }, () => queue.acquire(request(), true));
  const free = queue.acquire(request(), false);
  first.release();
  for (const promise of paid) { const grant = await promise; grant.release(); }
  const freeGrant = await free; freeGrant.release();
  const metrics = queue.snapshot();
  assert.equal(metrics.servedPaid, 4);
  assert.equal(metrics.servedFree, 2);
  assert.equal(metrics.active, 0);
});

test("media queue rejects beyond its configured bound", async () => {
  const queue = createMediaQueue({ concurrency: 1, limit: 1 });
  const first = await queue.acquire(new EventEmitter(), false);
  const waiting = queue.acquire(new EventEmitter(), false);
  await assert.rejects(queue.acquire(new EventEmitter(), true), error => error.status === 503);
  first.release(); const next = await waiting; next.release();
  assert.equal(queue.snapshot().rejected, 1);
});
