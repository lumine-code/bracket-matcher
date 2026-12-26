const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("Deferred interpolation without cached scopes", () => {
  let editor, execution, pending;
  const heldScopes = [];

  beforeEach(async (t) => {
    execution = lumine.grammars.syntaxExecution;
    lumine.grammars.syntaxExecution = "worker";
    await lumine.packages.activatePackage("language-ruby");
    await lumine.packages.activatePackage("language-gfm");
    const pack = await lumine.packages.activatePackage("bracket-matcher");
    const Matcher = require(path.join(pack.path, "lib/bracket-matcher"));
    const original = Matcher.prototype.insertInterpolation;
    t.mock.method(Matcher.prototype, "insertInterpolation", function (...args) {
      const result = original.apply(this, args);
      pending = this.pendingInterpolation;
      return result;
    });
    editor = await lumine.workspace.open();
  });

  afterEach(async () => {
    editor?.destroy();
    for (const release of heldScopes.splice(0)) release(null);
    await pending;
    pending = null;
    lumine.grammars.syntaxExecution = execution;
  });

  async function start(t, text, scope, position) {
    editor.setText(text);
    editor.setGrammar(lumine.grammars.grammarForScopeName(scope));
    await editor.whenGrammarSettled();
    t.mock.method(
      editor,
      "getScopeDescriptorsForBufferPositions",
      () => new Promise((resolve) => heldScopes.push(resolve)),
    );
    editor.setCursorBufferPosition(position);
    editor.getBuffer().clearUndoStack();
  }

  it("commits the hash immediately and resolves interpolation independently of prefetch", async (t) => {
    await start(t, 'foo = ""', "source.ruby", [0, 7]);
    editor.insertText("#");
    assert.equal(editor.getText(), 'foo = "#"');
    await pending;
    assert.equal(editor.getText(), 'foo = "#{}"');
    editor.undo();
    assert.equal(editor.getText(), 'foo = ""');
  });

  it("rejects enrichment when a different selection occupies the same range", async (t) => {
    await start(t, 'foo = ""', "source.ruby", [0, 7]);
    const analysis = Promise.withResolvers();
    const analyze = editor.analyzeSyntax.bind(editor);
    let requested = false;
    t.mock.method(editor, "analyzeSyntax", (module, method, ...args) => {
      if (method !== "interpolationContexts") return analyze(module, method, ...args);
      requested = true;
      return analysis.promise;
    });
    editor.insertText("#");
    assert.equal(requested, true);
    const original = editor.getLastSelection();
    const range = original.getBufferRange();
    editor.addCursorAtBufferPosition([0, 0]);
    original.destroy();
    editor.setSelectedBufferRange(range);
    assert.notEqual(editor.getLastSelection(), original);
    assert.deepEqual(editor.getSelectedBufferRange(), range);
    const snapshots = t.mock.method(editor, "getSelections");
    analysis.resolve([true]);
    await pending;

    assert.equal(editor.getText(), 'foo = "#"');
    assert.equal(snapshots.mock.callCount(), 0);
  });

  it("uses exact embedded Ruby rules without a cached host scope", async (t) => {
    await start(t, '```ruby\nvalue = ""\n```', "source.gfm", [1, 9]);
    editor.insertText("#");
    await pending;
    assert.equal(editor.lineTextForBufferRow(1), 'value = "#{}"');
  });

  it("honors an embedded brace opt-out when the prefetch is unavailable", async (t) => {
    await start(t, '```ruby\nvalue = ""\n```', "source.gfm", [1, 9]);
    lumine.config.set("bracket-matcher.autocompleteDisabledCharacters", ["{"], {
      scopeSelector: ".source.ruby",
    });
    editor.insertText("#");
    await pending;
    assert.equal(editor.lineTextForBufferRow(1), 'value = "#"');
  });

  it("honors a scoped user enable over a global disable", async (t) => {
    await start(t, '```ruby\nvalue = ""\n```', "source.gfm", [1, 9]);
    lumine.config.set("bracket-matcher.autocompleteBrackets", false);
    lumine.config.set("bracket-matcher.autocompleteBrackets", true, {
      scopeSelector: ".source.ruby",
    });
    editor.insertText("#");
    await pending;
    assert.equal(editor.lineTextForBufferRow(1), 'value = "#{}"');
  });

  it("still completes a replaced selection when wrapping is disabled", async (t) => {
    await start(t, 'foo = "bar"', "source.ruby", [0, 10]);
    lumine.config.set("bracket-matcher.wrapSelectionsInBrackets", false, {
      scopeSelector: ".source.ruby",
    });
    editor.setSelectedBufferRange([
      [0, 7],
      [0, 10],
    ]);
    editor.insertText("#");
    await pending;
    assert.equal(editor.getText(), 'foo = "#{}"');
    editor.undo();
    assert.equal(editor.getText(), 'foo = "bar"');
    assert.equal(editor.getSelectedText(), "bar");
  });

  it("does not enrich a cancelled hash insertion", async (t) => {
    await start(t, 'foo = "abc"', "source.ruby", [0, 9]);
    editor.onWillInsertText(({ text, cancel }) => {
      if (text === "#") cancel();
    });
    editor.insertText("#");
    await pending;
    assert.equal(editor.getText(), 'foo = "abc"');
  });

  it("does not restore text from a selection redirected before insertion", async (t) => {
    await start(t, 'foo = "first second"', "source.ruby", [0, 12]);
    editor.setSelectedBufferRange([
      [0, 7],
      [0, 12],
    ]);
    editor.onWillInsertText(({ text }) => {
      if (text === "#")
        editor.setSelectedBufferRange([
          [0, 13],
          [0, 19],
        ]);
    });
    editor.insertText("#");
    await pending;
    assert.equal(editor.getText(), 'foo = "first #"');
  });

  it("does not restore selection bytes changed by an insertion observer", async (t) => {
    await start(t, 'foo = "value"', "source.ruby", [0, 12]);
    editor.setSelectedBufferRange([
      [0, 7],
      [0, 12],
    ]);
    editor.onWillInsertText(({ text }) => {
      if (text !== "#") return;
      editor.getBuffer().setTextInRange(
        [
          [0, 7],
          [0, 12],
        ],
        "other",
      );
      editor.setSelectedBufferRange([
        [0, 7],
        [0, 12],
      ]);
    });
    editor.insertText("#");
    await pending;
    assert.equal(editor.getText(), 'foo = "#"');
  });

  it("keeps multiple source values with their own input in reverse creation order", async (t) => {
    await start(t, 'a = "first second"', "source.ruby", [0, 17]);
    editor.setSelectedBufferRanges([
      [
        [0, 11],
        [0, 17],
      ],
      [
        [0, 5],
        [0, 10],
      ],
    ]);
    editor.insertText("#", { autoDecreaseIndent: false });
    await pending;
    assert.equal(editor.getText(), 'a = "#{first} #{second}"');
    editor.undo();
    assert.equal(editor.getText(), 'a = "first second"');
  });

  async function selectDistinctValues(t) {
    await start(t, 'a = "first"\nb = "second third"', "source.ruby", [1, 11]);
    editor.setSelectedBufferRanges([
      [
        [0, 5],
        [0, 10],
      ],
      [
        [1, 5],
        [1, 11],
      ],
    ]);
  }

  it("does not exchange selected source after insertion observers swap live cursors", async (t) => {
    await selectDistinctValues(t);
    let inserted = 0;
    editor.onDidInsertText(({ text }) => {
      if (text === "#" && ++inserted === 2)
        editor.setSelectedBufferRanges(editor.getSelectedBufferRanges().reverse());
    });
    editor.insertText("#", { autoDecreaseIndent: false });
    await pending;
    assert.equal(editor.getText(), 'a = "#"\nb = "# third"');
    editor.undo();
    assert.equal(editor.getText(), 'a = "first"\nb = "second third"');
  });

  it("does not claim source redirected between individual native insertions", async (t) => {
    await selectDistinctValues(t);
    let inserted = 0;
    editor.onDidInsertText(({ text }) => {
      if (text === "#" && ++inserted === 1)
        editor.getSelections()[1].setBufferRange([
          [1, 12],
          [1, 17],
        ]);
    });
    editor.insertText("#", { autoDecreaseIndent: false });
    await pending;
    assert.equal(editor.getText(), 'a = "#"\nb = "second #"');
  });

  it("does not restore source changed between individual native insertions", async (t) => {
    await selectDistinctValues(t);
    let inserted = 0;
    editor.onDidInsertText(({ text }) => {
      if (text !== "#" || ++inserted !== 1) return;
      editor.getBuffer().setTextInRange(
        [
          [1, 5],
          [1, 11],
        ],
        "SECOND",
      );
      editor.getSelections()[1].setBufferRange([
        [1, 5],
        [1, 11],
      ]);
    });
    editor.insertText("#", { autoDecreaseIndent: false });
    await pending;
    assert.equal(editor.getText(), 'a = "#"\nb = "# third"');
  });

  it("does not claim a selection whose end changes between native insertions", async (t) => {
    await selectDistinctValues(t);
    let inserted = 0;
    editor.onDidInsertText(({ text }) => {
      if (text === "#" && ++inserted === 1)
        editor.getSelections()[1].setBufferRange([
          [1, 5],
          [1, 17],
        ]);
    });
    editor.insertText("#", { autoDecreaseIndent: false });
    await pending;
    assert.equal(editor.getText(), 'a = "#"\nb = "#"');
  });

  it("leaves enclosing transactions without an owned published input batch ordinary", async (t) => {
    await start(t, 'foo = ""', "source.ruby", [0, 7]);
    editor.transact(() => editor.insertText("#"));
    await pending;
    assert.equal(editor.getText(), 'foo = "#"');
  });

  it("rejects an optional enrichment after configuration changes during analysis", async (t) => {
    await start(t, 'foo = ""', "source.ruby", [0, 7]);
    let release, entered;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const started = new Promise((resolve) => {
      entered = resolve;
    });
    const analyze = editor.analyzeSyntax.bind(editor);
    t.mock.method(editor, "analyzeSyntax", (module, method, ...args) => {
      const result = analyze(module, method, ...args);
      if (method !== "interpolationContexts") return result;
      entered();
      return result.then(async (value) => {
        await gate;
        return value;
      });
    });
    editor.insertText("#");
    await started;
    lumine.config.set("bracket-matcher.autocompleteDisabledCharacters", ["{"], {
      scopeSelector: ".source.ruby",
    });
    release();
    await pending;
    assert.equal(editor.getText(), 'foo = "#"');
  });
});
