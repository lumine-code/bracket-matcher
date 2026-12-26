const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { Point } = require("lumine");
const { openFixture, highlightChecks, editorReady } = require("../helpers/bracket-editor");

let editor, editorElement, languageMode, waitForMatching, dispatchAndWait;
let expectHighlights, expectNoHighlights;
beforeEach(async (t) => {
  ({ editor, editorElement, languageMode, waitForMatching, dispatchAndWait } = await openFixture(
    t,
    { highlight: true },
  ));
  ({ expectHighlights, expectNoHighlights } = highlightChecks(editor, waitForMatching));
});
describe("matching bracket highlighting", () => {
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
      assert.equal(gutterDecorations.length, 0);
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
});
