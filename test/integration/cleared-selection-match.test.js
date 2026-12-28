const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const observeMatching = require("../helpers/async-matching");

describe("Bracket Matcher cleared selection matches", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, main, waitForMatching;
  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    const pack = await lumine.packages.activatePackage("bracket-matcher");
    main = pack.mainModule;
    waitForMatching = observeMatching(t, pack);
    editor = await lumine.workspace.open();
    editor.setText("(one)\nnoise");
    editor.setCursorBufferPosition([0, 0]);
    await waitForMatching(editor);
    assert.ok(main.provideBracketMatcher().getMatchRanges(editor));
  });
  afterEach(async () => {
    editor?.destroy();
    await lumine.packages.unloadPackage("bracket-matcher");
  });
  async function dispatchAndWait(command) {
    await lumine.commands.dispatch(editor.getElement(), command);
    await waitForMatching(editor);
  }

  it("keeps an unrelated selection after its previous highlighted pair is cleared", async () => {
    editor.setSelectedBufferRange([
      [1, 0],
      [1, 5],
    ]);
    assert.equal(main.provideBracketMatcher().getMatchRanges(editor), null);
    const selected = editor.getSelectedBufferRanges().map((range) => range.serialize());
    await dispatchAndWait("bracket-matcher:select-matching-brackets");
    assert.deepEqual(
      editor.getSelectedBufferRanges().map((range) => range.serialize()),
      selected,
    );
  });
  it("reports one clear for a sustained selection and the restored match on collapse", async (t) => {
    const changes = [];
    const subscription = main.provideBracketMatcher().observe((target, match) => {
      if (target === editor) changes.push(Boolean(match));
    });
    t.after(() => subscription.dispose());
    editor.selectRight();
    editor.selectRight();
    editor.selectLeft();
    assert.deepEqual(changes, [false]);
    editor.selectLeft();
    await waitForMatching(editor);
    assert.deepEqual(changes, [false, true]);
    assert.ok(main.provideBracketMatcher().getMatchRanges(editor));
  });
  it("still selects and replaces a currently highlighted pair", async () => {
    await dispatchAndWait("bracket-matcher:select-matching-brackets");
    assert.deepEqual(
      editor.getSelections().map((selection) => selection.getText()),
      ["(", ")"],
    );
    await editor.insertText("[");
    assert.equal(editor.getText(), "[one]\nnoise");
  });
  it("uses the live shared scroll zone when jumping between brackets", async () => {
    const requests = [];
    const subscription = editor.onDidRequestAutoscroll((request) => requests.push(request));
    try {
      lumine.config.set("editor.scrollZone", [20, 70]);
      await dispatchAndWait("bracket-matcher:go-to-matching-bracket");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 5]);
      assert.deepEqual(requests.at(-1).options.mode, [20, 70]);

      lumine.config.set("editor.scrollZone", [30, 80]);
      await dispatchAndWait("bracket-matcher:go-to-matching-bracket");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 0]);
      assert.deepEqual(requests.at(-1).options.mode, [30, 80]);
    } finally {
      subscription.dispose();
    }
  });
});
