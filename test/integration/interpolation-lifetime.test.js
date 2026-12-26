const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Deferred string interpolation lifetime", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, matcher, release;

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("bracket-matcher");
    const BracketMatcher = require("../../lib/bracket-matcher");
    editor = lumine.workspace.buildTextEditor();
    matcher = new BracketMatcher(editor, null, {});
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", true);
    editor.setText('""');
    editor.setCursorBufferPosition([0, 1]);
    t.mock.method(
      editor,
      "analyzeSyntax",
      () =>
        new Promise((resolve) => {
          release = () => resolve([true]);
        }),
    );
  });

  afterEach(async () => {
    release?.();
    await matcher?.pendingInterpolation;
    matcher?.destroy();
    editor?.destroy();
    await lumine.packages.deactivatePackage("bracket-matcher");
    release = null;
  });

  it("keeps the typed hash without writing braces after the editor becomes read-only", async () => {
    matcher.insertInterpolation();
    editor.setReadOnly(true);
    release();
    await matcher.pendingInterpolation;
    assert.equal(editor.getText(), '"#"');
    assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 2]);
  });

  it("does not complete a retired autocomplete preference", async () => {
    matcher.insertInterpolation();
    lumine.config.set("bracket-matcher.autocompleteBrackets", false);
    release();
    await matcher.pendingInterpolation;
    assert.equal(editor.getText(), '"#"');
  });

  it("keeps the original insertion and its braces in one undo step", async () => {
    matcher.insertInterpolation();
    release();
    await matcher.pendingInterpolation;
    assert.equal(editor.getText(), '"#{}"');
    assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 3]);
    editor.undo();
    assert.equal(editor.getText(), '""');
  });

  it("keeps the typed hash when automatic brace pairing is disabled during analysis", async () => {
    matcher.insertInterpolation();
    matcher.matchManager.autocompleteDisabledCharacters = new Set(["{"]);
    release();
    await matcher.pendingInterpolation;
    assert.equal(editor.getText(), '"#"');
  });
});
