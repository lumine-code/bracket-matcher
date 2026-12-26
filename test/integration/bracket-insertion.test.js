const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture, editorReady } = require("../helpers/bracket-editor");

let editor, buffer, languageMode, waitForMatching, insertTextAndWait;
beforeEach(async (t) => {
  ({ editor, buffer, languageMode, waitForMatching, insertTextAndWait } = await openFixture(t));
});
describe("matching bracket insertion", () => {
  beforeEach(async () => {
    editor.buffer.setText("");
    await editorReady(languageMode);
    lumine.config.set("editor.autoIndent", true);
  });

  describe("when more than one character is inserted", () => {
    it("does not insert a matching bracket", async () => {
      editor.insertText("woah(");
      await editorReady(languageMode);
      assert.equal(editor.buffer.getText(), "woah(");
    });
  });

  describe("when there is a word character after the cursor", () => {
    it("does not insert a matching bracket", () => {
      editor.buffer.setText("ab");
      editor.setCursorBufferPosition([0, 1]);
      editor.insertText("(");

      assert.equal(editor.buffer.getText(), "a(b");
    });
  });

  describe("when autocompleteBrackets configuration is disabled globally", () => {
    it("does not insert a matching bracket", () => {
      lumine.config.set("bracket-matcher.autocompleteBrackets", false);
      editor.buffer.setText("}");
      editor.setCursorBufferPosition([0, 0]);
      editor.insertText("{");
      assert.equal(buffer.lineForRow(0), "{}");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    });
  });

  describe("when autocompleteBrackets configuration is disabled in scope", () => {
    it("does not insert a matching bracket", () => {
      lumine.config.set("bracket-matcher.autocompleteBrackets", true);
      lumine.config.set("bracket-matcher.autocompleteBrackets", false, {
        scopeSelector: ".source.js",
      });
      editor.buffer.setText("}");
      editor.setCursorBufferPosition([0, 0]);
      editor.insertText("{");
      assert.equal(buffer.lineForRow(0), "{}");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    });
  });

  describe("when autocompleteCharacters configuration is set globally", () => {
    it("inserts a matching angle bracket in a grammar without a scoped pair policy", async () => {
      await lumine.packages.activatePackage("language-text");
      editor.setGrammar(lumine.grammars.grammarForScopeName("text.plain"));
      await editor.whenGrammarSettled();
      lumine.config.set("bracket-matcher.autocompleteCharacters", ["<>"]);
      editor.setCursorBufferPosition([0, 0]);
      await editor.insertText("<");
      assert.equal(buffer.lineForRow(0), "<>");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    });
  });

  describe("when autocompleteCharacters configuration is set in scope", () => {
    it("inserts a matching angle bracket", async () => {
      lumine.config.set("bracket-matcher.autocompleteCharacters", ["<>"], {
        scopeSelector: ".source.js",
      });
      editor.setCursorBufferPosition([0, 0]);
      await editor.insertText("<");
      assert.equal(buffer.lineForRow(0), "<>");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    });

    it("emits a buffer change event after the cursor is in place", async () => {
      lumine.config.set("bracket-matcher.autocompleteCharacters", ["<>"], {
        scopeSelector: ".source.js",
      });

      let lastPosition = null;
      editor.getBuffer().onDidChange(() => {
        assert.equal(lastPosition, null);
        lastPosition = editor.getLastCursor().getBufferPosition();
      });

      editor.setCursorBufferPosition([0, 0]);
      await editor.insertText("<");
      assert.deepEqual(lastPosition.serialize(), [0, 1]);
    });
  });

  describe("when there are multiple cursors", () => {
    it("inserts ) at each cursor", () => {
      editor.buffer.setText("()\nab\n[]\n12");
      editor.setCursorBufferPosition([3, 1]);
      editor.addCursorAtBufferPosition([2, 1]);
      editor.addCursorAtBufferPosition([1, 1]);
      editor.addCursorAtBufferPosition([0, 1]);
      editor.insertText(")");

      assert.equal(editor.buffer.getText(), "())\na)b\n[)]\n1)2");
    });
  });

  describe("when there is a non-word character after the cursor", () => {
    it("inserts a closing bracket after an opening bracket is inserted", () => {
      editor.buffer.setText("}");
      editor.setCursorBufferPosition([0, 0]);
      editor.insertText("{");
      assert.equal(buffer.lineForRow(0), "{}}");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    });
  });

  describe("when the cursor is at the end of the line", () => {
    it("inserts a closing bracket after an opening bracket is inserted", () => {
      editor.buffer.setText("");
      editor.insertText("{");
      assert.equal(buffer.lineForRow(0), "{}");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);

      editor.buffer.setText("");
      editor.insertText("(");
      assert.equal(buffer.lineForRow(0), "()");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);

      editor.buffer.setText("");
      editor.insertText("[");
      assert.equal(buffer.lineForRow(0), "[]");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);

      editor.buffer.setText("");
      editor.insertText('"');
      assert.equal(buffer.lineForRow(0), '""');
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);

      editor.buffer.setText("");
      editor.insertText("'");
      assert.equal(buffer.lineForRow(0), "''");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
    });
  });

  describe("when the cursor follows an escape character", () => {
    it("doesn't insert a quote to match the escaped quote and overwrites the end quote", () => {
      editor.buffer.setText("");
      editor.insertText('"');
      editor.insertText("\\");
      editor.insertText('"');
      editor.insertText('"');
      assert.equal(buffer.lineForRow(0), '"\\""');
    });
  });

  describe("when the cursor follows an escape sequence", () => {
    it("inserts a matching quote and overwrites it", () => {
      editor.buffer.setText("");
      editor.insertText('"');
      editor.insertText("\\");
      editor.insertText("\\");
      editor.insertText('"');
      assert.equal(buffer.lineForRow(0), '"\\\\"');
    });
  });

  describe("when the cursor follows a combination of escape characters", () => {
    it("correctly decides whether to match the quote or not", () => {
      editor.buffer.setText("");
      editor.insertText('"');
      editor.insertText("\\");
      editor.insertText("\\");
      editor.insertText("\\");
      editor.insertText('"');
      assert.equal(buffer.lineForRow(0), '"\\\\\\""');

      editor.buffer.setText("");
      editor.insertText('"');
      editor.insertText("\\");
      editor.insertText("\\");
      editor.insertText("\\");
      editor.insertText("\\");
      editor.insertText('"');
      assert.equal(buffer.lineForRow(0), '"\\\\\\\\"');
    });
  });

  describe("when the cursor is on a closing bracket and a closing bracket is inserted", () => {
    describe("when the closing bracket was there previously", () => {
      it("inserts a closing bracket", () => {
        editor.insertText("()x");
        editor.setCursorBufferPosition([0, 1]);
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "())x");
        assert.equal(editor.getCursorBufferPosition().column, 2);
      });
    });

    describe("when the closing bracket was automatically inserted from inserting an opening bracket", () => {
      it("only moves cursor over the closing bracket one time", () => {
        editor.insertText("(");
        assert.equal(buffer.lineForRow(0), "()");
        editor.setCursorBufferPosition([0, 1]);
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "()");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 2]);

        editor.setCursorBufferPosition([0, 1]);
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "())");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 2]);
      });

      it("moves cursor over the closing bracket after other text is inserted", () => {
        editor.insertText("(");
        editor.insertText("ok cool");
        assert.equal(buffer.lineForRow(0), "(ok cool)");
        editor.setCursorBufferPosition([0, 8]);
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "(ok cool)");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 9]);
      });

      it("works with nested brackets", () => {
        editor.insertText("(");
        editor.insertText("1");
        editor.insertText("(");
        editor.insertText("2");
        assert.equal(buffer.lineForRow(0), "(1(2))");
        editor.setCursorBufferPosition([0, 4]);
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "(1(2))");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 5]);
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "(1(2))");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 6]);
      });

      it("works with mixed brackets", () => {
        editor.insertText("(");
        editor.insertText("}");
        assert.equal(buffer.lineForRow(0), "(})");
        editor.insertText(")");
        assert.equal(buffer.lineForRow(0), "(})");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 3]);
      });

      it("closes brackets with the same begin/end character correctly", () => {
        editor.insertText('"');
        editor.insertText("ok");
        assert.equal(buffer.lineForRow(0), '"ok"');
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 3]);
        editor.insertText('"');
        assert.equal(buffer.lineForRow(0), '"ok"');
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 4]);
      });
    });
  });

  describe("when there is text selected on a single line", () => {
    it("wraps the selection with brackets", () => {
      editor.setText("text");
      editor.moveToBottom();
      editor.selectToTop();
      editor.selectAll();
      editor.insertText("(");
      assert.equal(buffer.getText(), "(text)");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 1],
        [0, 5],
      ]);
      assert.ok(editor.getLastSelection().isReversed());
    });

    describe("when the bracket-matcher.wrapSelectionsInBrackets is falsy globally", () => {
      it("does not wrap the selection in brackets", () => {
        lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", false);
        editor.setText("text");
        editor.moveToBottom();
        editor.selectToTop();
        editor.selectAll();
        editor.insertText("(");
        assert.equal(buffer.getText(), "(");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 1],
          [0, 1],
        ]);
      });
    });

    describe("when the bracket-matcher.wrapSelectionsInBrackets is falsy in scope", () => {
      it("does not wrap the selection in brackets", () => {
        lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", true);
        lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", false, {
          scopeSelector: ".source.js",
        });
        editor.setText("text");
        editor.moveToBottom();
        editor.selectToTop();
        editor.selectAll();
        editor.insertText("(");
        assert.equal(buffer.getText(), "(");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 1],
          [0, 1],
        ]);
      });
    });
  });

  describe("when there is text selected on multiple lines", () => {
    it("wraps the selection with brackets", () => {
      editor.insertText("text\nabcd");
      editor.moveToBottom();
      editor.selectToTop();
      editor.selectAll();
      editor.insertText("(");
      assert.equal("(text\nabcd)", buffer.getText());
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 1],
        [1, 4],
      ]);
      assert.ok(editor.getLastSelection().isReversed());
    });

    describe("when there are multiple selections", () => {
      it("wraps each selection with brackets", () => {
        editor.setText("a b\nb c\nc b");
        editor.setSelectedBufferRanges([
          [
            [0, 2],
            [0, 3],
          ],
          [
            [1, 0],
            [1, 1],
          ],
          [
            [2, 2],
            [2, 3],
          ],
        ]);

        editor.insertText('"');
        assert.deepEqual(
          editor.getSelectedBufferRanges().map((range) => range.serialize()),
          [
            [
              [0, 3],
              [0, 4],
            ],
            [
              [1, 1],
              [1, 2],
            ],
            [
              [2, 3],
              [2, 4],
            ],
          ],
        );

        assert.equal(buffer.lineForRow(0), 'a "b"');
        assert.equal(buffer.lineForRow(1), '"b" c');
        assert.equal(buffer.lineForRow(2), 'c "b"');
      });
    });
  });

  describe("when inserting a quote", () => {
    describe("when a word character is before the cursor", () => {
      it("does not automatically insert the closing quote", () => {
        editor.buffer.setText("abc");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), 'abc"');

        editor.buffer.setText("abc");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "abc'");
      });
    });

    describe("when an escape character is before the cursor", () => {
      it("does not automatically insert the closing quote", () => {
        editor.buffer.setText("\\");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '\\"');

        editor.buffer.setText("\\");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "\\'");

        editor.buffer.setText('"\\"');
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '"\\""');

        editor.buffer.setText("\"\\'");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '"\\\'"');

        editor.buffer.setText("'\\\"");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "'\\\"'");

        editor.buffer.setText("'\\'");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "'\\''");
      });
    });

    describe("when an escape sequence is before the cursor", () => {
      it("does not create a new quote pair", () => {
        editor.buffer.setText('"\\\\"');
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '"\\\\""');

        editor.buffer.setText("'\\\\'");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "'\\\\''");
      });
    });

    describe("when a combination of escape characters is before the cursor", () => {
      it("correctly determines whether it is an escape character or sequence", () => {
        editor.buffer.setText("\\\\\\");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '\\\\\\"');

        editor.buffer.setText("\\\\\\");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "\\\\\\'");

        editor.buffer.setText('"\\\\\\"');
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '"\\\\\\""');

        editor.buffer.setText("\"\\\\\\'");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '"\\\\\\\'"');

        editor.buffer.setText("'\\\\\\\"");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "'\\\\\\\"'");

        editor.buffer.setText("'\\\\\\'");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "'\\\\\\''");
      });
    });

    describe("when a quote is before the cursor", () => {
      it("does not automatically insert the closing quote", () => {
        editor.buffer.setText("''");
        editor.moveToEndOfLine();
        editor.insertText("'");
        assert.equal(editor.getText(), "'''");

        editor.buffer.setText('""');
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), '"""');

        editor.buffer.setText("``");
        editor.moveToEndOfLine();
        editor.insertText("`");
        assert.equal(editor.getText(), "```");

        editor.buffer.setText("''");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), "''\"\"");
      });
    });

    describe("when a non word character is before the cursor", () => {
      it("automatically inserts the closing quote", () => {
        editor.buffer.setText("ab@");
        editor.moveToEndOfLine();
        editor.insertText('"');
        assert.equal(editor.getText(), 'ab@""');
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 4]);
      });
    });

    describe("when the cursor is on an empty line", () => {
      it("automatically inserts the closing quote", () => {
        editor.buffer.setText("");
        editor.insertText('"');
        assert.equal(editor.getText(), '""');
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
      });
    });

    describe("when the select option to Editor::insertText is true", () => {
      it("does not automatically insert the closing quote", () => {
        editor.buffer.setText("");
        editor.insertText('"', { select: true });
        assert.equal(editor.getText(), '"');
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
      });
    });

    describe("when the undo option to Editor::insertText is 'skip'", () => {
      it("does not automatically insert the closing quote", () => {
        editor.buffer.setText("");
        editor.insertText('"', { undo: "skip" });
        assert.equal(editor.getText(), '"');
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 1]);
      });
    });
  });

  describe("when return is pressed inside a matching pair", () => {
    it("puts the cursor on the indented empty line", async () => {
      editor.insertText("void main() ");
      editor.insertText("{");
      await editorReady(languageMode);
      assert.equal(editor.getText(), "void main() {}");
      editor.insertNewline();
      await waitForMatching(editor);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 2]);
      assert.equal(buffer.lineForRow(1), "  ");
      assert.equal(buffer.lineForRow(2), "}");

      editor.setText("void main() ");
      editor.insertText("{");
      await editorReady(languageMode);
      assert.equal(editor.getText(), "void main() {}");
      await editor.indentSelectedRows();
      assert.equal(editor.getText(), "  void main() {}");
      await editorReady(languageMode);
      editor.insertNewline();
      await waitForMatching(editor);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 4]);
      assert.equal(buffer.lineForRow(1), "    ");
      assert.equal(buffer.lineForRow(2), "  }");
    });

    describe("when undo is triggered", () => {
      it("removes both newlines", () => {
        editor.insertText("void main() ");
        editor.insertText("{");
        editor.insertNewline();
        editor.undo();
        assert.equal(editor.getText(), "void main() {}");
      });
    });

    describe("when editor.autoIndent is disabled", () => {
      beforeEach(() => {
        lumine.config.set("editor.autoIndent", false);
      });

      it("does not auto-indent the empty line and closing bracket", () => {
        editor.insertText("  void main() ");
        editor.insertText("{");
        assert.equal(editor.getText(), "  void main() {}");
        editor.insertNewline();
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 0]);
        assert.equal(buffer.lineForRow(1), "");
        assert.equal(buffer.lineForRow(2), "}");
      });
    });
  });

  describe("when in language specific scope", () => {
    describe("string interpolation", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-ruby");
        buffer.setPath("foo.rb");
        let languageMode = buffer.getLanguageMode();
        languageMode.useAsyncParsing = false;
        await languageMode.ready;
      });

      it("should insert curly braces inside double-quoted string", async () => {
        editor.insertText("foo = ");
        editor.insertText('"');
        await insertTextAndWait("#");
        assert.equal(editor.getText(), 'foo = "#{}"');
        editor.undo();
        assert.equal(editor.getText(), 'foo = ""');
      });

      it("should not insert curly braces inside single-quoted string", async () => {
        editor.insertText("foo = ");
        editor.insertText("'");
        await insertTextAndWait("#");
        assert.equal(editor.getText(), "foo = '#'");
      });

      it("should insert curly braces inside % string", async () => {
        editor.insertText("foo = %");
        editor.insertText("(");
        await insertTextAndWait("#");
        assert.equal(editor.getText(), "foo = %(#{})");
      });

      it("should not insert curly braces inside non-interpolated % string", async () => {
        editor.insertText("foo = %q");
        editor.insertText("(");
        await insertTextAndWait("#");
        assert.equal(editor.getText(), "foo = %q(#)");
      });

      it("should insert curly braces inside interpolated symbol", async () => {
        editor.insertText("foo = :");
        editor.insertText('"');
        await insertTextAndWait("#");
        assert.equal(editor.getText(), 'foo = :"#{}"');
      });

      it("wraps the selection in the interpolation brackets when the selection is a single line", async () => {
        editor.setText('foo = "a bar"');
        editor.setSelectedBufferRange([
          [0, 9],
          [0, 12],
        ]);

        await insertTextAndWait("#");
        // coffeelint: disable=no_interpolation_in_single_quotes
        assert.equal(editor.getText(), 'foo = "a #{bar}"');
        // coffeelint: enable=no_interpolation_in_single_quotes
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 11],
          [0, 14],
        ]);

        editor.undo();
        assert.equal(editor.getText(), 'foo = "a bar"');
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 9],
          [0, 12],
        ]);
      });

      it("does not wrap the selection in the interpolation brackets when the selection is mutli-line", async () => {
        editor.setText('foo = "a bar"\nfoo = "a bar"');
        editor.setSelectedBufferRange([
          [0, 9],
          [1, 12],
        ]);

        await insertTextAndWait("#");
        assert.equal(editor.getText(), 'foo = "a #{}"');
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 11],
          [0, 11],
        ]);

        editor.undo();
        assert.equal(editor.getText(), 'foo = "a bar"\nfoo = "a bar"');
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 9],
          [1, 12],
        ]);
      });
    });
  });
});
describe("skipping closed brackets", () => {
  beforeEach(() => {
    editor.buffer.setText("");
  });

  it("skips over brackets", () => {
    editor.insertText("(");
    assert.equal(editor.buffer.getText(), "()");
    editor.insertText(")");
    assert.equal(editor.buffer.getText(), "()");
  });

  it("does not skip over brackets that have already been skipped", () => {
    editor.insertText("()");
    editor.moveLeft();
    editor.insertText(")");
    assert.equal(editor.buffer.getText(), "())");
  });

  it("does skip over brackets that have already been skipped when alwaysSkipClosingPairs is set", () => {
    lumine.config.set("bracket-matcher.alwaysSkipClosingPairs", true);
    editor.insertText("()");
    editor.moveLeft();
    editor.insertText(")");
    assert.equal(editor.buffer.getText(), "()");
  });
});
