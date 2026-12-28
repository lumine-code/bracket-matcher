const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

describe("Lifetime and permissions of generated bracket edits", () => {
  let editor, execution, pack;

  beforeEach(async () => {
    execution = lumine.grammars.syntaxExecution;
    await lumine.packages.activatePackage("language-javascript");
    pack = await lumine.packages.activatePackage("bracket-matcher");
    lumine.config.set("editor.autoIndent", true);
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.pairsWithExtraNewline", ["{}"]);
  });

  afterEach(() => {
    editor?.destroy();
    editor = null;
    lumine.grammars.syntaxExecution = execution;
  });

  async function start(t, mode, text, point) {
    lumine.grammars.syntaxExecution = mode;
    const ready = require("../helpers/async-matching")(t, pack);
    editor = await lumine.workspace.open();
    editor.update({ autoIndent: true, tabLength: 2, softTabs: true });
    editor.setText(text);
    lumine.grammars.assignLanguageMode(editor.getBuffer(), "source.js");
    editor.setCursorBufferPosition(point);
    await ready(editor);
    return () => ready(editor);
  }

  for (const mode of ["inline", "worker"]) {
    it(
      "respects the caller's explicit read-only override on an inserted pair and deletion with " +
        mode +
        " syntax",
      async (t) => {
        const ready = await start(t, mode, "run", [0, 3]);
        editor.update({ readOnly: true });
        await editor.insertText("(", { bypassReadOnly: true });
        await ready();
        assert.equal(editor.getText(), "run()");
        assert.equal(editor.getCursorBufferPosition().column, 4);
        await editor.backspace({ bypassReadOnly: true });
        assert.equal(editor.getText(), "run");
        assert.equal(editor.getCursorBufferPosition().column, 3);
        assert.equal(editor.isReadOnly(), true);
      },
    );

    it("keeps an explicit read-only override through Enter with " + mode + " syntax", async (t) => {
      await start(t, mode, "if (ok) {}", [0, 9]);
      editor.update({ readOnly: true });
      await editor.insertNewline({ bypassReadOnly: true });
      await editor.whenGrammarSettled();
      assert.equal(editor.getText(), "if (ok) {\n  \n}");
      assert.equal(editor.isReadOnly(), true);
    });

    it(
      "leaves the cursor alone after a cancelled insertion with " + mode + " syntax",
      async (t) => {
        await start(t, mode, "run", [0, 3]);
        const sub = editor.onWillInsertText(({ cancel }) => cancel());
        t.after(() => sub.dispose());
        await editor.insertText("(");
        assert.equal(editor.getText(), "run");
        assert.equal(editor.getCursorBufferPosition().column, 3);
      },
    );
  }

  for (const newline of [true, false]) {
    it(
      "abandons pending " + (newline ? "newlines" : "pairs") + " when the package deactivates",
      { timeout: 10000 },
      async (t) => {
        const text = newline ? "if (ok) {}" : "if (ok) {\n  ";
        const point = newline ? [0, 9] : [1, 2];
        await start(t, "worker", text, point);
        const mode = editor.getBuffer().getLanguageMode();
        const entered = Promise.withResolvers(),
          release = Promise.withResolvers();
        const prepare = mode.prepareInputIndentation.bind(mode);
        t.mock.method(mode, "prepareInputIndentation", async (...args) => {
          const result = await prepare(...args);
          entered.resolve();
          await release.promise;
          return result;
        });
        const edit = newline ? editor.insertNewline() : editor.insertText("(");
        try {
          await entered.promise;
          await lumine.packages.deactivatePackage("bracket-matcher");
        } finally {
          release.resolve();
        }
        await edit;
        assert.equal(editor.getText(), text);
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), point);
      },
    );
  }
});
