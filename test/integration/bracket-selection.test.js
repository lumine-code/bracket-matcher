const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture } = require("../helpers/bracket-editor");

let editor, editorElement, buffer, dispatchAndWait, insertTextAndWait;
beforeEach(async (t) => {
  ({ editor, editorElement, buffer, dispatchAndWait, insertTextAndWait } = await openFixture(t));
});
describe("when bracket-match:select-inside-brackets is triggered", () => {
  describe("when the cursor on the left side of a bracket", () => {
    it("selects the text inside the brackets", async () => {
      editor.setCursorBufferPosition([0, 28]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 29],
        [12, 0],
      ]);
    });
  });

  describe("when the cursor on the right side of a bracket", () => {
    it("selects the text inside the brackets", async () => {
      editor.setCursorBufferPosition([1, 30]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [1, 30],
        [9, 2],
      ]);
    });
  });

  describe("when the cursor is inside the brackets", () => {
    it("selects the text for the closest outer brackets", async () => {
      editor.setCursorBufferPosition([6, 6]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [4, 29],
        [7, 4],
      ]);
    });
  });

  describe("when there are no brackets or tags", () => {
    it("does not catastrophically backtrack (regression)", async () => {
      buffer.setText(`${"a".repeat(500)}\n`.repeat(500));
      editor.setCursorBufferPosition([0, 500]);

      const start = Date.now();
      await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 500],
        [0, 500],
      ]);
      assert.ok(Date.now() - start < 5000);
    });
  });

  it("does not error when a bracket is already highlighted (regression)", async () => {
    lumine.grammars.assignLanguageMode(editor, null);
    editor.setText("(ok)");
    editor.selectAll();
    await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
  });
});
describe("when bracket-matcher:select-matching-brackets is triggered", () => {
  describe("when the cursor on the left side of an opening bracket", () => {
    beforeEach(async () => {
      editor.setCursorBufferPosition([0, 28]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
    });

    it("selects the brackets", () => {
      assert.deepEqual(
        editor.getSelectedBufferRanges().map((range) => range.serialize()),
        [
          [
            [0, 28],
            [0, 29],
          ],
          [
            [12, 0],
            [12, 1],
          ],
        ],
      );
    });

    it("select and replace", async () => {
      await insertTextAndWait("[");
      assert.deepEqual(
        editor.getTextInRange([
          [0, 28],
          [0, 29],
        ]),
        "[",
      );
      assert.deepEqual(
        editor.getTextInRange([
          [12, 0],
          [12, 1],
        ]),
        "]",
      );
    });
  });

  describe("when the cursor on the right side of an opening bracket", () => {
    beforeEach(async () => {
      editor.setCursorBufferPosition([1, 30]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
    });

    it("selects the brackets", () => {
      assert.deepEqual(
        editor.getSelectedBufferRanges().map((range) => range.serialize()),
        [
          [
            [1, 29],
            [1, 30],
          ],
          [
            [9, 2],
            [9, 3],
          ],
        ],
      );
    });

    it("select and replace", async () => {
      await insertTextAndWait("[");
      assert.deepEqual(
        editor.getTextInRange([
          [1, 29],
          [1, 30],
        ]),
        "[",
      );
      assert.deepEqual(
        editor.getTextInRange([
          [9, 2],
          [9, 3],
        ]),
        "]",
      );
    });
  });

  describe("when the cursor on the left side of an closing bracket", () => {
    beforeEach(async () => {
      editor.setCursorBufferPosition([12, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
    });

    it("selects the brackets", () => {
      assert.deepEqual(
        editor.getSelectedBufferRanges().map((range) => range.serialize()),
        [
          [
            [12, 0],
            [12, 1],
          ],
          [
            [0, 28],
            [0, 29],
          ],
        ],
      );
    });

    it("select and replace", async () => {
      await insertTextAndWait("[");
      assert.deepEqual(
        editor.getTextInRange([
          [12, 0],
          [12, 1],
        ]),
        "]",
      );
      assert.deepEqual(
        editor.getTextInRange([
          [0, 28],
          [0, 29],
        ]),
        "[",
      );
    });
  });

  describe("when the cursor isn't near to a bracket", () => {
    beforeEach(async () => {
      editor.setCursorBufferPosition([1, 5]);
      await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
    });

    it("doesn't selects the brackets", () => {
      assert.deepEqual(
        editor.getSelectedBufferRanges().map((range) => range.serialize()),
        [
          [
            [1, 5],
            [1, 5],
          ],
        ],
      );
    });

    it("doesn't select and replace the brackets", async () => {
      await insertTextAndWait("[");
      assert.deepEqual(
        editor.getTextInRange([
          [1, 5],
          [1, 6],
        ]),
        "[",
      );
    });
  });
});
