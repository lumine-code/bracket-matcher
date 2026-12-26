const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { CompositeDisposable } = require("lumine");

describe("bracket-matcher marker layer", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, mainModule, provider, layer, layers, api, consumerDisposable;
  let waitForMatching;
  async function moveCursor(position) {
    editor.setCursorBufferPosition(position);
    await waitForMatching(editor);
  }

  // Minimal stand-in for the layer object a renderer passes to `initialize` and
  // `getItems` (see lib/layer.js in the marker package).
  function makeLayer(t, targetEditor) {
    const fake = {
      editor: targetEditor,
      props: provider,
      cache: new Map(),
      items: [],
      disposables: new CompositeDisposable(),
    };
    fake.update = t.mock.fn(() => {
      const items = provider.getItems(fake);
      if (items) {
        fake.items = items;
      }
    });
    fake.updateSync = fake.update;
    if (provider.initialize) {
      provider.initialize(fake);
    }
    layers.push(fake);
    return fake;
  }

  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    await lumine.packages.activatePackage("language-javascript");
    const pack = await lumine.packages.activatePackage("bracket-matcher");
    waitForMatching = require("../helpers/async-matching")(t, pack);
    mainModule = pack.mainModule;
    provider = mainModule.provideMarkerLayer();
    api = mainModule.provideBracketMatcher();

    // Activation wired the layer to the package's own facade; disconnect that
    // so the specs below control the subscription explicitly.
    mainModule.markerLayerConnection.dispose();

    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.js"));
    editor.setText("(hello)\nworld\n{\n  body\n}\n");
    await editor.languageMode.ready;
    await editor.languageMode.atTransactionEnd();
    editor.setCursorBufferPosition([1, 2]);
    await waitForMatching(editor);
    layers = [];
    layer = makeLayer(t, editor);
    consumerDisposable = mainModule.markerLayer.connect(api);
  });

  afterEach(() => {
    consumerDisposable.dispose();
    for (const each of layers) {
      each.disposables.dispose();
    }
  });

  it("activates and provides a marker layer descriptor", () => {
    assert.equal(lumine.packages.isPackageActive("bracket-matcher"), true);
    assert.equal(provider.name, "brackets");
    assert.equal(typeof provider.description, "string");
    assert.equal(provider.enabled, "bracket-matcher.marker.enabled");
    assert.equal(typeof provider.getItems, "function");
  });

  it("matches the shape of the package's own bracket-matcher service", () => {
    assert.equal(typeof api.getMatchRanges, "function");
    assert.equal(typeof api.observe, "function");
    assert.equal(api.getMatchRanges(editor), null);
  });

  it("marks a single row when the matched pair sits on one line", async () => {
    await moveCursor([0, 0]);
    assert.ok(layer.update.mock.callCount() > 0);
    assert.deepEqual(layer.items, [{ row: 0 }]);
  });

  it("marks both rows of a multi-line bracket pair", async () => {
    await moveCursor([2, 0]);
    assert.deepEqual(layer.items, [{ row: 2 }, { row: 4 }]);
  });

  it("seeds the current match when a layer attaches after the cursor moved", async (t) => {
    await moveCursor([2, 0]);
    layer.disposables.dispose();

    const replacement = makeLayer(t, editor);
    replacement.updateSync();

    assert.deepEqual(replacement.items, [{ row: 2 }, { row: 4 }]);
  });

  it("seeds existing layers when the bracket service reconnects", async () => {
    consumerDisposable.dispose();
    await moveCursor([2, 0]);
    layer.items = [];

    consumerDisposable = mainModule.markerLayer.connect(api);

    assert.deepEqual(layer.items, [{ row: 2 }, { row: 4 }]);
  });

  it("places both brackets on their exact screen rows within a wrapped buffer line", async () => {
    editor.setText(`prefix ${"word ".repeat(6)}(${"word ".repeat(12)})`);
    await editor.languageMode.atTransactionEnd();
    editor.setSoftWrapped(true);
    editor.displayLayer.reset({ softWrapColumn: 20 });
    const openColumn = editor.lineTextForBufferRow(0).indexOf("(");
    const closeColumn = editor.lineTextForBufferRow(0).indexOf(")");

    await moveCursor([0, openColumn]);

    const openRow = editor.screenPositionForBufferPosition([0, openColumn]).row;
    const closeRow = editor.screenPositionForBufferPosition([0, closeColumn]).row;
    assert.ok(openRow > 0);
    assert.ok(closeRow > openRow);
    assert.deepEqual(layer.items, [{ row: openRow }, { row: closeRow }]);
  });

  it("clears the markers when the cursor leaves the bracket pair", async () => {
    await moveCursor([2, 0]);
    assert.equal(layer.items.length, 2);
    await moveCursor([1, 2]);
    assert.deepEqual(layer.items, []);
  });

  it("forgets the editor once its layer detaches", () => {
    assert.equal(mainModule.markerLayer.layers.get(editor), layer);
    layer.disposables.dispose();
    assert.equal(mainModule.markerLayer.layers.has(editor), false);
  });

  it("stops updating the layer once the consumer is disposed", () => {
    const { Emitter } = require("lumine");
    const emitter = new Emitter();
    const fakeApi = {
      getMatchRanges: () => null,
      observe: (callback) => emitter.on("match", (e) => callback(e, null)),
    };
    const disposable = mainModule.markerLayer.connect(fakeApi);
    layer.update.mock.resetCalls();
    emitter.emit("match", editor);
    assert.ok(layer.update.mock.callCount() > 0);

    disposable.dispose();
    layer.update.mock.resetCalls();
    emitter.emit("match", editor);
    assert.equal(layer.update.mock.callCount(), 0);
  });

  it("clears the current match when the service disconnects", async (t) => {
    await moveCursor([2, 0]);
    assert.deepEqual(layer.items, [{ row: 2 }, { row: 4 }]);

    consumerDisposable.dispose();

    assert.deepEqual(layer.items, []);
    layer.disposables.dispose();
    const replacement = makeLayer(t, editor);
    replacement.updateSync();
    assert.deepEqual(replacement.items, []);
  });

  it("ignores callbacks and cleanup from a replaced connection to the same facade", async (t) => {
    consumerDisposable.dispose();
    const callbacks = [];
    const observe = api.observe;
    t.mock.method(api, "observe", (callback) => {
      callbacks.push(callback);
      return observe(callback);
    });
    const previous = mainModule.markerLayer.connect(api);
    consumerDisposable = mainModule.markerLayer.connect(api);
    await moveCursor([2, 0]);
    const match = api.getMatchRanges(editor);
    layer.update.mock.resetCalls();

    callbacks[0](editor, null);
    previous.dispose();

    assert.equal(layer.update.mock.callCount(), 0);
    assert.deepEqual(layer.items, [{ row: 2 }, { row: 4 }]);
    consumerDisposable.dispose();
    layer.update.mock.resetCalls();
    callbacks[1](editor, match);
    assert.equal(layer.update.mock.callCount(), 0);
    assert.deepEqual(layer.items, []);
  });
});
