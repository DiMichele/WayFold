import assert from "node:assert/strict";
import test from "node:test";

const { listedVideoInputs, connectedVideoInputs, availableVideoInput, openVideoInput, bindCameraPicker } =
  await import("../shared/cameras.ts");

test("camera list keeps unique video inputs and drops system aliases", () => {
  const devices = [
    { kind: "audioinput", deviceId: "mic" },
    { kind: "videoinput", deviceId: "" },
    { kind: "videoinput", deviceId: "default" },
    { kind: "videoinput", deviceId: "communications" },
    { kind: "videoinput", deviceId: "usb-live" },
    { kind: "videoinput", deviceId: "usb-live" },
  ];
  assert.deepEqual(listedVideoInputs(devices).map((device) => device.deviceId), ["usb-live"]);
});

const camera = (deviceId, label = "") => ({ kind: "videoinput", deviceId, label });
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("permission, hotplug and unplug update the camera inventory without opening any device", async () => {
  let devices = [camera("")];
  const media = {
    enumerateDevices: async () => devices,
    getUserMedia: () => assert.fail("listing must not activate webcams"),
  };
  assert.equal(await availableVideoInput("phone", media), "");
  devices = [camera("desktop", "Built-in"), camera("phone", "Android Webcam")];
  assert.equal(await availableVideoInput("phone", media), "phone");
  assert.deepEqual(await connectedVideoInputs(media), devices);
  devices = [devices[0]];
  assert.deepEqual((await connectedVideoInputs(media)).map((item) => item.deviceId), ["desktop"]);
});

test("an explicitly selected phone is requested by ID even on the compatibility retry", async () => {
  const calls = [];
  const stream = {};
  const media = {
    getUserMedia: async (constraints) => {
      calls.push(constraints);
      if (calls.length === 1) throw new DOMException("Unsupported format", "OverconstrainedError");
      return stream;
    },
  };
  assert.equal(await openVideoInput("phone", { width: { ideal: 1920 } }, {}, media), stream);
  assert.deepEqual(calls.map(({ video }) => video.deviceId), [{ exact: "phone" }, { exact: "phone" }]);
  assert.equal(calls[1].video.width, undefined);
});

test("a failed selection never falls back silently to the default camera", async () => {
  let attempts = 0;
  const media = {
    getUserMedia: async () => {
      attempts++;
      throw new DOMException("Camera disconnected", "NotFoundError");
    },
  };
  await assert.rejects(openVideoInput("phone", {}, {}, media), { name: "NotFoundError" });
  assert.equal(attempts, 1);
});

test("the picker refreshes even on an unchanged ID and keeps the selected camera when it returns", async (ctx) => {
  const media = new EventTarget();
  let devices = [camera("")];
  media.enumerateDevices = async () => devices;
  const doc = new EventTarget();
  const win = new EventTarget();
  for (const [key, value] of Object.entries({
    navigator: { mediaDevices: media },
    document: doc,
    window: win,
    Option: class { constructor(text, value) { Object.assign(this, { text, value }); } },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    ctx.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const select = new EventTarget();
  select.options = [];
  select.replaceChildren = (...options) => { select.options = options; };
  let selected = "phone";
  let active = "";
  const picker = bindCameraPicker(select, {
    current: () => selected,
    active: () => active,
    automatic: () => "Default",
    unnamed: (i) => `Camera ${i}`,
    choose: async (id) => { selected = active = id; },
  });
  ctx.after(() => picker.dispose());
  await flush();
  assert.equal(select.value, "");
  devices = [camera("desktop", "Built-in"), camera("phone")];
  media.dispatchEvent(new Event("devicechange"));
  await flush();
  assert.equal(select.value, "phone");
  assert.equal(select.options[2].text, "Camera 2");
  devices[1] = camera("phone", "Android Webcam");
  select.dispatchEvent(new Event("relay:select-open"));
  await flush();
  assert.equal(select.options[2].text, "Android Webcam");
  devices.pop();
  media.dispatchEvent(new Event("devicechange"));
  await flush();
  assert.equal(select.value, "");
  assert.equal(selected, "phone");
  select.value = "desktop";
  select.dispatchEvent(new Event("change"));
  await flush();
  assert.equal(select.value, "desktop");
  assert.equal(select.options[0].text, "Default · Built-in");
});
