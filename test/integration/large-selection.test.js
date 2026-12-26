const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { TextEditor } = require("lumine");

describe("source-backed bracket operations", () => {
  let editor, matcher, helpers;
  beforeEach((t) => {
    const BracketMatcher = require("../../lib/bracket-matcher");
    helpers = require("../../lib/text-source");
    editor = new TextEditor();
    editor.setSoftWrapped(false);
    // Exercise model edits without mounting the separate Linux PRIMARY
    // clipboard observer, which legitimately reads bounded selections.
    matcher = new BracketMatcher(editor, null, {
      pairedCharacters: { "(": ")", "[": "]" },
      pairedCharactersInverse: { ")": "(", "]": "[" },
    });
    t.mock.method(matcher, "getScopedSetting", () => true);
  });
  afterEach(() => {
    matcher.destroy();
    editor.destroy();
  });

  it("wraps and unwraps a large reversed selection without reading its text", (t) => {
    const text = "alpha 😀\r\nbeta\n".repeat(1000);
    editor.setText(text);
    const original = editor.getBuffer().getTextSnapshot();
    editor.setSelectedBufferRange(editor.getBuffer().getRange(), { reversed: true });
    editor.getBuffer().clearUndoStack();
    const selection = editor.getLastSelection();
    const originalGetText = selection.getText;
    const read = t.mock.method(selection, "getText", () => {
      throw new Error("full selection read");
    });
    const marker = editor.markBufferRange(
      [
        [500, 0],
        [500, 5],
      ],
      { invalidate: "never" },
    );
    try {
      assert.equal(matcher.wrapSelectionInBrackets("("), true);
      assert.equal(selection.isReversed(), true);
      assert.equal(helpers.selectionSource(selection).equals(original), true);
      assert.equal(editor.getBuffer().getTextInRange(marker.getBufferRange()), "alpha");
      editor.setSelectedBufferRange(editor.getBuffer().getRange(), { reversed: true });
      assert.equal(matcher.removeBrackets(), true);
      assert.equal(editor.getBuffer().getTextSnapshot().equals(original), true);
      assert.equal(selection.isReversed(), true);
      assert.equal(read.mock.callCount(), 0);
    } finally {
      read.mock.mockImplementation(originalGetText);
      marker.destroy();
    }
    editor.undo();
    assert.equal(editor.getBuffer().getTextSnapshot().slice(0, 1), "(");
    editor.undo();
    assert.equal(editor.getBuffer().getTextSnapshot().equals(original), true);
  });

  it("examines only selection edges for a matching pair", (t) => {
    editor.setText("(" + "x".repeat(20000) + ")");
    editor.selectAll();
    const selection = editor.getLastSelection();
    const originalGetText = selection.getText;
    const read = t.mock.method(selection, "getText", () => {
      throw new Error("full selection read");
    });
    try {
      assert.equal(matcher.selectionIsWrappedByMatchingBrackets(selection), true);
      assert.equal(helpers.bracketSelectionText(selection, { "(": ")" }), "");
      assert.equal(read.mock.callCount(), 0);
    } finally {
      read.mock.mockImplementation(originalGetText);
    }
  });

  it("gets escape parity from bounded suffix chunks, retaining odd/even and row boundaries", (t) => {
    for (const count of [0, 1, 2, 4095, 4096, 4097]) {
      for (const suffix of ["", "x"]) {
        const prefix = "ordinary".repeat(10000) + "\\".repeat(count) + suffix;
        editor.setText(prefix);
        const originalGetTextInBufferRange = editor.getTextInBufferRange;
        const read = t.mock.method(editor, "getTextInBufferRange", () => {
          throw new Error("whole prefix read");
        });
        const result = helpers.precedingContext(editor, editor.getBuffer().getEndPosition());
        assert.equal(result.previousCharacter, prefix.slice(-1));
        assert.equal(result.escaped, !suffix && count % 2 === 1);
        assert.equal(
          result.escapeSequence,
          count > 0 && (suffix ? count % 2 === 1 : count % 2 === 0),
        );
        assert.equal(read.mock.callCount(), 0);
        read.mock.mockImplementation(originalGetTextInBufferRange);
        delete editor.getTextInBufferRange;
      }
    }
    editor.setText("\\\\\n");
    assert.deepEqual(helpers.precedingContext(editor, editor.getBuffer().getEndPosition()), {
      previousCharacter: "",
      escaped: false,
      escapeSequence: false,
    });
  });
});
