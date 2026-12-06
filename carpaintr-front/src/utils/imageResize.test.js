import assert from "node:assert/strict";
import test from "node:test";
import { fitWithin, jpegFileName, MAX_DIMENSION } from "./imageResize.js";

test("fitWithin leaves images that already fit untouched", () => {
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(MAX_DIMENSION, 100), { width: MAX_DIMENSION, height: 100 });
});

test("fitWithin scales the longest side down to the maximum, keeping the aspect ratio", () => {
  assert.deepEqual(fitWithin(4000, 3000), { width: 1920, height: 1440 });
  assert.deepEqual(fitWithin(3000, 4000), { width: 1440, height: 1920 });
  assert.deepEqual(fitWithin(3840, 3840), { width: 1920, height: 1920 });
  assert.deepEqual(fitWithin(4000, 3000, 1000), { width: 1000, height: 750 });
});

test("fitWithin never produces a zero-sized side for extreme aspect ratios", () => {
  assert.deepEqual(fitWithin(100000, 10), { width: 1920, height: 1 });
});

test("fitWithin rejects empty or invalid dimensions", () => {
  assert.deepEqual(fitWithin(0, 100), { width: 0, height: 0 });
  assert.deepEqual(fitWithin(100, -1), { width: 0, height: 0 });
  assert.deepEqual(fitWithin(NaN, 100), { width: 0, height: 0 });
  assert.deepEqual(fitWithin(undefined, undefined), { width: 0, height: 0 });
});

test("jpegFileName swaps the extension for .jpg", () => {
  assert.equal(jpegFileName("IMG_0001.HEIC"), "IMG_0001.jpg");
  assert.equal(jpegFileName("photo.final.png"), "photo.final.jpg");
  assert.equal(jpegFileName("no-extension"), "no-extension.jpg");
  assert.equal(jpegFileName(""), "photo.jpg");
  assert.equal(jpegFileName(undefined), "photo.jpg");
  assert.equal(jpegFileName(".jpg"), "photo.jpg");
});
