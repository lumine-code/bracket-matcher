const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture } = require("../helpers/bracket-editor");

let editor, buffer;
beforeEach(async (t) => {
  ({ editor, buffer } = await openFixture(t));
});
describe("backspacing an automatically matched bracket", () => {
  it("deletes the end bracket when it directly precedes a begin bracket that is being backspaced", () => {
    buffer.setText("");
    editor.setCursorBufferPosition([0, 0]);
    editor.insertText("{");
    assert.equal(buffer.lineForRow(0), "{}");
    editor.backspace();
    assert.equal(buffer.lineForRow(0), "");
  });

  it("does not delete end bracket even if it directly precedes a begin bracket if autocomplete is turned off globally", () => {
    lumine.config.set("bracket-matcher.autocompleteBrackets", false);
    buffer.setText("");
    editor.setCursorBufferPosition([0, 0]);
    editor.insertText("{");
    assert.equal(buffer.lineForRow(0), "{");
    editor.insertText("}");
    assert.equal(buffer.lineForRow(0), "{}");
    editor.setCursorBufferPosition([0, 1]);
    editor.backspace();
    assert.equal(buffer.lineForRow(0), "}");
  });

  it("does not delete end bracket even if it directly precedes a begin bracket if autocomplete is turned off in scope", () => {
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.autocompleteBrackets", false, {
      scopeSelector: ".source.js",
    });
    buffer.setText("");
    editor.setCursorBufferPosition([0, 0]);
    editor.insertText("{");
    assert.equal(buffer.lineForRow(0), "{");
    editor.insertText("}");
    assert.equal(buffer.lineForRow(0), "{}");
    editor.setCursorBufferPosition([0, 1]);
    editor.backspace();
    assert.equal(buffer.lineForRow(0), "}");
  });
});
