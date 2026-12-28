const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture } = require("../helpers/bracket-editor");

let editor, editorElement, buffer, waitForMatching, insertTextAndWait, dispatchAndWait;
beforeEach(async (t) => {
  ({ editor, editorElement, buffer, waitForMatching, insertTextAndWait, dispatchAndWait } =
    await openFixture(t));
});

async function insertOpeningBracket() {
  buffer.setText("");
  editor.setCursorBufferPosition([0, 0]);
  await waitForMatching(editor);
  await insertTextAndWait("{");
}

async function expectOrdinaryBackspace() {
  await insertOpeningBracket();
  assert.equal(buffer.lineForRow(0), "{");
  await insertTextAndWait("}");
  assert.equal(buffer.lineForRow(0), "{}");
  editor.setCursorBufferPosition([0, 1]);
  await waitForMatching(editor);
  await dispatchAndWait(editorElement, "core:backspace");
  assert.equal(buffer.lineForRow(0), "}");
}

describe("backspacing an automatically matched bracket", () => {
  it("deletes the end bracket when it directly precedes a begin bracket that is being backspaced", async () => {
    await insertOpeningBracket();
    assert.equal(buffer.lineForRow(0), "{}");
    assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    await dispatchAndWait(editorElement, "core:backspace");
    assert.equal(buffer.lineForRow(0), "");
  });

  it("does not delete end bracket even if it directly precedes a begin bracket if autocomplete is turned off globally", async () => {
    lumine.config.set("bracket-matcher.autocompleteBrackets", false);
    await expectOrdinaryBackspace();
  });

  it("does not delete end bracket even if it directly precedes a begin bracket if autocomplete is turned off in scope", async () => {
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.autocompleteBrackets", false, {
      scopeSelector: ".source.js",
    });
    await expectOrdinaryBackspace();
  });
});
