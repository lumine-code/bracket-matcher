const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture } = require("../helpers/bracket-editor");

let editor, editorElement, dispatchAndWait;
beforeEach(async (t) => {
  ({ editor, editorElement, dispatchAndWait } = await openFixture(t));
});
describe("when bracket-matcher:remove-matching-brackets is triggered", () => {
  describe("when the cursor is not in front of any pair", () => {
    it("performs a regular backspace action", async () => {
      editor.setCursorBufferPosition([0, 1]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(editor.lineTextForBufferRow(0), "ar quicksort = function () {");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 0]);
    });
  });

  describe("when the cursor is at the beginning of a line", () => {
    it("performs a regular backspace action", async () => {
      editor.setCursorBufferPosition([12, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(
        editor.lineTextForBufferRow(11),
        "  return sort(Array.apply(this, arguments));};",
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 44]);
    });
  });

  describe("when the cursor is on the left side of a starting pair", () => {
    it("performs a regular backspace action", async () => {
      editor.setCursorBufferPosition([0, 28]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(editor.lineTextForBufferRow(0), "var quicksort = function (){");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 27]);
    });
  });

  describe("when the cursor is on the left side of an ending pair", () => {
    it("performs a regular backspace action", async () => {
      editor.setCursorBufferPosition([7, 4]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(editor.lineTextForBufferRow(7), "  }");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [7, 2]);
    });
  });

  describe("when the cursor is on the right side of a starting pair, the ending pair on another line", () => {
    it("removes both pairs", async () => {
      editor.setCursorBufferPosition([0, 29]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(editor.lineTextForBufferRow(0), "var quicksort = function () ");
      assert.deepEqual(editor.lineTextForBufferRow(12), ";");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 28]);
    });
  });

  describe("when the cursor is on the right side of an ending pair, the starting pair on another line", () => {
    it("removes both pairs", async () => {
      editor.setCursorBufferPosition([7, 5]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(editor.lineTextForBufferRow(4), "    while(items.length > 0) ");
      assert.deepEqual(editor.lineTextForBufferRow(7), "    ");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [7, 4]);
    });
  });

  describe("when the cursor is on the right side of a starting pair, the ending pair on the same line", () => {
    it("removes both pairs", async () => {
      editor.setCursorBufferPosition([11, 14]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(
        editor.lineTextForBufferRow(11),
        "  return sortArray.apply(this, arguments);",
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 13]);
    });
  });

  describe("when the cursor is on the right side of an ending pair, the starting pair on the same line", () => {
    it("removes both pairs", async () => {
      editor.setCursorBufferPosition([11, 43]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(
        editor.lineTextForBufferRow(11),
        "  return sortArray.apply(this, arguments);",
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 41]);
    });
  });

  describe("when a starting pair is selected", () => {
    it("removes both pairs", async () => {
      editor.setSelectedBufferRange([
        [11, 13],
        [11, 14],
      ]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(
        editor.lineTextForBufferRow(11),
        "  return sortArray.apply(this, arguments);",
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 13]);
    });
  });

  describe("when an ending pair is selected", () => {
    it("removes both pairs", async () => {
      editor.setSelectedBufferRange([
        [11, 42],
        [11, 43],
      ]);
      await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
      assert.deepEqual(
        editor.lineTextForBufferRow(11),
        "  return sortArray.apply(this, arguments);",
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 41]);
    });
  });
});

describe("removing brackets from a selection", () => {
  beforeEach(() => {
    editor.buffer.setText("");
  });

  describe("when selection is not a matching pair of brackets", () => {
    it("does not change the text", async () => {
      editor.insertText('"woah(');
      editor.selectAll();
      await dispatchAndWait(editorElement, "bracket-matcher:remove-brackets-from-selection");
      assert.equal(editor.buffer.getText(), '"woah(');
    });
  });

  describe("when selecting a matching pair of brackets", () => {
    describe("on the same line", () => {
      beforeEach(async () => {
        editor.buffer.setText('it "does something", :meta => true');
        editor.setSelectedBufferRange([
          [0, 3],
          [0, 19],
        ]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-brackets-from-selection");
      });

      it("removes the brackets", () => {
        assert.equal(editor.buffer.getText(), "it does something, :meta => true");
      });

      it("selects the newly unbracketed text", () => {
        assert.equal(editor.getSelectedText(), "does something");
      });
    });

    describe("on separate lines", () => {
      beforeEach(async () => {
        editor.buffer.setText('it ("does something" do\nend)');
        editor.setSelectedBufferRange([
          [0, 3],
          [1, 4],
        ]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-brackets-from-selection");
      });

      it("removes the brackets", () => {
        assert.equal(editor.buffer.getText(), 'it "does something" do\nend');
      });

      it("selects the newly unbracketed text", () => {
        assert.equal(editor.getSelectedText(), '"does something" do\nend');
      });
    });
  });
});
