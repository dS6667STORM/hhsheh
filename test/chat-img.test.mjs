import test from "node:test";
import assert from "node:assert/strict";
import { bgOf, isImgRef, isDataImg, imgUrl, SIZES } from "../public/js/chat-img.js";

const ID = "a".repeat(32);

test("img refs: only 32-hex ids are pictures, everything else is not", () => {
  assert.ok(isImgRef("img:" + ID));
  for (const bad of ["", "img:", "img:xyz", "img:" + "g".repeat(32), "img:" + ID + "0", "http://x/y.png", "nova", null, undefined, 5]) assert.ok(!isImgRef(bad), String(bad));
});

test("data URLs: only small raster image types are accepted, never html or svg", () => {
  assert.ok(isDataImg("data:image/jpeg;base64,/9j/4AAQ"));
  assert.ok(!isDataImg("data:image/svg+xml;base64,PHN2Zz4="));
  assert.ok(!isDataImg("data:text/html;base64,PHNjcmlwdD4="));
  assert.ok(!isDataImg('data:image/png;base64,AAAA");background:url(x'));
});

test("bgOf: uploaded and local pictures become CSS urls, presets and gradients do not", () => {
  assert.equal(bgOf("img:" + ID, "avatar"), `url("/api/chat/file/${ID}/avatar")`);
  assert.equal(bgOf("data:image/png;base64,AAAA", "avatar"), 'url("data:image/png;base64,AAAA")');
  assert.equal(bgOf("nova", "avatar"), "");
  assert.equal(bgOf("linear-gradient(135deg,#5865f2,#8b5cf6)", "banner"), "");
  assert.equal(bgOf('img:x");color:red', "banner"), "");
  assert.equal(imgUrl("img:" + ID, "banner"), `/api/chat/file/${ID}/banner`);
});

test("sizes: avatars are square, banners are 3:1, the on-device room is smaller", () => {
  assert.equal(SIZES.avatar.live[0], SIZES.avatar.live[1]);
  assert.equal(SIZES.banner.live[0] / SIZES.banner.live[1], 3);
  assert.ok(SIZES.avatar.local[0] < SIZES.avatar.live[0] && SIZES.banner.local[0] < SIZES.banner.live[0]);
});
