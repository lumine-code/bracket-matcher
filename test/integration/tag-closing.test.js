const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { openFixture } = require("../helpers/bracket-editor");

let editor, editorElement, dispatchAndWait;
beforeEach(async (t) => {
  ({ editor, editorElement, dispatchAndWait } = await openFixture(t, { file: "sample.html" }));
});
describe("bracket-matcher:close-tag", () => {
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
