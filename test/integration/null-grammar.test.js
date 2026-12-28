const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("bracket-matcher with no grammar", () => {
  let editor;
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
    await lumine.packages.activatePackage(path.join(__dirname, "..", ".."));
    editor = await lumine.workspace.open();
  });
  afterEach(() => editor?.destroy());

  it("removes matching, advice and pending highlights, then resumes for a grammar", async (t) => {
    const pack = lumine.packages.getActivePackage("bracket-matcher");
    const waitForMatching = require("../helpers/async-matching")(t, pack);
    const grammar = lumine.grammars.grammarForScopeName("text.plain");
    editor.setGrammar(grammar);
    const advised = editor.insertText;
    await waitForMatching(editor);
    await editor.insertText("(");
    assert.equal(editor.getText(), "()");
    editor.setGrammar(lumine.grammars.nullGrammar);
    assert.notEqual(editor.insertText, advised);
    editor.setText("");
    await editor.insertText("(");
    assert.equal(editor.getText(), "(");
    const main = lumine.packages.getActivePackage("bracket-matcher").mainModule;
    assert.equal(main.provideBracketMatcher().getMatchRanges(editor), null);
    editor.setGrammar(grammar);
    editor.setText("");
    await waitForMatching(editor);
    await editor.insertText("(");
    assert.equal(editor.getText(), "()");
  });
});
