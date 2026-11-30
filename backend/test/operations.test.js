import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { recoverOperations } from "../services/operations.js";
import ModerationOperation from "../model/moderation-operation.js";
import Comment from "../model/comment.js";
import AdminEvent from "../model/admin-event.js";
test("recovery completes the audit for an applied comment edit without a transaction", async () => {
  const actor = new mongoose.Types.ObjectId(), comment = new mongoose.Types.ObjectId();
  const operation = { _id: new mongoose.Types.ObjectId(), operationId: "test-operation", actor, comment, kind: "comment_edited", payload: { before: "old", after: "new", version: 0 }, state: "pending" };
  const restore = [];
  const stub = (model, method, implementation) => { const original = model[method]; model[method] = implementation; restore.push(() => { model[method] = original; }); };
  let eventCount = 0, completed = false;
  try {
    stub(ModerationOperation, "find", () => ({ sort: () => ({ limit: async () => [operation] }) }));
    stub(ModerationOperation, "updateOne", async (filter, update) => { if (update.$set.state === "complete") completed = true; });
    stub(Comment, "findOne", async filter => filter["history.operationId"] === operation.operationId ? { _id: comment } : null);
    stub(AdminEvent, "updateOne", async (filter, update) => { assert.equal(filter.operationId, operation.operationId); assert.equal(update.$setOnInsert.kind, "comment_edited"); eventCount++; });
    await recoverOperations();
    assert.equal(eventCount, 1);
    assert.equal(completed, true);
  } finally { restore.reverse().forEach(fn => fn()); }
});
