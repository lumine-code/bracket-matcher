const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("text editor lifecycle", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  it("unwatches removed editors, watches them once when re-added, and cleans up on deactivate", async (t) => {
    const pack = await lumine.packages.activatePackage("bracket-matcher");
    const waitForMatching = require("../helpers/async-matching")(t, pack);

    const BracketMatcher = require("../../lib/bracket-matcher");
    t.mock.method(BracketMatcher.prototype, "insertText");
    const editor = lumine.workspace.buildTextEditor({ autoHeight: false });
    const originalMethods = {
      insertText: editor.insertText,
      insertNewline: editor.insertNewline,
      backspace: editor.backspace,
    };
    const mainModule = lumine.packages.getActivePackage("bracket-matcher").mainModule;
    const subscriptionCount = mainModule.editorRegistrySubscriptions.disposables.size;
    const didChange = t.mock.fn();
    const matchSubscription = mainModule.provideBracketMatcher().observe(didChange);
    let registration;

    try {
      registration = lumine.textEditors.add(editor, { role: "fragment" });
      assert.notEqual(editor.insertText, originalMethods.insertText);
      BracketMatcher.prototype.insertText.mock.resetCalls();
      await waitForMatching(editor);
      await editor.insertText("(");
      assert.equal(editor.getText(), "()");
      assert.equal(BracketMatcher.prototype.insertText.mock.callCount(), 1);

      registration.dispose();
      registration = null;
      assert.equal(mainModule.editorRegistrySubscriptions.disposables.size, subscriptionCount);
      assert.equal(editor.insertText, originalMethods.insertText);
      assert.equal(editor.insertNewline, originalMethods.insertNewline);
      assert.equal(editor.backspace, originalMethods.backspace);
      didChange.mock.resetCalls();
      editor.setText("");
      BracketMatcher.prototype.insertText.mock.resetCalls();
      await editor.insertText("(");
      assert.equal(editor.getText(), "(");
      assert.equal(BracketMatcher.prototype.insertText.mock.callCount(), 0);
      assert.equal(didChange.mock.callCount(), 0);

      registration = lumine.textEditors.add(editor, { role: "fragment" });
      editor.setText("text");
      editor.setCursorBufferPosition([0, 0]);
      didChange.mock.resetCalls();
      BracketMatcher.prototype.insertText.mock.resetCalls();

      editor.selectRight();

      await waitForMatching(editor);
      assert.equal(didChange.mock.callCount(), 1);
      editor.setText("");
      await waitForMatching(editor);
      await editor.insertText("(");
      assert.equal(editor.getText(), "()");
      assert.equal(BracketMatcher.prototype.insertText.mock.callCount(), 1);

      await lumine.packages.deactivatePackage("bracket-matcher");
      assert.equal(editor.insertText, originalMethods.insertText);
      assert.equal(editor.insertNewline, originalMethods.insertNewline);
      assert.equal(editor.backspace, originalMethods.backspace);
    } finally {
      registration?.dispose();
      matchSubscription.dispose();
      editor.destroy();
    }
  });
});
