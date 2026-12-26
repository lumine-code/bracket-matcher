const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { adviseBefore } = require("../../lib/helpers");

describe("adviseBefore", () => {
  it("returns asynchronous advice without also running the original insertion", async (t) => {
    const original = t.mock.fn();
    const object = { method: original };
    const subscription = adviseBefore(object, "method", () => Promise.resolve("prepared"));
    assert.equal(await object.method(), "prepared");
    assert.equal(original.mock.callCount(), 0);
    subscription.dispose();
  });
  it("can remove an older advice without disrupting a newer one", (t) => {
    const original = t.mock.fn(() => "result");
    const older = t.mock.fn();
    const newer = t.mock.fn();
    const object = { method: original };
    const olderDisposable = adviseBefore(object, "method", older);
    const newerDisposable = adviseBefore(object, "method", newer);

    olderDisposable.dispose();
    assert.equal(object.method(), "result");
    assert.equal(older.mock.callCount(), 0);
    assert.equal(newer.mock.callCount(), 1);
    assert.equal(original.mock.callCount(), 1);

    newerDisposable.dispose();
    assert.equal(object.method, original);
  });
});
