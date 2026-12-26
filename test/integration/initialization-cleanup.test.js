const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("bracket-matcher initialization cleanup", () => {
  let pack;

  beforeEach(async () => {
    if (lumine.packages.isPackageLoaded("bracket-matcher"))
      await lumine.packages.unloadPackage("bracket-matcher", { serialize: false });
    pack = lumine.packages.loadPackage("bracket-matcher");
    pack.initializeForExternalUse("workspace restoration");
  });

  afterEach(async () => {
    if (lumine.packages.isPackageLoaded("bracket-matcher"))
      await lumine.packages.unloadPackage("bracket-matcher", { serialize: false });
  });

  it("deactivates before activation and can activate again", async () => {
    const scope = pack.lifecycleContext.subscriptions;
    assert.equal(pack.mainActivationStarted, false);
    await assert.doesNotReject(pack.deactivate());
    assert.equal(scope.disposed, true);
    pack = await lumine.packages.activatePackage("bracket-matcher");
    assert.equal(pack.mainActivated, true);
    assert.notEqual(pack.lifecycleContext.subscriptions, scope);
  });

  it("unloads before activation starts", async () => {
    assert.equal(pack.mainInitialized, true);
    assert.equal(pack.mainActivationStarted, false);
    await assert.doesNotReject(
      lumine.packages.unloadPackage("bracket-matcher", { serialize: false }),
    );
    assert.equal(lumine.packages.isPackageLoaded("bracket-matcher"), false);
  });
});
