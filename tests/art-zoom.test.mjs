import test from "node:test";
import assert from "node:assert/strict";
import { clampScale, clampOffset, zoomOffset, MAX_SCALE } from "../art-zoom.mjs";
test("zoom stays between fit and maximum", () => { assert.equal(clampScale(0.2), 1); assert.equal(clampScale(99), MAX_SCALE); assert.equal(clampScale(NaN), 1); });
test("picture cannot be dragged off screen", () => { assert.equal(clampOffset(500, 390, 390, 1), 0); assert.equal(clampOffset(500, 390, 390, 2), 195); assert.equal(clampOffset(-500, 390, 390, 2), -195); assert.equal(clampOffset(50, 390, 800, 2), 0); });
test("point under the finger stays put while zooming", () => { const point = 80, from = 1.5, to = 3, off = 20; const before = (point - off) / from; const next = zoomOffset(off, point, from, to); assert.equal((point - next) / to, before); });
