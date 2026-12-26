const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { openFixture } = require("../helpers/bracket-editor");

let editor, editorElement, dispatchAndWait;
beforeEach(async (t) => {
  ({ editor, editorElement, dispatchAndWait } = await openFixture(t));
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
