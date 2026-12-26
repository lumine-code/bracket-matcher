const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bracket input with mixed selections", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", true);
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("bracket-matcher");
    editor = await lumine.workspace.open();
    editor.setText("word\nother");
    editor.setSelectedBufferRanges([
      [
        [0, 0],
        [0, 4],
      ],
      [
        [1, 5],
        [1, 5],
      ],
    ]);
  });

  afterEach(() => {
    editor?.destroy();
    lumine.config.unset("bracket-matcher.wrapSelectionsInBrackets");
    editor = null;
  });

  it("wraps selected text while preserving the same typed character at an empty cursor", () => {
    editor.insertText("(");
    assert.equal(editor.getText(), "(word)\nother(");
    assert.equal(editor.getSelections().length, 2);
    editor.undo();
    assert.equal(editor.getText(), "word\nother");
  });

  it("keeps ordinary insertion at every cursor when selection wrapping is disabled", () => {
    lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", false);
    editor.insertText("(");
    assert.equal(editor.getText(), "(\nother(");
  });
});
