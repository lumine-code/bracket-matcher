const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bracket selection inside multiple HTML elements", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    const html = await lumine.packages.activatePackage("language-html");
    await html.resourceLoadPromise;
    await lumine.packages.activatePackage("bracket-matcher");
    editor = await lumine.workspace.open();
    editor.setGrammar(html.grammars.find((grammar) => grammar.scopeName === "text.html.basic"));
    assert.equal(editor.getGrammar().scopeName, "text.html.basic");
  });

  afterEach(() => editor?.destroy());

  async function select(source, positions) {
    editor.setText(source);
    assert.equal(await editor.whenGrammarSettled(), true);
    if (editor.getGrammar().scopeName === "text.html.basic") {
      assert.equal(
        await editor.analyzeSyntax(require.resolve("../helpers/syntax-state"), "isValid"),
        true,
      );
    }
    editor.setSelectedBufferRanges(positions.map((position) => [position, position]));
    await lumine.commands.dispatch(editor.getElement(), "bracket-matcher:select-inside-brackets");
    return editor.getSelectedBufferRanges().map((range) => range.serialize());
  }

  it("selects the contents of each element from its own cursor", async () => {
    const ranges = await select("<div>alpha</div>\n<span>beta</span>", [
      [0, 7],
      [1, 8],
    ]);
    assert.deepEqual(ranges, [
      [
        [0, 5],
        [0, 10],
      ],
      [
        [1, 6],
        [1, 10],
      ],
    ]);
    assert.deepEqual(
      editor.getSelections().map((selection) => selection.getText()),
      ["alpha", "beta"],
    );
  });

  it("merges all matches in one batch and reveals only the last matched range", async (t) => {
    editor.setText("<div>one</div>\n<span>two</span>\nplain");
    await editor.whenGrammarSettled();
    const positions = [
      [0, 6],
      [1, 7],
      [2, 2],
    ];
    editor.setSelectedBufferRanges(positions.map((point) => [point, point]));
    const merge = t.mock.method(editor, "mergeIntersectingSelections");
    const add = t.mock.method(editor, "addSelectionForBufferRange");
    await lumine.commands.dispatch(editor.getElement(), "bracket-matcher:select-inside-brackets");
    assert.equal(merge.mock.callCount(), 1);
    assert.deepEqual(
      add.mock.calls.map(({ arguments: args }) => args[1].autoscroll),
      [false, true],
    );
    assert.deepEqual(
      editor.getSelectionsOrderedByBufferPosition().map((selection) => selection.getText()),
      ["one", "two", ""],
    );
  });

  it("retains ordinary selection inside one HTML element", async () => {
    assert.deepEqual(await select("<div>alpha</div>", [[0, 7]]), [
      [
        [0, 5],
        [0, 10],
      ],
    ]);
  });

  it("retains selection inside ordinary brackets at multiple cursors", async () => {
    lumine.grammars.assignLanguageMode(editor, null);
    assert.deepEqual(
      await select("(first)\n(second)", [
        [0, 3],
        [1, 3],
      ]),
      [
        [
          [0, 1],
          [0, 6],
        ],
        [
          [1, 1],
          [1, 7],
        ],
      ],
    );
  });
});
