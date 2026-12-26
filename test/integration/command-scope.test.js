const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("bracket-matcher command scopes", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  const commands = [
    "go-to-matching-bracket",
    "go-to-enclosing-bracket",
    "select-inside-brackets",
    "select-matching-brackets",
    "close-tag",
    "remove-matching-brackets",
    "remove-brackets-from-selection",
  ].map((name) => `bracket-matcher:${name}`);
  let editor, mini, button;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("bracket-matcher");
    editor = await lumine.workspace.open();
    mini = lumine.workspace.buildTextEditor({ mini: true });
    button = document.createElement("button");
    lumine.workspace.getElement().append(mini.getElement(), button);
  });

  afterEach(async () => {
    button.remove();
    mini.destroy();
    editor.destroy();
    await lumine.packages.deactivatePackage("bracket-matcher");
  });

  it("exposes local actions only where their registered surface handles them", () => {
    for (const command of commands) {
      assert.equal(lumine.commands.canDispatch(editor.getElement(), command), true, command);
      assert.equal(lumine.commands.canDispatch(button, command), false, command);
      assert.equal(
        lumine.commands.canDispatch(lumine.workspace.getElement(), command),
        false,
        command,
      );
      assert.equal(lumine.commands.canDispatch(mini.getElement(), command), false, command);
    }
  });

  it("keeps selection and navigation available while disabling text mutations in a read-only editor", () => {
    editor.getElement().setAttribute("readonly", "");
    const mutators = new Set(
      ["close-tag", "remove-matching-brackets", "remove-brackets-from-selection"].map(
        (name) => `bracket-matcher:${name}`,
      ),
    );
    for (const command of commands)
      assert.equal(
        lumine.commands.canDispatch(editor.getElement(), command),
        !mutators.has(command),
        command,
      );
  });

  it("does not consume mutation shortcuts in a read-only editor", () => {
    const element = editor.getElement();
    for (const name of ["close-tag", "remove-brackets-from-selection", "remove-matching-brackets"])
      assert.ok(
        lumine.keymaps.findKeyBindings({ target: element, command: `bracket-matcher:${name}` })
          .length > 0,
        name,
      );
    element.setAttribute("readonly", "");
    for (const name of ["close-tag", "remove-brackets-from-selection", "remove-matching-brackets"])
      assert.deepEqual(
        lumine.keymaps.findKeyBindings({ target: element, command: `bracket-matcher:${name}` }),
        [],
        name,
      );
    for (const name of ["go-to-matching-bracket", "select-inside-brackets"])
      assert.ok(
        lumine.keymaps.findKeyBindings({ target: element, command: `bracket-matcher:${name}` })
          .length > 0,
        name,
      );
  });

  it("does not offer local actions in an empty workspace", () => {
    editor.destroy();
    for (const command of commands)
      assert.equal(
        lumine.commands.canDispatch(lumine.workspace.getElement(), command),
        false,
        command,
      );
  });
});
