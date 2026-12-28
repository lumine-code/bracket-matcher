const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

describe("Typing through a generated closing bracket with pending scopes", () => {
  let editor, execution, gate;
  beforeEach(async () => {
    execution = lumine.grammars.syntaxExecution;
    lumine.grammars.syntaxExecution = "worker";
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("bracket-matcher");
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.alwaysSkipClosingPairs", false);
    editor = await lumine.workspace.open();
    editor.update({ autoIndent: false });
    editor.setText("const value = items;");
    lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.js");
    editor.setCursorBufferPosition([0, 19]);
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
    gate = Promise.withResolvers();
  });

  afterEach(() => {
    gate?.resolve(null);
    editor?.destroy();
    lumine.grammars.syntaxExecution = execution;
  });

  async function begin(t) {
    await editor.insertText("[");
    assert.equal(editor.getText(), "const value = items[];");
    t.mock.method(editor, "getScopeDescriptorsForBufferPositions", () => gate.promise);
    await editor.insertText("0");
    assert.equal(editor.getText(), "const value = items[0];");
  }

  it("refreshes automatic scopes for a same-text revision without a cursor move", async (t) => {
    const pack = lumine.packages.getActivePackage("bracket-matcher");
    const ready = require("../helpers/async-matching")(t, pack);
    editor.setText("");
    await ready(editor);
    const before = editor.getBuffer().getTextRevision();
    editor.setText("");
    assert.ok(editor.getBuffer().getTextRevision() > before);
    await ready(editor);
    await editor.insertText("[");
    assert.equal(editor.getText(), "[]");
  });

  it("cancels a delayed closing decision on an abort signal", async (t) => {
    await begin(t);
    const controller = new AbortController();
    const closing = editor.insertText("]", { signal: controller.signal });
    controller.abort();
    await closing;
    assert.equal(editor.getText(), "const value = items[0];");
    assert.equal(editor.getCursorBufferPosition().column, 21);
  });

  it("uses the original closing bracket once and keeps the following input in order", async (t) => {
    await begin(t);
    const type = (text) =>
      editor.dispatchTextInput({ kind: "insert", text }, () => editor.insertText(text));
    const closing = type("]");
    const following = type(".value");
    gate.resolve([editor.getRootScopeDescriptor()]);
    await Promise.all([closing, following]);
    assert.equal(editor.getText(), "const value = items[0].value;");
    assert.equal(editor.getCursorBufferPosition().column, 28);
  });

  it("respects a disabled pair when the current scope becomes available", async (t) => {
    await begin(t);
    const closing = editor.insertText("]");
    lumine.config.set("bracket-matcher.autocompleteDisabledCharacters", ["["], {
      scopeSelector: ".source.js",
    });
    gate.resolve([editor.getRootScopeDescriptor()]);
    await closing;
    assert.equal(editor.getText(), "const value = items[0]];");
  });

  it("cancels the pending decision if the user moves the cursor", async (t) => {
    await begin(t);
    const closing = editor.insertText("]");
    editor.setCursorBufferPosition([0, 1]);
    await closing;
    assert.equal(editor.getText(), "const value = items[0];");
    assert.equal(editor.getCursorBufferPosition().column, 1);
  });

  it("forgets a generated closer that was removed and typed again", async () => {
    await editor.insertText("[");
    const position = editor.getCursorBufferPosition();
    const range = [position, position.traverse([0, 1])];
    editor.getBuffer().delete(range);
    editor.getBuffer().insert(position, "]");
    editor.setCursorBufferPosition(position);
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions([position]);
    await editor.insertText("]");
    assert.equal(editor.getText(), "const value = items[]];");
  });

  it("does not mistake a different closer for the original one", async () => {
    await editor.insertText("[");
    const position = editor.getCursorBufferPosition();
    editor.getBuffer().setTextInRange([position, position.traverse([0, 1])], ")");
    editor.setCursorBufferPosition(position);
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions([position]);
    await editor.insertText(")");
    assert.equal(editor.getText(), "const value = items[));");
  });

  it("inserts ordinary text when the pending analysis is unavailable", async (t) => {
    await begin(t);
    const settled = [];
    editor.onDidSettleTextInput((input) => settled.push(input.text));
    const closing = editor.dispatchTextInput({ kind: "insert", text: "]" }, () =>
      editor.insertText("]"),
    );
    gate.resolve(null);
    await closing;
    assert.equal(editor.getText(), "const value = items[0]];");
    assert.deepEqual(settled, ["]"]);
  });

  it("deletes a generated pair in one undoable edit after a fast Backspace", async (t) => {
    await editor.insertText("[");
    editor.getBuffer().clearUndoStack();
    t.mock.method(editor, "getScopeDescriptorsForBufferPositions", () => gate.promise);
    await editor.insertText("0");
    await editor.backspace();
    editor.getBuffer().clearUndoStack();
    const settled = [];
    editor.onDidSettleTextInput(({ kind }) => settled.push(kind));
    const deletion = editor.dispatchTextInput({ kind: "delete" }, () => editor.backspace());
    gate.resolve([editor.getRootScopeDescriptor()]);
    await deletion;
    assert.equal(editor.getText(), "const value = items;");
    assert.deepEqual(settled, ["delete"]);
    editor.undo();
    assert.equal(editor.getText(), "const value = items[];");
  });

  it("keeps Enter between generated braces when the scope arrives later", async (t) => {
    lumine.config.set("bracket-matcher.pairsWithExtraNewline", ["{}"]);
    await editor.insertText("{");
    t.mock.method(editor, "getScopeDescriptorsForBufferPositions", () => gate.promise);
    await editor.insertText("0");
    await editor.backspace();
    const newline = editor.dispatchTextInput({ kind: "insert", text: "\n" }, () =>
      editor.insertNewline(),
    );
    gate.resolve([editor.getRootScopeDescriptor()]);
    await newline;
    assert.equal(editor.getText(), "const value = items{\n\n};");
    assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 0]);
  });

  it("does not claim another closing bracket after an insertion observer moves the cursor", async () => {
    editor.setText("items;\n]");
    editor.setCursorBufferPosition([0, 5]);
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
    const sub = editor.onDidInsertText(({ text }) => {
      if (text === "[]") editor.setCursorBufferPosition([1, 0]);
    });
    await editor.insertText("[");
    sub.dispose();
    assert.equal(editor.getText(), "items[];\n]");
    assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 0]);
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
    await editor.insertText("]");
    assert.equal(editor.getText(), "items[];\n]]");
  });

  it("honors a synchronously cancelled pair operation", async () => {
    const result = await editor.insertText("[", { isCurrent: () => false });
    assert.ok(result == null || result === false);
    assert.equal(editor.getText(), "const value = items;");
    assert.equal(editor.getCursorBufferPosition().column, 19);
  });

  it("does not consume a closing bracket after the input becomes read-only", async (t) => {
    await begin(t);
    const closing = editor.insertText("]");
    editor.update({ readOnly: true });
    gate.resolve([editor.getRootScopeDescriptor()]);
    await closing;
    assert.equal(editor.getCursorBufferPosition().column, 21);
  });

  it("releases a pending close when the editor is destroyed", async (t) => {
    await begin(t);
    const closing = editor.insertText("]");
    editor.destroy();
    await closing;
  });

  it("replaces a selection instead of leaving it behind a closing bracket", async () => {
    await editor.insertText("[");
    await editor.insertText("0");
    editor.setSelectedBufferRange([
      [0, 20],
      [0, 21],
    ]);
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
    await editor.insertText("]");
    assert.equal(editor.getText(), "const value = items[]];");
  });

  it("never claims a closing bracket supplied by the user", async (t) => {
    t.mock.method(editor, "getScopeDescriptorsForBufferPositions", () => gate.promise);
    editor.setText("items[0]");
    editor.setCursorBufferPosition([0, 7]);
    const closing = editor.insertText("]");
    gate.resolve([editor.getRootScopeDescriptor()]);
    await closing;
    assert.equal(editor.getText(), "items[0]]");
  });
});
