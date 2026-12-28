const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { CompositeDisposable } = require("lumine");
const observeMatching = require("../helpers/async-matching");

describe("advice dispatch during text editor lifecycle changes", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, adviseBefore, disposables;
  beforeEach(async () => {
    await lumine.packages.activatePackage(path.join(__dirname, "..", ".."));
    // Lifecycle specs must use the helper from the active package generation.
    ({ adviseBefore } = require("../../lib/helpers"));
    disposables = new CompositeDisposable();
    editor = lumine.workspace.buildTextEditor();
  });
  afterEach(async () => {
    disposables.dispose();
    editor.destroy();
    await lumine.packages.deactivatePackage("bracket-matcher");
  });

  it("resolves a column before deciding whether Backspace should delete a pair", async (t) => {
    const waitForMatching = observeMatching(t, lumine.packages.getActivePackage("bracket-matcher"));
    const original = editor.backspace;
    disposables.add(lumine.textEditors.add(editor, { role: "fragment" }));
    assert.notEqual(editor.backspace, original);
    editor.setText("()\nabcd\nefgh\nijkl");
    editor.setCursorBufferPosition([0, 1]);
    await waitForMatching(editor);
    const drag = editor.beginColumnSelection([1, 2]);
    drag.update([3, 2]);
    await editor.backspace();
    assert.equal(editor.getText(), "()\nacd\negh\nikl");
    assert.equal(editor.getCursorCount(), 3);
  });

  it("runs a newer advice once when it removes an older advice during insertText", (t) => {
    const older = t.mock.fn();
    const oldLease = adviseBefore(editor, "insertText", older);
    const newer = t.mock.fn(() => oldLease.dispose());
    disposables.add(oldLease, adviseBefore(editor, "insertText", newer));
    const changed = t.mock.fn();
    disposables.add(editor.getBuffer().onDidChangeText(changed));
    editor.insertText("x");
    assert.equal(newer.mock.callCount(), 1);
    assert.equal(older.mock.callCount(), 0);
    assert.equal(changed.mock.callCount(), 1);
    assert.equal(editor.getText(), "x");
  });

  it("restores the editor method while all advice retires during its dispatch", (t) => {
    const original = editor.insertText;
    const leases = new CompositeDisposable();
    disposables.add(leases);
    const older = t.mock.fn();
    const newer = t.mock.fn(() => leases.dispose());
    leases.add(
      adviseBefore(editor, "insertText", older),
      adviseBefore(editor, "insertText", newer),
    );
    assert.doesNotThrow(() => editor.insertText("x"));
    assert.equal(editor.getText(), "x");
    assert.equal(editor.insertText, original);
    assert.equal(newer.mock.callCount(), 1);
    assert.equal(older.mock.callCount(), 0);
  });

  it("defers new advice registered inside a callback until the next editor call", () => {
    const order = [];
    let added;
    const original = editor.insertText;
    // Preserve arguments, receiver, return value and the original call timing.
    editor.insertText = function (...args) {
      order.push("original");
      return original.apply(this, args);
    };
    disposables.add(
      adviseBefore(editor, "insertText", function (text) {
        assert.equal(this, editor);
        assert.equal(text, "x");
        order.push("first");
        added ??= adviseBefore(editor, "insertText", () => order.push("added"));
        disposables.add(added);
      }),
    );
    editor.insertText("x");
    assert.deepEqual(order, ["first", "original"]);
    order.length = 0;
    editor.insertText("x");
    assert.deepEqual(order, ["added", "first", "original"]);
    assert.equal(editor.getText(), "xx");
  });

  it("skips the package's bracket advice when activation retires inside newer advice", async (t) => {
    const main = lumine.packages.getActivePackage("bracket-matcher").mainModule;
    const Matcher = require("../../lib/bracket-matcher");
    const advice = t.mock.method(Matcher.prototype, "insertText");
    const original = editor.insertText;
    const registration = lumine.textEditors.add(editor, { role: "fragment" });
    disposables.add(registration);
    assert.notEqual(editor.insertText, original);
    const lease = adviseBefore(editor, "insertText", () => main.deactivate());
    disposables.add(lease);
    assert.doesNotThrow(() => editor.insertText("("));
    assert.equal(advice.mock.callCount(), 0);
    assert.equal(editor.getText(), "(");
    lease.dispose();
    assert.equal(editor.insertText, original);
    // The Package layer owns generation teardown after the synchronous hook.
    await lumine.packages.deactivatePackage("bracket-matcher");
    const pack = await lumine.packages.activatePackage(path.join(__dirname, "..", ".."));
    assert.notEqual(pack.mainModule, null);
    assert.notEqual(editor.insertText, original);
    const waitForMatching = observeMatching(t, pack);
    editor.setText("");
    await waitForMatching(editor);
    await editor.insertText("(");
    assert.equal(editor.getText(), "()");
  });

  it("preserves a false advice result as suppression of the original editor method", () => {
    disposables.add(adviseBefore(editor, "insertText", () => false));
    editor.insertText("x");
    assert.equal(editor.getText(), "");
  });
});
