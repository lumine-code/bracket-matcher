const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

describe("Generated pairs in editor history", () => {
  let editor, originalExecution;
  const inside = [0, 6];
  const closingRange = [inside, [0, 7]];

  beforeEach(() => {
    originalExecution = lumine.grammars.syntaxExecution;
  });

  afterEach(() => {
    editor?.destroy();
    lumine.grammars.syntaxExecution = originalExecution;
  });

  async function ready(target = editor) {
    await target.whenGrammarSettled();
    await target.getScopeDescriptorsForBufferPositions(target.getCursorBufferPositions());
  }

  async function openEditor(execution) {
    lumine.grammars.syntaxExecution = execution;
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("bracket-matcher");
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.alwaysSkipClosingPairs", false);
    editor = await lumine.workspace.open();
    editor.update({ autoIndent: true, undoGroupingInterval: 0 });
    editor.setText("items;");
    lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.js");
    editor.setCursorBufferPosition([0, 5]);
    await ready();
    editor.getBuffer().clearUndoStack();
  }

  async function openPair(execution) {
    await openEditor(execution);
    await editor.insertText("[");
    assert.equal(editor.getText(), "items[];");
    assert.deepEqual(editor.getCursorBufferPosition().serialize(), inside);
  }

  for (const execution of ["inline", "worker"]) {
    it(`skips the regenerated closer exactly once after redo with ${execution} syntax`, async () => {
      await openPair(execution);
      editor.undo();
      assert.equal(editor.getText(), "items;");
      editor.redo();
      assert.equal(editor.getText(), "items[];");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), inside);
      await ready();
      await editor.insertText("]");
      assert.equal(editor.getText(), "items[];");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 7]);
      editor.setCursorBufferPosition(inside);
      await ready();
      await editor.insertText("]");
      assert.equal(editor.getText(), "items[]];");
    });

    it(`restores the original closer but never claims its replacement with ${execution} syntax`, async () => {
      await openPair(execution);
      editor.getBuffer().setTextInRange(closingRange, ")");
      editor.undo();
      assert.equal(editor.getText(), "items[];");
      editor.setCursorBufferPosition(inside);
      await ready();
      await editor.insertText("]");
      assert.equal(editor.getText(), "items[];");
      editor.redo();
      assert.equal(editor.getText(), "items[);");
      editor.setCursorBufferPosition(inside);
      await ready();
      await editor.insertText(")");
      assert.equal(editor.getText(), "items[));");
    });
  }

  it("recognizes the regenerated opener for Backspace before worker scopes settle", async (t) => {
    await openPair("worker");
    const gate = Promise.withResolvers();
    t.mock.method(editor, "getScopeDescriptorsForBufferPositions", () => gate.promise);
    editor.undo();
    editor.redo();
    const deletion = editor.backspace();
    gate.resolve([editor.getRootScopeDescriptor()]);
    await deletion;
    assert.equal(editor.getText(), "items;");
    editor.undo();
    assert.equal(editor.getText(), "items[];");
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[];");
  });

  it("restores a generated closer after a checkpoint rollback", async () => {
    await openPair("worker");
    const checkpoint = editor.createCheckpoint();
    editor.getBuffer().delete(closingRange);
    assert.equal(editor.getText(), "items[;");
    editor.revertToCheckpoint(checkpoint);
    assert.equal(editor.getText(), "items[];");
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[];");
  });

  it("keeps a generated closer with the text typed inside it in one undo group", async () => {
    await openEditor("worker");
    editor.update({ undoGroupingInterval: 10000 });
    const type = (text) =>
      editor.dispatchTextInput({ kind: "insert", text }, () =>
        editor.insertText(text, { groupUndo: true }),
      );
    await type("[");
    await type("x");
    assert.equal(editor.getText(), "items[x];");
    editor.undo();
    assert.equal(editor.getText(), "items;");
    editor.redo();
    assert.equal(editor.getText(), "items[x];");
    await type("]");
    assert.equal(editor.getText(), "items[x];");
  });

  it("keeps a consumed closer consumed when undoing a later edit", async () => {
    await openPair("worker");
    await ready();
    await editor.insertText("]");
    await editor.insertText("x");
    assert.equal(editor.getText(), "items[]x;");
    editor.undo();
    editor.setCursorBufferPosition(inside);
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[]];");
  });

  it("does not claim a manually retyped closer when replaying its insertion", async () => {
    await openPair("worker");
    const buffer = editor.getBuffer();
    buffer.delete(closingRange);
    buffer.insert(inside, "]");
    editor.undo();
    editor.redo();
    assert.equal(editor.getText(), "items[];");
    editor.setCursorBufferPosition(inside);
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[]];");
  });

  it("preserves ordinary multi-cursor editing and restores the original marker on undo", async () => {
    await openPair("worker");
    editor.addCursorAtBufferPosition([0, 0]);
    await editor.insertText("]");
    assert.equal(editor.getText(), "]items[]];");
    editor.undo();
    assert.equal(editor.getText(), "items[];");
    assert.equal(editor.getCursorCount(), 2);
    editor.setSelectedBufferRange([inside, inside]);
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[];");
  });

  it("keeps generated markers local to the originating editor when a split edits the buffer", async () => {
    await openPair("worker");
    const other = editor.copy();
    const registration = lumine.textEditors.add(other, { role: "fragment" });
    try {
      other.setCursorBufferPosition(inside);
      await ready(other);
      await other.insertText("]");
      assert.equal(editor.getText(), "items[]];");
      other.undo();
      assert.equal(editor.getText(), "items[];");
      editor.setCursorBufferPosition(inside);
      await ready();
      await editor.insertText("]");
      assert.equal(editor.getText(), "items[];");
    } finally {
      registration.dispose();
      other.destroy();
    }
  });

  it("does not revive a former package instance's closers after reactivation", async () => {
    await openPair("worker");
    editor.getBuffer().delete(closingRange);
    await lumine.packages.deactivatePackage("bracket-matcher");
    await lumine.packages.activatePackage("bracket-matcher");
    editor.undo();
    editor.setCursorBufferPosition(inside);
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[]];");
  });

  it("does not restore markers from the previous grammar", async () => {
    await openPair("worker");
    editor.getBuffer().delete(closingRange);
    await lumine.packages.activatePackage("language-python");
    lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.python");
    editor.undo();
    editor.setCursorBufferPosition(inside);
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[]];");
  });

  it("does not attach a closer after an insertion observer changes the grammar", async () => {
    await openEditor("inline");
    await lumine.packages.activatePackage("language-python");
    const listener = editor.onDidInsertText(({ text }) => {
      if (text !== "[]") return;
      listener.dispose();
      lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.python");
    });
    await editor.insertText("[");
    assert.equal(editor.getText(), "items[];");
    assert.equal(editor.getGrammar().scopeName, "source.python");
    editor.setCursorBufferPosition(inside);
    await ready();
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[]];");
  });
});
