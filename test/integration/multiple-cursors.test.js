const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture } = require("../helpers/bracket-editor");

let editor, editorElement, dispatchAndWait;
beforeEach(async (t) => {
  ({ editor, editorElement, dispatchAndWait } = await openFixture(t, {
    file: "multiplecursor.md",
  }));
});
describe("when there are multiple cursors", () => {
  beforeEach(async () => {
    await editor.languageMode.atTransactionEnd();
  });
  it("selects text inside the multiple cursors", async () => {
    editor.addCursorAtBufferPosition([0, 6]);
    editor.addCursorAtBufferPosition([1, 6]);
    editor.addCursorAtBufferPosition([2, 6]);
    editor.addCursorAtBufferPosition([3, 6]);
    editor.addCursorAtBufferPosition([4, 6]);

    await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");

    const selectedRanges = editor.getSelectedBufferRanges().map((range) => range.serialize());
    assert.equal(selectedRanges.length, 6);
    assert.deepEqual(selectedRanges, [
      [
        [0, 0],
        [0, 0],
      ],
      [
        [0, 1],
        [0, 7],
      ],
      [
        [1, 1],
        [1, 15],
      ],
      [
        [2, 1],
        [2, 19],
      ],
      [
        [3, 1],
        [3, 13],
      ],
      [
        [4, 1],
        [4, 15],
      ],
    ]);
  });
});
