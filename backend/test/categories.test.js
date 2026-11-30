import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Category from "../model/category.js";
import Video from "../model/video.js";
import { categoryAssignableTo } from "../routes/api.js";

test("video category is optional for legacy videos", () => {
  const path = Video.schema.path("category");
  assert.equal(path.options.default, null);
  assert.equal(path.options.ref, "Category");
});

test("category names are bounded and unique per owner", async () => {
  const channel = new mongoose.Types.ObjectId();
  const valid = new Category({ name: "Creator tools", nameKey: "creator tools", owner: channel });
  await valid.validate();
  const invalid = new Category({ name: "x".repeat(61), nameKey: "x".repeat(61), owner: channel });
  await assert.rejects(invalid.validate(), error => error.errors.name.kind === "maxlength");
  assert.ok(Category.schema.indexes().some(([fields, options]) => fields.owner === 1 && fields.nameKey === 1 && options.unique));
});

test("standard categories and only the creator's custom categories are assignable", () => {
  const owner = new mongoose.Types.ObjectId();
  const other = new mongoose.Types.ObjectId();
  assert.equal(categoryAssignableTo({ owner: null }, owner), true);
  assert.equal(categoryAssignableTo({ owner }, owner), true);
  assert.equal(categoryAssignableTo({ owner: other }, owner), false);
  assert.equal(categoryAssignableTo(null, owner), false);
});
