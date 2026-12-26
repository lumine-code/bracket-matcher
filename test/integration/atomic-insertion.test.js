const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("atomic bracket insertion", () => {
  let editor, execution;
  beforeEach(async () => {
    execution = lumine.grammars.syntaxExecution;
    lumine.grammars.syntaxExecution = "worker";
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("bracket-matcher");
    editor = await lumine.workspace.open();
    editor.update({ autoIndent: true, tabLength: 2, softTabs: true });
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("editor.autoIndent", true);
  });
  afterEach(() => {
    editor?.destroy();
    lumine.grammars.syntaxExecution = execution;
  });
  for (const scenario of [
    {
      name: "Enter between braces",
      text: "if (ok) {}",
      position: [0, 9],
      action: (editor) => editor.insertNewline(),
      expected: "if (ok) {\n  \n}",
      cursor: [1, 2],
    },
    {
      name: "an inserted pair",
      text: "if (ok) {\n  ",
      position: [1, 2],
      action: (editor) => editor.insertText("("),
      expected: "if (ok) {\n  ()",
      cursor: [1, 3],
    },
  ])
    it(`publishes ${scenario.name} with final indentation and cursor`, async (t) => {
      editor.setText(scenario.text);
      lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.js");
      editor.setCursorBufferPosition(scenario.position);
      await editor.whenGrammarSettled();
      // Automatic pairs use exact worker scopes. Test atomic publication once
      // that semantic context is ready; pending scopes deliberately skip edits.
      await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
      editor.getBuffer().clearUndoStack();
      const frames = [],
        publications = [];
      editor.getBuffer().onDidApplyChanges(() =>
        publications.push({
          text: editor.getText(),
          cursor: editor.getCursorBufferPosition().serialize(),
        }),
      );
      const mode = editor.getBuffer().getLanguageMode(),
        prepareInputIndentation = mode.prepareInputIndentation.bind(mode);
      let release, entered;
      const gate = new Promise((resolve) => (release = resolve)),
        ready = new Promise((resolve) => (entered = resolve));
      t.mock.method(mode, "prepareInputIndentation", async (...args) => {
        const result = prepareInputIndentation(...args);
        entered();
        await gate;
        return result;
      });
      const pending = scenario.action(editor);
      try {
        await ready;
        for (let i = 0; i < 5; i++) {
          await new Promise(requestAnimationFrame);
          frames.push(editor.getText());
        }
        assert.deepEqual(frames, Array(5).fill(scenario.text));
        assert.deepEqual(publications, []);
      } finally {
        release();
      }
      await pending;
      assert.deepEqual(publications, [{ text: scenario.expected, cursor: scenario.cursor }]);
      editor.undo();
      assert.equal(editor.getText(), scenario.text);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), scenario.position);
      editor.redo();
      assert.equal(editor.getText(), scenario.expected);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), scenario.cursor);
    });
});
