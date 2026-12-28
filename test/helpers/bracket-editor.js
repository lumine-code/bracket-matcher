const assert = require("node:assert/strict");
const path = require("node:path");
const { Point } = require("lumine");

async function editorReady(languageMode) {
  await languageMode.atTransactionEnd();
  await languageMode.refresh?.();
}

async function openFixture(t, { file = "sample.js", scopeName, highlight = false } = {}) {
  lumine.config.set("bracket-matcher.autocompleteBrackets", true);
  if (highlight) lumine.config.set("bracket-matcher.highlightMatchingLineNumber", true);
  globalThis.attachToDOM(lumine.workspace.getElement());
  const pack = await lumine.packages.activatePackage("bracket-matcher");
  const waitForMatching = require("./async-matching")(t, pack);

  const grammars = {
    "sample.js": ["language-regex", "language-javascript"],
    "multiplecursor.md": ["language-gfm"],
    "sample.html": ["language-xml", "language-html"],
    "sample.xml": ["language-xml", "language-html"],
  };
  for (const name of grammars[file]) {
    const grammar = await lumine.packages.activatePackage(name);
    await grammar.resourceLoadPromise;
  }
  const editor = await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures", file));
  const editorElement = lumine.views.getView(editor);
  const buffer = editor.getBuffer();
  if (scopeName) lumine.grammars.assignLanguageMode(buffer, scopeName);
  const languageMode = buffer.getLanguageMode();
  if (scopeName) {
    languageMode.useAsyncParsing = false;
    languageMode.useAsyncIndent = false;
  }
  await languageMode.ready;
  async function dispatchAndWait(target, command) {
    const result = await lumine.commands.dispatch(target, command);
    await waitForMatching(target.getModel?.() ?? editor);
    return result;
  }
  async function insertTextAndWait(text) {
    await editor.insertText(text);
    await waitForMatching(editor);
  }
  return {
    editor,
    editorElement,
    buffer,
    languageMode,
    waitForMatching,
    dispatchAndWait,
    insertTextAndWait,
  };
}

function highlightChecks(editor, waitForMatching) {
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
  return { expectHighlights, expectNoHighlights };
}
module.exports = { editorReady, openFixture, highlightChecks };
