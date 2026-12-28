const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bracket Matcher cleared selection matches", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, main;
  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("bracket-matcher")).mainModule;
    editor = await lumine.workspace.open();
    editor.setText("(one)\nnoise");
    editor.setCursorBufferPosition([0, 0]);
    assert.ok(main.provideBracketMatcher().getMatchRanges(editor));
  });
  afterEach(async () => {
    editor?.destroy();
    await lumine.packages.unloadPackage("bracket-matcher");
  });
  it("keeps an unrelated selection after its previous highlighted pair is cleared", () => {
    editor.setSelectedBufferRange([
      [1, 0],
      [1, 5],
    ]);
    assert.equal(main.provideBracketMatcher().getMatchRanges(editor), null);
    const selected = editor.getSelectedBufferRanges().map((range) => range.serialize());
    lumine.commands.dispatch(editor.getElement(), "bracket-matcher:select-matching-brackets");
    assert.deepEqual(
      editor.getSelectedBufferRanges().map((range) => range.serialize()),
      selected,
    );
  });
  it("reports one clear for a sustained selection and the restored match on collapse", (t) => {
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
    assert.deepEqual(changes, [false, true]);
    assert.ok(main.provideBracketMatcher().getMatchRanges(editor));
  });
  it("still selects and replaces a currently highlighted pair", () => {
    lumine.commands.dispatch(editor.getElement(), "bracket-matcher:select-matching-brackets");
    assert.deepEqual(
      editor.getSelections().map((selection) => selection.getText()),
      ["(", ")"],
    );
    editor.insertText("[");
    assert.equal(editor.getText(), "[one]\nnoise");
  });
  it("uses the live shared scroll zone when jumping between brackets", () => {
    const requests = [];
    const subscription = editor.onDidRequestAutoscroll((request) => requests.push(request));
    try {
      lumine.config.set("editor.scrollZone", [20, 70]);
      lumine.commands.dispatch(editor.getElement(), "bracket-matcher:go-to-matching-bracket");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 5]);
      assert.deepEqual(requests.at(-1).options.mode, [20, 70]);

      lumine.config.set("editor.scrollZone", [30, 80]);
      lumine.commands.dispatch(editor.getElement(), "bracket-matcher:go-to-matching-bracket");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 0]);
      assert.deepEqual(requests.at(-1).options.mode, [30, 80]);
    } finally {
      subscription.dispose();
    }
  });
});
