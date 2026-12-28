const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const { Emitter, Point, Range } = require("lumine");

describe("Asynchronous bracket highlight lifetime", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, view, mode, events, queries, manager, epoch;
  const pair = (end = 4) => ({
    pair: { position: new Point(0, 0), matchPosition: new Point(0, end) },
    tags: {},
  });
  const noPair = () => ({ pair: {}, tags: {} });
  const markers = () => [view.startMarker, view.endMarker];
  const paint = () =>
    editor.getHighlightDecorations().filter((d) => d.properties.class === "bracket-matcher");

  beforeEach(async (t) => {
    editor = lumine.workspace.buildTextEditor();
    editor.setText("(one)\nother");
    editor.setCursorBufferPosition([0, 0]);
    queries = [];
    epoch = 1;
    events = new Emitter();
    mode = editor.getBuffer().getLanguageMode();
    mode.asynchronousSyntax = true;
    mode.getSyntaxRequestEpoch = () => epoch;
    mode.onDidChangeHighlighting = (callback) => events.on("highlight", callback);
    t.mock.method(
      editor,
      "analyzeSyntax",
      () => new Promise((resolve, reject) => queries.push({ resolve, reject })),
    );
    manager = {
      pairedCharacters: { "(": ")" },
      pairedCharactersInverse: { ")": "(" },
      pairRegexes: {},
    };
    const View = require("../../lib/bracket-matcher-view");
    view = new View(editor, editor.getElement(), manager);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
  });
  afterEach(async () => {
    view.destroy();
    for (const query of queries) query.resolve(noPair());
    await view.matchPromise?.catch(() => {});
    editor.destroy();
    events.dispose();
  });

  it("keeps the same markers painted through repeated highlighting while one query is pending", async () => {
    const previous = markers(),
      count = queries.length;
    events.emit("highlight");
    const pending = view.matchPromise;
    for (let i = 0; i < 10; i++) events.emit("highlight");
    assert.equal(queries.length, count + 1);
    assert.equal(paint().length, 2);
    assert.deepEqual(markers(), previous);
    assert.equal(
      previous.every((marker) => !marker.isDestroyed()),
      true,
    );
    queries.at(-1).resolve(pair());
    await pending;
    assert.deepEqual(markers(), previous);
    assert.equal(paint().length, 2);
  });

  it("reports a drag once, retires a pending match and resumes immediately on collapse", async (t) => {
    const pending = view.updateMatch();
    const old = queries.at(-1);
    const controller = view.matchController;
    const count = queries.length;
    const highlights = [];
    const subscription = view.onDidChangeMatch(() => highlights.push(paint().length));
    t.after(() => subscription.dispose());
    const context = t.mock.method(view, "captureMatchContext");
    for (const end of [
      [0, 1],
      [1, 2],
      [0, 3],
      [1, 4],
    ]) {
      editor.setSelectedBufferRange([[0, 0], end]);
      events.emit("highlight");
    }
    assert.ok(controller.signal.aborted);
    assert.equal(context.mock.callCount(), 0);
    assert.deepEqual(highlights, [0]);
    assert.equal(queries.length, count);

    editor.setCursorBufferPosition([0, 0]);
    assert.equal(queries.length, count + 1);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    old.resolve(noPair());
    await pending;
    assert.deepEqual(highlights, [0, 2]);
    assert.equal(paint().length, 2);
  });

  it("keeps a replacement request started by an abort listener during selection", async () => {
    const pending = view.updateMatch();
    const previous = queries.at(-1);
    view.matchController.signal.addEventListener(
      "abort",
      () => editor.setCursorBufferPosition([0, 5]),
      { once: true },
    );
    editor.setSelectedBufferRange([
      [0, 0],
      [0, 2],
    ]);
    assert.ok(view.matchPromise);
    assert.notEqual(queries.at(-1), previous);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    previous.resolve(noPair());
    await pending;
    assert.equal(paint().length, 2);
  });

  it("reuses the selection snapshot when only its direction changes during a command", async (t) => {
    const range = new Range([0, 0], [0, 2]);
    editor.setSelectedBufferRange(range);
    const snapshots = t.mock.method(editor, "getSelectedBufferRanges");
    const apply = t.mock.fn();
    const match = pair();
    const pending = view.withCurrentResult(Promise.resolve(match), apply);
    assert.equal(snapshots.mock.callCount(), 1);

    const selection = editor.getLastSelection();
    selection.setBufferRange(range, { reversed: true });
    assert.equal(selection.isReversed(), true);
    snapshots.mock.resetCalls();
    await pending;

    assert.deepEqual(globalThis.callArgs(apply), [[match]]);
    assert.equal(snapshots.mock.callCount(), 0);
  });

  it("discards a deferred command after the selection order changes", async (t) => {
    const ranges = [new Range([0, 0], [0, 2]), new Range([1, 0], [1, 2])];
    editor.setSelectedBufferRanges(ranges);
    const apply = t.mock.fn();
    const pending = view.withCurrentResult(Promise.resolve(pair()), apply);
    editor.setSelectedBufferRanges(ranges.toReversed());
    await pending;

    assert.equal(apply.mock.callCount(), 0);
  });

  it("does not clear a confirmed undo match when its highlighting arrives later", async () => {
    editor.setCursorBufferPosition([1, 0]);
    editor.insertText("    ");
    editor.undo();
    editor.setCursorBufferPosition([0, 0]);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    const restored = markers();
    events.emit("highlight");
    assert.equal(paint().length, 2);
    assert.deepEqual(markers(), restored);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    assert.deepEqual(markers(), restored);
  });

  for (const change of ["cursor", "selection", "edit", "epoch", "pairs", "grammar"]) {
    it(`clears an obsolete pair immediately after ${change} and ignores the older reply`, async () => {
      const previous = markers();
      const obsolete = view.updateMatch(),
        oldQuery = queries.at(-1);
      if (change === "cursor") editor.setCursorBufferPosition([1, 0]);
      if (change === "selection")
        editor.setSelectedBufferRange([
          [0, 0],
          [0, 2],
        ]);
      if (change === "edit") editor.getBuffer().insert([0, 2], ")");
      if (change === "epoch") epoch++;
      if (change === "pairs") manager.pairedCharacters = { "[": "]" };
      if (change === "grammar") {
        const replacement = lumine.grammars.languageModeForGrammarAndBuffer(
          editor.getGrammar(),
          editor.getBuffer(),
        );
        replacement.asynchronousSyntax = true;
        editor.getBuffer().setLanguageMode(replacement);
      }
      view.updateMatch();
      assert.equal(
        previous.every((marker) => marker.isDestroyed()),
        true,
      );
      assert.equal(paint().length, 0);
      oldQuery.resolve(pair());
      await obsolete;
      assert.equal(paint().length, 0);
      for (const query of queries) query.resolve(noPair());
      await view.matchPromise;
      assert.equal(paint().length, 0);
    });
  }

  it("clears a retained match when the current query reports no pair", async () => {
    const previous = markers(),
      pending = view.updateMatch();
    assert.equal(paint().length, 2);
    queries.at(-1).resolve(noPair());
    await pending;
    assert.equal(paint().length, 0);
    assert.equal(
      previous.every((marker) => marker.isDestroyed()),
      true,
    );
    assert.equal(view.bracket1Range, null);
  });

  it("releases retained markers and reports a current query failure", async (t) => {
    t.mock.method(console, "error", () => {});
    const pending = view.updateMatch(),
      failure = new Error("syntax failed");
    queries.at(-1).reject(failure);
    await assert.rejects(
      pending,
      (
        (expected) => (error) =>
          isDeepStrictEqual(error, expected)
      )(failure),
    );
    assert.equal(paint().length, 0);
    globalThis.assertCalledWith(console.error, "Unable to update bracket match", failure);
  });

  it("stops requests after a known parser failure and resumes when the mode recovers", async (t) => {
    const report = t.mock.method(console, "error", () => {});
    const pending = view.updateMatch();
    const failure = new Error("Permanent WASM parse failure");
    mode.error = failure;
    queries.at(-1).reject(failure);
    await assert.rejects(
      pending,
      (
        (expected) => (error) =>
          isDeepStrictEqual(error, expected)
      )(failure),
    );
    const count = queries.length;
    for (let index = 0; index < 5; index++) {
      editor.setCursorBufferPosition([0, index]);
      events.emit("highlight");
      view.updateMatch();
    }
    assert.equal(await view.querySyntax("state", []), null);
    assert.equal(queries.length, count);
    assert.equal(paint().length, 0);
    assert.deepEqual(globalThis.callArgs(report), [["Unable to update bracket match", failure]]);
    mode.error = null;
    const resumed = view.updateMatch();
    assert.equal(queries.length, count + 1);
    queries.at(-1).resolve(pair());
    await resumed;
    assert.equal(paint().length, 2);
  });

  it("reports repeated processor errors once per source input while preserving rejection", async (t) => {
    const report = t.mock.method(console, "error", () => {});
    for (const column of [1, 2]) {
      editor.setCursorBufferPosition([0, column]);
      const pending = view.matchPromise;
      queries.at(-1).reject(new Error("Same unavailable parser"));
      await assert.rejects(pending);
    }
    assert.equal(report.mock.callCount(), 1);
    epoch++;
    const fresh = view.updateMatch();
    queries.at(-1).reject(new Error("New syntax input failed"));
    await assert.rejects(fresh);
    assert.equal(report.mock.callCount(), 2);
  });

  it("clears quarantined paint and requests once when both mode events announce recovery", async () => {
    view.destroy();
    let available = true;
    editor.getSyntaxAvailability = () => ({ available });
    editor.onDidChangeSyntaxAvailability = (callback) => events.on("availability", callback);
    const View = require("../../lib/bracket-matcher-view");
    view = new View(editor, editor.element, manager);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    const replace = () => {
      const replacement = lumine.grammars.languageModeForGrammarAndBuffer(
        editor.getGrammar(),
        editor.getBuffer(),
      );
      replacement.asynchronousSyntax = true;
      editor.getBuffer().setLanguageMode(replacement);
      events.emit("availability", { available });
    };
    const before = queries.length;
    available = false;
    replace();
    assert.equal(paint().length, 0);
    assert.equal(queries.length, before);
    available = true;
    replace();
    assert.equal(queries.length, before + 1);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    assert.equal(paint().length, 2);
  });

  it("leaves dormant tabs alone, keeps commands explicit, and resumes automatic matching on tokenization", async (t) => {
    view.destroy();
    let deferred = true;
    t.mock.method(editor, "getSyntaxAvailability", () => ({ available: true, deferred }));
    t.mock.method(editor, "onDidTokenize", (callback) => events.on("tokenize", callback));
    const getScopeDescriptorsForBufferPositionsResult = [editor.getRootScopeDescriptor()];
    const scopes = t.mock.method(
      editor,
      "getScopeDescriptorsForBufferPositions",
      async () => getScopeDescriptorsForBufferPositionsResult,
    );
    const MatchManager = require("../../lib/match-manager");
    const matchManager = new MatchManager(editor);
    const View = require("../../lib/bracket-matcher-view");
    const priorQueries = queries.length;
    view = new View(editor, editor.getElement(), matchManager);
    try {
      await Promise.resolve();
      assert.equal(queries.length, priorQueries);
      assert.equal(scopes.mock.callCount(), 0);

      const command = view.commandMatch();
      assert.equal(queries.length, priorQueries + 1);
      queries.at(-1).resolve(pair());
      assert.deepEqual((await command).endRange.start, new Point(0, 4));

      deferred = false;
      events.emit("tokenize");
      queries.at(-1).resolve(pair());
      await view.matchPromise;
      await matchManager.pendingAutomaticScopes?.promise;
      assert.equal(queries.length, priorQueries + 2);
      assert.equal(scopes.mock.callCount(), 1);
      assert.equal(paint().length, 2);
    } finally {
      view.destroy();
      matchManager.destroy();
    }
  });

  it("preserves an interactive policy request queued before dormant prefetch runs", async (t) => {
    const getSyntaxAvailabilityResult = { available: true, deferred: true };
    t.mock.method(editor, "getSyntaxAvailability", () => getSyntaxAvailabilityResult);
    const getScopeDescriptorsForBufferPositionsResult2 = [editor.getRootScopeDescriptor()];
    const scopes = t.mock.method(
      editor,
      "getScopeDescriptorsForBufferPositions",
      async () => getScopeDescriptorsForBufferPositionsResult2,
    );
    const MatchManager = require("../../lib/match-manager");
    const matchManager = new MatchManager(editor);
    try {
      assert.equal(matchManager.getAutomaticPolicy(), null);
      await Promise.resolve();
      await matchManager.pendingAutomaticScopes?.promise;
      assert.equal(scopes.mock.callCount(), 1);
      assert.notEqual(matchManager.getAutomaticPolicy(), null);
    } finally {
      matchManager.destroy();
    }
  });

  it("checks multi-cursor eligibility for automatic scopes without copying selections", async (t) => {
    editor.addCursorAtBufferPosition([1, 0]);
    const scope = editor.getRootScopeDescriptor();
    const getScopeDescriptorsForBufferPositionsResult3 = [scope, scope];
    const scopes = t.mock.method(
      editor,
      "getScopeDescriptorsForBufferPositions",
      async () => getScopeDescriptorsForBufferPositionsResult3,
    );
    const MatchManager = require("../../lib/match-manager");
    const matchManager = new MatchManager(editor);
    const snapshots = t.mock.method(editor, "getSelections");
    try {
      assert.equal(matchManager.getAutomaticPolicy(), null);
      await matchManager.refreshAutomaticScopes(true);
      assert.equal(scopes.mock.callCount(), 0);
      assert.equal(snapshots.mock.callCount(), 0);

      editor.getLastSelection().setBufferRange(new Range([1, 0], [1, 2]));
      snapshots.mock.resetCalls();
      await matchManager.refreshAutomaticScopes(true);

      assert.equal(scopes.mock.callCount(), 1);
      assert.equal(snapshots.mock.callCount(), 0);
    } finally {
      matchManager.destroy();
    }
  });

  it("keeps plain typing, newline and backspace available without failed-mode enrichment", (t) => {
    const Matcher = require("../../lib/bracket-matcher");
    const matcher = new Matcher(editor, editor.element, manager);
    try {
      mode.error = new Error("Known unavailable parser");
      t.mock.method(matcher, "getScopedSetting", () => {
        throw new Error("Failed syntax must not enrich typing");
      });
      editor.analyzeSyntax.mock.resetCalls();
      editor.setCursorBufferPosition([0, 5]);
      editor.insertText("x#");
      editor.insertNewline();
      editor.backspace();
      assert.equal(editor.getText(), "(one)x#\nother");
      assert.equal(editor.analyzeSyntax.mock.callCount(), 0);
      assert.equal(matcher.getScopedSetting.mock.callCount(), 0);
    } finally {
      matcher.destroy();
    }
  });

  it("does not erase a newer match or report an obsolete query failure", async (t) => {
    t.mock.method(console, "error", () => {});
    const obsolete = view.updateMatch(),
      oldQuery = queries.at(-1);
    editor.setCursorBufferPosition([0, 5]);
    queries.at(-1).resolve(pair());
    await view.matchPromise;
    const current = markers();
    oldQuery.reject(new Error("retired syntax failed"));
    await assert.rejects(obsolete);
    assert.deepEqual(markers(), current);
    assert.equal(
      current.every((marker) => !marker.isDestroyed()),
      true,
    );
    assert.equal(console.error.mock.callCount(), 0);
  });

  it("does not report a query failure after its epoch changes without a highlight event", async (t) => {
    t.mock.method(console, "error", () => {});
    const obsolete = view.updateMatch();
    epoch++;
    queries.at(-1).reject(new Error("retired syntax epoch"));
    await assert.rejects(obsolete);
    assert.equal(paint().length, 0);
    assert.equal(console.error.mock.callCount(), 0);
  });

  it("destroys retained markers once and ignores a reply after disposal", async () => {
    const previous = markers(),
      pending = view.updateMatch();
    view.destroy();
    view.destroy();
    queries.at(-1).resolve(pair());
    await pending;
    assert.equal(
      previous.every((marker) => marker.isDestroyed()),
      true,
    );
    assert.equal(paint().length, 0);
    assert.equal(view.startMarker, null);
    assert.equal(view.pendingMatchContext, null);
  });

  it("releases partially created markers when a decoration observer destroys the view", async () => {
    editor.setText("(other)");
    const pending = view.matchPromise;
    const count = editor.getMarkerCount();
    const subscription = editor.onDidAddDecoration(() => view.destroy());
    queries.at(-1).resolve(pair(6));
    await pending;
    subscription.dispose();
    assert.equal(paint().length, 0);
    assert.equal(editor.getMarkerCount(), count);
  });

  it("releases both markers when creating the second decoration fails", async (t) => {
    t.mock.method(console, "error", () => {});
    editor.setText("(other)");
    const pending = view.matchPromise;
    const count = editor.getMarkerCount();
    const decorate = editor.decorateMarker;
    let calls = 0;
    const failure = new Error("decoration failed");
    t.mock.method(editor, "decorateMarker", function (...args) {
      if (++calls === 2) throw failure;
      return decorate.apply(this, args);
    });
    queries.at(-1).resolve(pair(6));
    await assert.rejects(
      pending,
      (
        (expected) => (error) =>
          isDeepStrictEqual(error, expected)
      )(failure),
    );
    assert.equal(paint().length, 0);
    assert.equal(editor.getMarkerCount(), count);
  });
});
