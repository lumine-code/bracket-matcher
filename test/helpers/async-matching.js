const path = require("path");

// Observe the current package generation's real operations. Tests still drive
// commands and edits through the editor, then await the work they started.
module.exports = function observeMatching(t, pack) {
  const pending = new Map();
  const remember = (editor, promise) => {
    if (!promise?.then) return;
    let promises = pending.get(editor);
    if (!promises) pending.set(editor, (promises = new Set()));
    promises.add(promise);
    const done = () => promises.delete(promise);
    promise.then(done, done);
  };
  const View = require(path.join(pack.path, "lib/bracket-matcher-view"));
  const MatchManager = require(path.join(pack.path, "lib/match-manager"));
  const refresh = MatchManager.prototype.refreshAutomaticScopes;
  t.mock.method(MatchManager.prototype, "refreshAutomaticScopes", function (...args) {
    const result = refresh.apply(this, args);
    remember(this.editor, result);
    return result;
  });
  for (const name of [
    "updateMatch",
    "querySyntax",
    "selectMatchingBrackets",
    "selectInsideBrackets",
    "goToMatchingBracket",
    "gotoPrecedingStartBracket",
    "closeTag",
    "removeMatchingBrackets",
  ]) {
    const original = View.prototype[name];
    t.mock.method(View.prototype, name, function (...args) {
      const result = original.apply(this, args);
      remember(this.editor, result);
      return result;
    });
  }
  const Matcher = require(path.join(pack.path, "lib/bracket-matcher"));
  const insert = Matcher.prototype.insertInterpolation;
  t.mock.method(Matcher.prototype, "insertInterpolation", function (...args) {
    const result = insert.apply(this, args);
    remember(this.editor, this.pendingInterpolation);
    return result;
  });
  return async function waitForMatching(editor) {
    await editor.whenGrammarSettled();
    await editor.getBuffer().getLanguageMode().refresh?.();
    await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
    while (pending.get(editor)?.size) await Promise.all([...pending.get(editor)]);
  };
};
