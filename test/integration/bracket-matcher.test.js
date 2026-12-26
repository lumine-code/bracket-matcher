const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Point } = require("lumine");

const path = require("path");

async function editorReady(languageMode) {
  await languageMode.atTransactionEnd();
  await languageMode.refresh?.();
}

describe("bracket matching", () => {
  let editorElement, editor, buffer, languageMode;
  let waitForMatching;

  async function dispatchAndWait(...args) {
    const result = await lumine.commands.dispatch(...args);
    await waitForMatching(editor);
    return result;
  }
  async function insertTextAndWait(text) {
    editor.insertText(text);
    await waitForMatching(editor);
  }

  beforeEach(async (t) => {
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);

    globalThis.attachToDOM(lumine.workspace.getElement());

    const pack = await lumine.packages.activatePackage("bracket-matcher");
    waitForMatching = require("../helpers/async-matching")(t, pack);

    await lumine.packages.activatePackage("language-regex");

    await lumine.packages.activatePackage("language-javascript");

    await lumine.packages.activatePackage("language-xml");

    await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.js"));

    editor = lumine.workspace.getActiveTextEditor();
    await editor.getBuffer().getLanguageMode().ready;

    editor = lumine.workspace.getActiveTextEditor();
    editorElement = lumine.views.getView(editor);
    buffer = editor.getBuffer();
    languageMode = buffer.getLanguageMode();
  });

  describe("matching bracket highlighting", () => {
    beforeEach(() => {
      lumine.config.set("bracket-matcher.highlightMatchingLineNumber", true);
    });

    async function expectNoHighlights() {
      await waitForMatching(editor);
      const decorations = editor
        .getHighlightDecorations()
        .filter((decoration) => decoration.properties.class === "bracket-matcher");
      assert.ok(decorations.length === 0);
    }

    async function expectHighlights(startBufferPosition, endBufferPosition) {
      await waitForMatching(editor);
      const decorations = editor
        .getHighlightDecorations()
        .filter((decoration) => decoration.properties.class === "bracket-matcher");
      const gutterDecorations = editor
        .getLineNumberDecorations()
        .filter((gutterDecoration) => gutterDecoration.properties.class === "bracket-matcher");

      startBufferPosition = Point.fromObject(startBufferPosition);
      endBufferPosition = Point.fromObject(endBufferPosition);
      if (startBufferPosition.isGreaterThan(endBufferPosition)) {
        [startBufferPosition, endBufferPosition] = [endBufferPosition, startBufferPosition];
      }
      decorations.sort((a, b) => a.getMarker().compare(b.getMarker()));
      gutterDecorations.sort((a, b) => a.getMarker().compare(b.getMarker()));

      assert.equal(decorations.length, 2);
      assert.equal(gutterDecorations.length, 2);

      assert.deepEqual(decorations[0].marker.getStartBufferPosition(), startBufferPosition);
      assert.deepEqual(decorations[1].marker.getStartBufferPosition(), endBufferPosition);

      assert.deepEqual(gutterDecorations[0].marker.getStartBufferPosition(), startBufferPosition);
      assert.deepEqual(gutterDecorations[1].marker.getStartBufferPosition(), endBufferPosition);
    }

    it("updates bracket matching once when a multi-selection moves", (testContext) => {
      editor.setSelectedBufferRanges([
        [
          [0, 0],
          [0, 0],
        ],
        [
          [1, 0],
          [1, 0],
        ],
        [
          [2, 0],
          [2, 0],
        ],
      ]);
      const mainModule = lumine.packages.getActivePackage("bracket-matcher").mainModule;
      const didChange = testContext.mock.fn();
      const subscription = mainModule.provideBracketMatcher().observe(didChange);

      editor.selectRight();

      subscription.dispose();
      assert.equal(didChange.mock.callCount(), 1);
    });

    it("underlines the bracket text instead of the full-height highlight regions", async () => {
      editor.update({ mini: true });
      editor.setText("[m]");
      editor.setCursorBufferPosition([0, 0]);
      editorElement.classList.add("is-focused");
      await waitForMatching(editor);
      await editorElement.getComponent().getNextUpdatePromise();

      const bracketText = editorElement.querySelectorAll(".line .bracket-matcher");
      assert.deepEqual(
        Array.from(bracketText, (element) => element.textContent),
        ["[", "]"],
      );
      for (const element of bracketText) {
        const style = getComputedStyle(element);
        assert.ok(style.textDecorationLine.includes("underline"));
        assert.notEqual(style.textUnderlineOffset, "auto");
        assert.equal(style.textDecorationSkipInk, "none");
      }

      const regions = editorElement.querySelectorAll(".highlight.bracket-matcher .region");
      assert.equal(regions.length, 2);
      for (const region of regions) {
        assert.equal(getComputedStyle(region).borderBottomStyle, "none");
      }
    });

    it("draws normal editor underlines at the bottom of the line height", async () => {
      editor.update({ mini: false });
      editor.setText("[m]");
      editor.setCursorBufferPosition([0, 0]);
      editorElement.classList.add("is-focused");
      await waitForMatching(editor);
      editorElement.getComponent().updateSync();
      editorElement.removeAttribute("mini");

      const lineBottom = editorElement.querySelector(".line").getBoundingClientRect().bottom;
      const regions = editorElement.querySelectorAll(".highlight.bracket-matcher .region");
      assert.equal(regions.length, 2);
      for (const region of regions) {
        assert.equal(getComputedStyle(region).borderBottomStyle, "solid");
        assert.equal(region.getBoundingClientRect().bottom, lineBottom);
      }
    });

    it("matches nested brackets in the plain-text grammar", async () => {
      await lumine.packages.activatePackage("language-text");
      editor.setGrammar(lumine.grammars.grammarForScopeName("text.plain"));
      editor.setText("plain (outer (inner) tail)");
      await editor.whenGrammarSettled();

      editor.setCursorBufferPosition([0, 6]);
      await expectHighlights([0, 6], [0, 25]);

      editor.setCursorBufferPosition([0, 13]);
      await expectHighlights([0, 13], [0, 19]);

      editor.setCursorBufferPosition([0, 26]);
      await expectHighlights([0, 25], [0, 6]);

      editor.setCursorBufferPosition([0, 13]);
      await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
      assert.deepEqual(editor.getCursorBufferPosition(), Point(0, 20));
    });

    describe("when the cursor is before a starting pair", () => {
      it("highlights the starting pair and ending pair", async () => {
        editor.moveToEndOfLine();
        editor.moveLeft();
        await expectHighlights([0, 28], [12, 0]);
      });
    });

    describe("when the cursor is after a starting pair", () => {
      it("highlights the starting pair and ending pair", async () => {
        editor.moveToEndOfLine();
        await expectHighlights([0, 28], [12, 0]);
      });
    });

    describe("when the cursor is before an ending pair", () => {
      it("highlights the starting pair and ending pair", async () => {
        editor.moveToBottom();
        editor.moveLeft();
        editor.moveLeft();
        await expectHighlights([12, 0], [0, 28]);
      });
    });

    describe("when closing multiple pairs", () => {
      it("always highlights the inner pair", async () => {
        editor.setCursorBufferPosition([8, 53]);
        await expectHighlights([8, 53], [8, 47]);
        editor.moveRight();
        await expectHighlights([8, 53], [8, 47]);
        editor.moveRight();
        await expectHighlights([8, 54], [8, 42]);
      });
    });

    describe("when opening multiple pairs", () => {
      it("always highlights the inner pair", async () => {
        editor.setText("((1 + 1) * 2)");
        editor.setCursorBufferPosition([0, 0]);
        await expectHighlights([0, 0], [0, 12]);
        editor.moveRight();
        await expectHighlights([0, 1], [0, 7]);
        editor.moveRight();
        await expectHighlights([0, 1], [0, 7]);
      });
    });

    describe("when the cursor is after an ending pair", () => {
      it("highlights the starting pair and ending pair", async () => {
        editor.moveToBottom();
        editor.moveLeft();
        await expectHighlights([12, 0], [0, 28]);
      });
    });

    describe("when there are unpaired brackets", () => {
      it("highlights the correct start/end pairs", async () => {
        editor.setText("(()");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectNoHighlights();

        editor.setCursorBufferPosition([0, 1]);
        await expectHighlights([0, 1], [0, 2]);

        editor.setCursorBufferPosition([0, 2]);
        await expectHighlights([0, 1], [0, 2]);

        editor.setText("())");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectHighlights([0, 0], [0, 1]);

        editor.setCursorBufferPosition([0, 1]);
        await expectHighlights([0, 0], [0, 1]);

        editor.setCursorBufferPosition([0, 2]);
        await expectHighlights([0, 1], [0, 0]);

        editor.setCursorBufferPosition([0, 3]);
        await expectNoHighlights();
      });
    });

    describe("when there are commented brackets", () => {
      it("highlights the correct start/end pairs", async () => {
        editor.setText("(//)");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectNoHighlights();

        editor.setCursorBufferPosition([0, 2]);
        await expectNoHighlights();

        editor.setCursorBufferPosition([0, 3]);
        await expectNoHighlights();

        editor.setText("{/*}*/");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectNoHighlights();

        editor.setCursorBufferPosition([0, 2]);
        await expectNoHighlights();

        editor.setCursorBufferPosition([0, 3]);
        await expectNoHighlights();

        editor.setText("[/*]*/]");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectHighlights([0, 0], [0, 6]);

        editor.setCursorBufferPosition([0, 6]);
        await expectHighlights([0, 6], [0, 0]);

        editor.setCursorBufferPosition([0, 2]);
        await expectNoHighlights();
      });
    });

    describe("when there are quoted brackets", () => {
      it("highlights the correct start/end pairs", async () => {
        editor.setText("(')')");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectHighlights([0, 0], [0, 4]);

        editor.setCursorBufferPosition([0, 5]);
        await expectHighlights([0, 4], [0, 0]);

        editor.setCursorBufferPosition([0, 2]);
        await expectNoHighlights();

        editor.setText('["]"]');
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectHighlights([0, 0], [0, 4]);

        editor.setCursorBufferPosition([0, 5]);
        await expectHighlights([0, 4], [0, 0]);

        editor.setCursorBufferPosition([0, 2]);
        await expectNoHighlights();
      });
    });

    describe("when there are brackets inside code embedded in a string", () => {
      it("highlights the correct start/end pairs", async () => {
        editor.setText("(`${(1+1)}`)");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectHighlights([0, 0], [0, 11]);

        editor.setCursorBufferPosition([0, 12]);
        await expectHighlights([0, 11], [0, 0]);

        editor.setCursorBufferPosition([0, 4]);
        await expectHighlights([0, 4], [0, 8]);
      });
    });

    describe("when there are brackets inside a string inside code embedded in a string", () => {
      it("highlights the correct start/end pairs", async () => {
        editor.setText("(`${('(1+1)')}`)");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectHighlights([0, 0], [0, 15]);

        editor.setCursorBufferPosition([0, 16]);
        await expectHighlights([0, 15], [0, 0]);

        editor.setCursorBufferPosition([0, 6]);
        await expectNoHighlights();
      });
    });

    describe("when there are brackets in regular expressions", () => {
      it("highlights the correct start/end pairs", async () => {
        editor.setText("(/[)]/)");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await conditionPromise(() =>
          editor
            .scopeDescriptorForBufferPosition([0, 2])
            .getScopesArray()
            .some((scope) => scope.includes("regexp")),
        );
        await expectHighlights([0, 0], [0, 6]);

        editor.setCursorBufferPosition([0, 7]);
        await expectHighlights([0, 6], [0, 0]);

        editor.setCursorBufferPosition([0, 3]);
        await expectHighlights([0, 2], [0, 4]);
      });
    });

    describe("when the start character and end character of the pair are equivalent", () => {
      it("does not attempt to highlight pairs", async () => {
        editor.setText("'hello'");
        editor.setCursorBufferPosition([0, 0]);
        await editorReady(languageMode);
        await expectNoHighlights();
      });
    });

    describe("when the cursor is moved off a pair", () => {
      it("removes the starting pair and ending pair highlights", async () => {
        editor.moveToEndOfLine();
        await expectHighlights([0, 28], [12, 0]);

        editor.moveToBeginningOfLine();
        await expectNoHighlights();
      });
    });

    describe("when the pair moves", () => {
      it("repositions the highlights", async () => {
        editor.moveToEndOfLine();
        editor.moveLeft();
        await expectHighlights([0, 28], [12, 0]);

        editor.deleteToBeginningOfLine();
        await editorReady(languageMode);
        await expectHighlights([0, 0], [12, 0]);
      });
    });

    describe("pair balancing", () =>
      describe("when a second starting pair preceeds the first ending pair", () => {
        it("advances to the second ending pair", async () => {
          editor.setCursorBufferPosition([8, 42]);
          await expectHighlights([8, 42], [8, 54]);
        });
      }));

    describe("when a cursor is added or destroyed", () => {
      it("updates the highlights to use the new cursor", async () => {
        editor.setCursorBufferPosition([9, 0]);
        await expectNoHighlights();

        editor.addCursorAtBufferPosition([0, 29]);
        await expectHighlights([0, 28], [12, 0]);

        editor.addCursorAtBufferPosition([0, 4]);
        await expectNoHighlights();

        editor.getLastCursor().destroy();
        await expectHighlights([0, 28], [12, 0]);
      });
    });

    describe("when highlightMatchingLineNumber config is disabled", () => {
      it("does not highlight the gutter", () => {
        lumine.config.set("bracket-matcher.highlightMatchingLineNumber", false);
        editor.moveToEndOfLine();
        editor.moveLeft();
        const gutterDecorations = editor
          .getLineNumberDecorations()
          .filter((gutterDecoration) => gutterDecoration.properties.class === "bracket-matcher");
        assert.ok(gutterDecorations.length === 0);
      });
    });

    describe("when the cursor moves off (clears) a selection next to a starting or ending pair", () => {
      it("highlights the starting pair and ending pair", async () => {
        editor.moveToEndOfLine();
        editor.selectLeft();
        editor.getLastCursor().clearSelection();
        await expectHighlights([0, 28], [12, 0]);
      });
    });

    forEachLanguageWithTags((scopeName) => {
      describe(`${scopeName} tag matching`, () => {
        beforeEach(async () => {
          await lumine.packages.activatePackage("language-html");
          await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));
          editor = lumine.workspace.getActiveTextEditor();
          editorElement = lumine.views.getView(editor);
          buffer = editor.buffer;
          lumine.grammars.assignLanguageMode(buffer, scopeName);
          languageMode = buffer.getLanguageMode();
          languageMode.useAsyncParsing = false;
          languageMode.useAsyncIndent = false;
          await languageMode.ready;
        });

        describe("when on an opening tag", () => {
          it("highlights the opening and closing tag", async () => {
            buffer.setText(`\
<test>
  <test>text</test>
  <!-- </test> -->
</test>\
`);

            editor.setCursorBufferPosition([0, 0]);
            await editorReady(languageMode);
            await expectHighlights([0, 1], [3, 2]);

            editor.setCursorBufferPosition([0, 1]);
            await expectHighlights([0, 1], [3, 2]);
          });
        });

        describe("when on a closing tag", () => {
          it("highlights the opening and closing tag", async () => {
            buffer.setText(`\
<test>
  <!-- <test> -->
  <test>text</test>
</test>\
`);

            editor.setCursorBufferPosition([3, 0]);
            await editorReady(languageMode);
            await expectHighlights([3, 2], [0, 1]);

            editor.setCursorBufferPosition([3, 2]);
            await expectHighlights([3, 2], [0, 1]);

            buffer.setText(`\
<test>
  <test>text</test>
  <test>text</test>
</test>\
`);

            editor.setCursorBufferPosition([1, Infinity]);
            await editorReady(languageMode);
            await expectHighlights([1, 14], [1, 3]);

            editor.setCursorBufferPosition([2, Infinity]);
            await expectHighlights([2, 14], [2, 3]);
          });

          it("highlights the correct opening tag, skipping self-closing tags", async () => {
            buffer.setText(`\
<test>
  <test />
</test>\
`);

            editor.setCursorBufferPosition([2, Infinity]);
            await editorReady(languageMode);
            await expectHighlights([2, 2], [0, 1]);
          });
        });

        describe("when on a self-closing tag", () => {
          it("highlights only the self-closing tag", async () => {
            buffer.setText(`\
<test>
  <test />
</test>\
`);

            editor.setCursorBufferPosition([1, Infinity]);
            await editorReady(languageMode);
            await expectHighlights([1, 3], [1, 3]);
          });

          it("highlights a self-closing tag without a space", async () => {
            buffer.setText(`\
<test>
  <test/>
</test>\
`);

            editor.setCursorBufferPosition([1, Infinity]);
            await editorReady(languageMode);
            await expectHighlights([1, 3], [1, 3]);
          });

          it("highlights a self-closing tag with many spaces", async () => {
            buffer.setText(`\
<test>
  <test          />
</test>\
`);

            editor.setCursorBufferPosition([1, Infinity]);
            await editorReady(languageMode);
            await expectHighlights([1, 3], [1, 3]);
          });

          it("does not catastrophically backtrack when many attributes are present (regression)", async () => {
            // https://github.com/atom/bracket-matcher/issues/303

            buffer.setText(`\
<div style="display: flex; width: 500px; height: 100px; background: blue">
  <div style="min-width: 1em; background: red">
    <div style="background: yellow; position: absolute; left: 0; right: 0; height: 20px" />
  </div>
</div>\
`);

            editor.setCursorBufferPosition([0, 6]);
            await editorReady(languageMode);
            await expectHighlights([0, 1], [4, 2]);

            editor.setCursorBufferPosition([1, 6]);
            await expectHighlights([1, 3], [3, 4]);

            editor.setCursorBufferPosition([2, 6]);
            await expectHighlights([2, 5], [2, 5]);

            editor.setCursorBufferPosition([3, 6]);
            await expectHighlights([3, 4], [1, 3]);

            editor.setCursorBufferPosition([4, 6]);
            await expectHighlights([4, 2], [0, 1]);
          });
        });

        describe("when the tag spans multiple lines", () => {
          it("highlights the opening and closing tag", async () => {
            buffer.setText(`\
<div>
  <div class="test"
    title="test"
  >
    <div>test</div>
  </div>
</div
>\
`);

            editor.setCursorBufferPosition([0, 1]);
            await editorReady(languageMode);
            await expectHighlights([0, 1], [6, 2]);
            editor.setCursorBufferPosition([6, 2]);
            await expectHighlights([6, 2], [0, 1]);
          });
        });

        describe("when the tag has attributes", () => {
          it("highlights the opening and closing tags", async () => {
            buffer.setText(`\
<test a="test">
  text
</test>\
`);

            editor.setCursorBufferPosition([2, 2]);
            await editorReady(languageMode);
            await expectHighlights([2, 2], [0, 1]);

            editor.setCursorBufferPosition([0, 7]);
            await expectHighlights([0, 1], [2, 2]);
          });
        });

        describe("when the tag has an attribute with a value of '/'", () => {
          it("highlights the opening and closing tags", async () => {
            buffer.setText(`\
<test a="/">
  text
</test>\
`);

            editor.setCursorBufferPosition([2, 2]);
            await editorReady(languageMode);
            await expectHighlights([2, 2], [0, 1]);

            editor.setCursorBufferPosition([0, 7]);
            await expectHighlights([0, 1], [2, 2]);
          });
        });

        describe("when the opening and closing tags are on the same line", () => {
          it("highlight the opening and closing tags", async () => {
            buffer.setText("<test>text</test>");

            editor.setCursorBufferPosition([0, 2]);
            await editorReady(languageMode);
            await expectHighlights([0, 1], [0, 12]);

            editor.setCursorBufferPosition([0, 12]);
            await expectHighlights([0, 12], [0, 1]);
          });
        });

        describe("when the closing tag is missing", () => {
          it("does not highlight anything", async () => {
            buffer.setText("<test>\ntext\n");
            editor.setCursorBufferPosition([0, 10]);
            await editorReady(languageMode);
            await expectNoHighlights();
          });
        });

        describe("when between the opening and closing tag", () => {
          it("does not highlight anything", async () => {
            buffer.setText("<div>\nhi\n</div>\n");
            editor.setCursorBufferPosition([1, 0]);
            await editorReady(languageMode);
            await expectNoHighlights();
          });
        });
      });
    });
  });

  describe("when bracket-matcher:go-to-matching-bracket is triggered", () => {
    it("does not forward a mini-editor target to the active file editor", async () => {
      const miniEditor = lumine.workspace.buildTextEditor({ mini: true });
      const miniElement = lumine.views.getView(miniEditor);
      lumine.workspace.getElement().appendChild(miniElement);
      miniEditor.setText("{}");
      miniEditor.setCursorBufferPosition([0, 0]);
      editor.moveToEndOfLine();
      editor.moveLeft();
      const position = editor.getCursorBufferPosition();

      try {
        assert.equal(
          lumine.commands.canDispatch(miniElement, "bracket-matcher:go-to-matching-bracket"),
          false,
        );
        await dispatchAndWait(miniElement, "bracket-matcher:go-to-matching-bracket");

        assert.deepEqual(editor.getCursorBufferPosition(), position);
        assert.deepEqual(miniEditor.getCursorBufferPosition().serialize(), [0, 0]);
      } finally {
        miniEditor.destroy();
      }
    });

    describe("when the cursor is before the starting pair", () => {
      it("moves the cursor to after the ending pair", async () => {
        editor.moveToEndOfLine();
        editor.moveLeft();
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [12, 1]);
      });
    });

    describe("when the cursor is after the starting pair", () => {
      it("moves the cursor to before the ending pair", async () => {
        editor.moveToEndOfLine();
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [12, 0]);
      });
    });

    describe("when the cursor is before the ending pair", () => {
      it("moves the cursor to after the starting pair", async () => {
        editor.setCursorBufferPosition([12, 0]);
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 29]);
      });
    });

    describe("when the cursor is after the ending pair", () => {
      it("moves the cursor to before the starting pair", async () => {
        editor.setCursorBufferPosition([12, 1]);
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 28]);
      });
    });

    describe("when the cursor is not adjacent to a pair", () => {
      describe("when within a `{}` pair", () => {
        it("moves the cursor to before the enclosing brace", async () => {
          editor.setCursorBufferPosition([11, 2]);
          await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
          assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 28]);
        });
      });

      describe("when within a `()` pair", () => {
        it("moves the cursor to before the enclosing brace", async () => {
          editor.setCursorBufferPosition([2, 14]);
          await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
          assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 7]);
        });
      });

      forEachLanguageWithTags((scopeName) => {
        describe(`in ${scopeName} files`, () => {
          // Tag matching reads scopes, and a Tree-sitter grammar has none to
          // give until its first parse finishes. Dispatching before that just
          // leaves the cursor where it was, which is indistinguishable from
          // tag matching being broken.
          beforeEach(async () => {
            await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));

            editor = lumine.workspace.getActiveTextEditor();
            editorElement = lumine.views.getView(editor);
            buffer = editor.buffer;
            lumine.grammars.assignLanguageMode(buffer, scopeName);
            const languageMode = buffer.getLanguageMode();
            languageMode.useAsyncParsing = false;
            languageMode.useAsyncIndent = false;
            await languageMode.ready;
          });

          describe("when within a <tag></tag> pair", () => {
            it("moves the cursor to the starting tag", async () => {
              editor.setCursorBufferPosition([5, 10]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [4, 9]);
            });
          });

          describe("when on a starting <tag>", () => {
            it("moves the cursor to the end </tag>", async () => {
              editor.setCursorBufferPosition([1, 2]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 2]);

              editor.setCursorBufferPosition([1, 3]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 4]);

              editor.setCursorBufferPosition([1, 4]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 5]);

              editor.setCursorBufferPosition([1, 5]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 6]);

              editor.setCursorBufferPosition([1, 6]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 7]);

              editor.setCursorBufferPosition([1, 7]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 8]);

              editor.setCursorBufferPosition([1, 8]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 8]);

              editor.setCursorBufferPosition([1, 9]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 8]);

              editor.setCursorBufferPosition([1, 10]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 8]);

              editor.setCursorBufferPosition([1, 16]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [15, 8]);
            });
          });

          describe("when on an ending </tag>", () => {
            it("moves the cursor to the start <tag>", async () => {
              editor.setCursorBufferPosition([15, 2]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 2]);

              editor.setCursorBufferPosition([15, 3]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 3]);

              editor.setCursorBufferPosition([15, 4]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 3]);

              editor.setCursorBufferPosition([15, 5]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 4]);

              editor.setCursorBufferPosition([15, 6]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 5]);

              editor.setCursorBufferPosition([15, 7]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 6]);

              editor.setCursorBufferPosition([15, 8]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 7]);

              editor.setCursorBufferPosition([15, 9]);
              await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
              assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 7]);
            });
          });
        });
      });
    });
  });

  describe("when bracket-matcher:go-to-enclosing-bracket is triggered", () => {
    describe("when within a `{}` pair", () => {
      it("moves the cursor to before the enclosing brace", async () => {
        editor.setCursorBufferPosition([11, 2]);
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-enclosing-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 28]);
      });
    });

    describe("when within a `()` pair", () => {
      it("moves the cursor to before the enclosing brace", async () => {
        editor.setCursorBufferPosition([2, 14]);
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-enclosing-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 7]);
      });
    });

    describe("when not within a pair", () => {
      it("does not do anything", async () => {
        editor.setCursorBufferPosition([0, 3]);
        await dispatchAndWait(editorElement, "bracket-matcher:go-to-enclosing-bracket");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 3]);
      });
    });
  });

  describe("when bracket-match:select-inside-brackets is triggered", () => {
    describe("when the cursor on the left side of a bracket", () => {
      it("selects the text inside the brackets", async () => {
        editor.setCursorBufferPosition([0, 28]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 29],
          [12, 0],
        ]);
      });
    });

    describe("when the cursor on the right side of a bracket", () => {
      it("selects the text inside the brackets", async () => {
        editor.setCursorBufferPosition([1, 30]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [1, 30],
          [9, 2],
        ]);
      });
    });

    describe("when the cursor is inside the brackets", () => {
      it("selects the text for the closest outer brackets", async () => {
        editor.setCursorBufferPosition([6, 6]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [4, 29],
          [7, 4],
        ]);
      });
    });

    describe("when there are no brackets or tags", () => {
      it("does not catastrophically backtrack (regression)", async () => {
        buffer.setText(`${"a".repeat(500)}\n`.repeat(500));
        editor.setCursorBufferPosition([0, 500]);

        const start = Date.now();
        await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 500],
          [0, 500],
        ]);
        assert.ok(Date.now() - start < 5000);
      });
    });

    it("does not error when a bracket is already highlighted (regression)", async () => {
      lumine.grammars.assignLanguageMode(editor, null);
      editor.setText("(ok)");
      editor.selectAll();
      await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
    });

    describe("when there are multiple cursors", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-gfm");
        await lumine.workspace.open(
          path.join(__dirname, "../../spec/fixtures", "multiplecursor.md"),
        );
        editor = lumine.workspace.getActiveTextEditor();
        editorElement = lumine.views.getView(editor);
        await editor.languageMode.ready;
        await editor.languageMode.atTransactionEnd();
      });
      it("selects text inside the multiple cursors", async () => {
        editor.addCursorAtBufferPosition([0, 6]);
        editor.addCursorAtBufferPosition([1, 6]);
        editor.addCursorAtBufferPosition([2, 6]);
        editor.addCursorAtBufferPosition([3, 6]);
        editor.addCursorAtBufferPosition([4, 6]);

        await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");

        const selectedRanges = editor.getSelectedBufferRanges().map((range) => range.serialize());
        assert.equal(selectedRanges.length, 6);
        assert.deepEqual(selectedRanges, [
          [
            [0, 0],
            [0, 0],
          ],
          [
            [0, 1],
            [0, 7],
          ],
          [
            [1, 1],
            [1, 15],
          ],
          [
            [2, 1],
            [2, 19],
          ],
          [
            [3, 1],
            [3, 13],
          ],
          [
            [4, 1],
            [4, 15],
          ],
        ]);
      });
    });

    forEachLanguageWithTags((scopeName) => {
      describe(`${scopeName} tag matching`, () => {
        // As above: wait for the parse. This block also never assigned
        // scopeName, so both iterations were testing whichever grammar
        // sample.xml happened to select, rather than the two named ones.
        beforeEach(async () => {
          await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));

          editor = lumine.workspace.getActiveTextEditor();
          editorElement = lumine.views.getView(editor);
          buffer = editor.buffer;
          lumine.grammars.assignLanguageMode(buffer, scopeName);
          const languageMode = buffer.getLanguageMode();
          languageMode.useAsyncParsing = false;
          languageMode.useAsyncIndent = false;
          await languageMode.ready;
        });

        describe("when the cursor is on a starting tag", () => {
          it("selects the text inside the starting/closing tag", async () => {
            editor.setCursorBufferPosition([4, 9]);
            await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
            assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
              [4, 13],
              [6, 8],
            ]);
          });
        });

        describe("when the cursor is on an ending tag", () => {
          it("selects the text inside the starting/closing tag", async () => {
            editor.setCursorBufferPosition([14, 9]);
            await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
            assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
              [10, 9],
              [14, 4],
            ]);
          });
        });

        describe("when the cursor is inside a tag", () => {
          it("selects the text inside the starting/closing tag", async () => {
            editor.setCursorBufferPosition([12, 8]);
            await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
            assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
              [11, 11],
              [13, 6],
            ]);
          });
        });

        it("does not select attributes inside tags", async () => {
          editor.setCursorBufferPosition([1, 10]);
          await dispatchAndWait(editorElement, "bracket-matcher:select-inside-brackets");
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [1, 17],
            [15, 2],
          ]);
        });
      });
    });
  });

  describe("when bracket-matcher:remove-matching-brackets is triggered", () => {
    describe("when the cursor is not in front of any pair", () => {
      it("performs a regular backspace action", async () => {
        editor.setCursorBufferPosition([0, 1]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(editor.lineTextForBufferRow(0), "ar quicksort = function () {");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 0]);
      });
    });

    describe("when the cursor is at the beginning of a line", () => {
      it("performs a regular backspace action", async () => {
        editor.setCursorBufferPosition([12, 0]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(
          editor.lineTextForBufferRow(11),
          "  return sort(Array.apply(this, arguments));};",
        );
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 44]);
      });
    });

    describe("when the cursor is on the left side of a starting pair", () => {
      it("performs a regular backspace action", async () => {
        editor.setCursorBufferPosition([0, 28]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(editor.lineTextForBufferRow(0), "var quicksort = function (){");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 27]);
      });
    });

    describe("when the cursor is on the left side of an ending pair", () => {
      it("performs a regular backspace action", async () => {
        editor.setCursorBufferPosition([7, 4]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(editor.lineTextForBufferRow(7), "  }");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [7, 2]);
      });
    });

    describe("when the cursor is on the right side of a starting pair, the ending pair on another line", () => {
      it("removes both pairs", async () => {
        editor.setCursorBufferPosition([0, 29]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(editor.lineTextForBufferRow(0), "var quicksort = function () ");
        assert.deepEqual(editor.lineTextForBufferRow(12), ";");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 28]);
      });
    });

    describe("when the cursor is on the right side of an ending pair, the starting pair on another line", () => {
      it("removes both pairs", async () => {
        editor.setCursorBufferPosition([7, 5]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(editor.lineTextForBufferRow(4), "    while(items.length > 0) ");
        assert.deepEqual(editor.lineTextForBufferRow(7), "    ");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [7, 4]);
      });
    });

    describe("when the cursor is on the right side of a starting pair, the ending pair on the same line", () => {
      it("removes both pairs", async () => {
        editor.setCursorBufferPosition([11, 14]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(
          editor.lineTextForBufferRow(11),
          "  return sortArray.apply(this, arguments);",
        );
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 13]);
      });
    });

    describe("when the cursor is on the right side of an ending pair, the starting pair on the same line", () => {
      it("removes both pairs", async () => {
        editor.setCursorBufferPosition([11, 43]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(
          editor.lineTextForBufferRow(11),
          "  return sortArray.apply(this, arguments);",
        );
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 41]);
      });
    });

    describe("when a starting pair is selected", () => {
      it("removes both pairs", async () => {
        editor.setSelectedBufferRange([
          [11, 13],
          [11, 14],
        ]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(
          editor.lineTextForBufferRow(11),
          "  return sortArray.apply(this, arguments);",
        );
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 13]);
      });
    });

    describe("when an ending pair is selected", () => {
      it("removes both pairs", async () => {
        editor.setSelectedBufferRange([
          [11, 42],
          [11, 43],
        ]);
        await dispatchAndWait(editorElement, "bracket-matcher:remove-matching-brackets");
        assert.deepEqual(
          editor.lineTextForBufferRow(11),
          "  return sortArray.apply(this, arguments);",
        );
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [11, 41]);
      });
    });
  });

  describe("removing brackets from a selection", () => {
    beforeEach(() => {
      editor.buffer.setText("");
    });

    describe("when selection is not a matching pair of brackets", () => {
      it("does not change the text", async () => {
        editor.insertText('"woah(');
        editor.selectAll();
        await dispatchAndWait(editorElement, "bracket-matcher:remove-brackets-from-selection");
        assert.equal(editor.buffer.getText(), '"woah(');
      });
    });

    describe("when selecting a matching pair of brackets", () => {
      describe("on the same line", () => {
        beforeEach(async () => {
          editor.buffer.setText('it "does something", :meta => true');
          editor.setSelectedBufferRange([
            [0, 3],
            [0, 19],
          ]);
          await dispatchAndWait(editorElement, "bracket-matcher:remove-brackets-from-selection");
        });

        it("removes the brackets", () => {
          assert.equal(editor.buffer.getText(), "it does something, :meta => true");
        });

        it("selects the newly unbracketed text", () => {
          assert.equal(editor.getSelectedText(), "does something");
        });
      });

      describe("on separate lines", () => {
        beforeEach(async () => {
          editor.buffer.setText('it ("does something" do\nend)');
          editor.setSelectedBufferRange([
            [0, 3],
            [1, 4],
          ]);
          await dispatchAndWait(editorElement, "bracket-matcher:remove-brackets-from-selection");
        });

        it("removes the brackets", () => {
          assert.equal(editor.buffer.getText(), 'it "does something" do\nend');
        });

        it("selects the newly unbracketed text", () => {
          assert.equal(editor.getSelectedText(), '"does something" do\nend');
        });
      });
    });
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

  describe("bracket-matcher:close-tag", () => {
    beforeEach(async () => {
      await lumine.packages.activatePackage("language-html");
      await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.html"));

      editor = lumine.workspace.getActiveTextEditor();
      editorElement = lumine.views.getView(editor);
      buffer = editor.buffer;
    });

    it("closes the first unclosed tag", async () => {
      editor.setText("<p><a>");
      editor.setCursorBufferPosition([0, 6]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 10]);
      assert.deepEqual(
        editor.getTextInRange([
          [0, 6],
          [0, 10],
        ]),
        "</a>",
      );
    });

    it("closes the following unclosed tags if called repeatedly", async () => {
      editor.setText("<p><a>");
      editor.setCursorBufferPosition([0, 6]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 14]);
      assert.deepEqual(
        editor.getTextInRange([
          [0, 10],
          [0, 14],
        ]),
        "</p>",
      );
    });

    it("does not close any tag if no unclosed tag can be found at the insertion point", async () => {
      editor.setText("<root><div></div></root>");
      editor.setCursorBufferPosition([0, 11]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 11]);
      assert.equal(editor.getText(), "<root><div></div></root>");
    });

    it("does not get confused in case of nested identical tags -- tag not closing", async () => {
      editor.setText("<div><div></div>");
      editor.setCursorBufferPosition([0, 5]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 11]);
      assert.equal(editor.getText(), "<div></div><div></div>");
    });

    it("does not get confused in case of nested identical tags -- tag closing", async () => {
      editor.setText("<div><div></div></div>");
      editor.setCursorBufferPosition([0, 5]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 5]);
      assert.equal(editor.getText(), "<div><div></div></div>");

      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 5]);
    });

    it("does not rewrite a malformed ancestor closure by guessing an omitted tag", async () => {
      editor.setText("<div><p><a></div>");
      editor.setCursorBufferPosition([0, 11]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");
      assert.equal(editor.getText(), "<div><p><a></div>");
    });

    it("does not get confused in case of nested self closing tags", async () => {
      await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));

      editor = lumine.workspace.getActiveTextEditor();
      editorElement = lumine.views.getView(editor);

      editor.setText(`\
<bar name="test">
  <foo value="15"/>
\
`);

      editor.setCursorBufferPosition([2, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().row, 2);
      assert.deepEqual(editor.getCursorBufferPosition().column, 6);
      assert.deepEqual(
        editor.getTextInRange([
          [2, 0],
          [2, 6],
        ]),
        "</bar>",
      );
    });

    it("does not get confused in case of self closing tags after the cursor", async () => {
      await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));

      editor = lumine.workspace.getActiveTextEditor();
      editorElement = lumine.views.getView(editor);

      editor.setText(`\
<bar>

  <bar>
    <bar value="foo"/>
  </bar>
</bar>\
`);

      editor.setCursorBufferPosition([1, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().row, 1);
      assert.deepEqual(editor.getCursorBufferPosition().column, 0);
      assert.deepEqual(
        editor.getTextInRange([
          [1, 0],
          [1, Infinity],
        ]),
        "",
      );
    });

    it("does not get confused in case of nested self closing tags with `>` in their attributes", async () => {
      await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));

      editor = lumine.workspace.getActiveTextEditor();
      editorElement = lumine.views.getView(editor);

      editor.setText(`\
<bar name="test">
  <foo bar="test>1" baz="<>" value="15"/>
\
`);

      editor.setCursorBufferPosition([2, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().row, 2);
      assert.deepEqual(editor.getCursorBufferPosition().column, 6);
      assert.deepEqual(
        editor.getTextInRange([
          [2, 0],
          [2, 6],
        ]),
        "</bar>",
      );

      editor.setText(`\
<foo value="/>">
\
`);

      editor.setCursorBufferPosition([1, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().row, 1);
      assert.deepEqual(editor.getCursorBufferPosition().column, 6);
      assert.deepEqual(
        editor.getTextInRange([
          [1, 0],
          [1, 6],
        ]),
        "</foo>",
      );
    });

    it("does not get confused in case of self closing tags with `>` in their attributes after the cursor", async () => {
      await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", "sample.xml"));

      editor = lumine.workspace.getActiveTextEditor();
      editorElement = lumine.views.getView(editor);

      editor.setText(`\
<bar>

  <bar>
    <bar value="b>z"/>
  </bar>
</bar>\
`);

      editor.setCursorBufferPosition([1, 0]);
      await dispatchAndWait(editorElement, "bracket-matcher:close-tag");

      assert.deepEqual(editor.getCursorBufferPosition().row, 1);
      assert.deepEqual(editor.getCursorBufferPosition().column, 0);
      assert.deepEqual(
        editor.getTextInRange([
          [1, 0],
          [1, Infinity],
        ]),
        "",
      );
    });
  });

  describe("when bracket-matcher:select-matching-brackets is triggered", () => {
    describe("when the cursor on the left side of an opening bracket", () => {
      beforeEach(async () => {
        editor.setCursorBufferPosition([0, 28]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
      });

      it("selects the brackets", () => {
        assert.deepEqual(
          editor.getSelectedBufferRanges().map((range) => range.serialize()),
          [
            [
              [0, 28],
              [0, 29],
            ],
            [
              [12, 0],
              [12, 1],
            ],
          ],
        );
      });

      it("select and replace", () => {
        editor.insertText("[");
        assert.deepEqual(
          editor.getTextInRange([
            [0, 28],
            [0, 29],
          ]),
          "[",
        );
        assert.deepEqual(
          editor.getTextInRange([
            [12, 0],
            [12, 1],
          ]),
          "]",
        );
      });
    });

    describe("when the cursor on the right side of an opening bracket", () => {
      beforeEach(async () => {
        editor.setCursorBufferPosition([1, 30]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
      });

      it("selects the brackets", () => {
        assert.deepEqual(
          editor.getSelectedBufferRanges().map((range) => range.serialize()),
          [
            [
              [1, 29],
              [1, 30],
            ],
            [
              [9, 2],
              [9, 3],
            ],
          ],
        );
      });

      it("select and replace", () => {
        editor.insertText("[");
        assert.deepEqual(
          editor.getTextInRange([
            [1, 29],
            [1, 30],
          ]),
          "[",
        );
        assert.deepEqual(
          editor.getTextInRange([
            [9, 2],
            [9, 3],
          ]),
          "]",
        );
      });
    });

    describe("when the cursor on the left side of an closing bracket", () => {
      beforeEach(async () => {
        editor.setCursorBufferPosition([12, 0]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
      });

      it("selects the brackets", () => {
        assert.deepEqual(
          editor.getSelectedBufferRanges().map((range) => range.serialize()),
          [
            [
              [12, 0],
              [12, 1],
            ],
            [
              [0, 28],
              [0, 29],
            ],
          ],
        );
      });

      it("select and replace", () => {
        editor.insertText("[");
        assert.deepEqual(
          editor.getTextInRange([
            [12, 0],
            [12, 1],
          ]),
          "]",
        );
        assert.deepEqual(
          editor.getTextInRange([
            [0, 28],
            [0, 29],
          ]),
          "[",
        );
      });
    });

    describe("when the cursor isn't near to a bracket", () => {
      beforeEach(async () => {
        editor.setCursorBufferPosition([1, 5]);
        await dispatchAndWait(editorElement, "bracket-matcher:select-matching-brackets");
      });

      it("doesn't selects the brackets", () => {
        assert.deepEqual(
          editor.getSelectedBufferRanges().map((range) => range.serialize()),
          [
            [
              [1, 5],
              [1, 5],
            ],
          ],
        );
      });

      it("doesn't select and replace the brackets", () => {
        editor.insertText("[");
        assert.deepEqual(
          editor.getTextInRange([
            [1, 5],
            [1, 6],
          ]),
          "[",
        );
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

  function forEachLanguageWithTags(callback) {
    ["text.html.basic", "text.xml"].forEach(callback);
  }
});
