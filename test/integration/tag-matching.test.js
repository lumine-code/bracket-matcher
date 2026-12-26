const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture, highlightChecks, editorReady } = require("../helpers/bracket-editor");

for (const scopeName of ["text.html.basic", "text.xml"]) {
  describe(scopeName, () => {
    let editor, editorElement, buffer, languageMode, waitForMatching, dispatchAndWait;
    let expectHighlights, expectNoHighlights;
    beforeEach(async (t) => {
      ({ editor, editorElement, buffer, languageMode, waitForMatching, dispatchAndWait } =
        await openFixture(t, { file: "sample.xml", scopeName, highlight: true }));
      ({ expectHighlights, expectNoHighlights } = highlightChecks(editor, waitForMatching));
    });
    describe("tag highlighting", () => {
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
    describe("moving to the matching tag", () => {
      describe("when within a <tag></tag> pair", () => {
        it("moves the cursor to the starting tag", async () => {
          editor.setCursorBufferPosition([5, 10]);
          await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
          assert.deepEqual(editor.getCursorBufferPosition().serialize(), [4, 9]);
        });
      });

      describe("when on a starting <tag>", () => {
        it("moves the cursor to the end </tag>", async () => {
          for (const [column, expected] of [
            [2, 2],
            [3, 4],
            [4, 5],
            [5, 6],
            [6, 7],
            [7, 8],
            [8, 8],
            [9, 8],
            [10, 8],
            [16, 8],
          ]) {
            editor.setCursorBufferPosition([1, column]);
            await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
            assert.deepEqual(
              editor.getCursorBufferPosition().serialize(),
              [15, expected],
              "column " + column,
            );
          }
        });
      });

      describe("when on an ending </tag>", () => {
        it("moves the cursor to the start <tag>", async () => {
          for (const [column, expected] of [
            [2, 2],
            [3, 3],
            [4, 3],
            [5, 4],
            [6, 5],
            [7, 6],
            [8, 7],
            [9, 7],
          ]) {
            editor.setCursorBufferPosition([15, column]);
            await dispatchAndWait(editorElement, "bracket-matcher:go-to-matching-bracket");
            assert.deepEqual(
              editor.getCursorBufferPosition().serialize(),
              [1, expected],
              "column " + column,
            );
          }
        });
      });
    });
    describe("selecting inside tags", () => {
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
}
