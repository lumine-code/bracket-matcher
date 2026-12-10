describe("automatic pair insertion service", () => {
  let editor, buffer, pack, previousExecution;

  beforeEach(() => {
    jasmine.useRealClock();
    previousExecution = lumine.grammars.syntaxExecution;
  });

  afterEach(() => {
    editor?.destroy();
    lumine.grammars.syntaxExecution = previousExecution;
  });

  async function openJavaScript(execution) {
    lumine.grammars.syntaxExecution = execution;
    await lumine.packages.activatePackage("language-javascript");
    pack = await lumine.packages.activatePackage("bracket-matcher");
    lumine.config.set("bracket-matcher.autocompleteBrackets", true);
    lumine.config.set("bracket-matcher.autocompleteCharacters", ["()"]);
    lumine.config.set("bracket-matcher.autocompleteCharacters", ["[]"], {
      scopeSelector: ".source.js",
    });
    editor = await lumine.workspace.open();
    editor.update({ autoIndent: false });
    buffer = editor.getBuffer();
    lumine.grammars.assignLanguageMode(buffer, "source.js");
    await editor.whenGrammarSettled();
    await editor.getScopeDescriptorsForBufferPositions(editor.getCursorBufferPositions());
  }

  async function latestInsertion(text) {
    const idle = new Promise((resolve) => {
      const subscription = buffer.onDidStopChanging(({ transactions }) => {
        subscription.dispose();
        resolve(transactions.at(-1));
      });
    });
    await editor.insertText(text);
    const transaction = await idle;
    expect(transaction.origin).toBe("edit");
    expect(transaction.changes.length).toBe(1);
    return transaction.changes[0];
  }

  for (const execution of ["inline", "worker"]) {
    it(`recognizes a configured pair and rejects identical ordinary text with ${execution} syntax`, async () => {
      await openJavaScript(execution);
      const service = pack.mainModule.provideBracketMatcher();

      const automatic = await latestInsertion("[");
      expect(automatic.newText).toBe("[]");
      expect(service.isAutomaticPairInsertion(buffer, automatic)).toBe(true);

      editor.undo();
      editor.setCursorBufferPosition([0, 0]);
      const ordinary = await latestInsertion("[]");
      expect(ordinary.newText).toBe(automatic.newText);
      expect(ordinary.newRange).toEqual(automatic.newRange);
      expect(service.isAutomaticPairInsertion(buffer, ordinary)).toBe(false);
      expect(service.isAutomaticPairInsertion(buffer, automatic)).toBe(false);
    });
  }

  it("does not claim a same-text rewrite made by an insertion observer", async () => {
    await openJavaScript("inline");
    const service = pack.mainModule.provideBracketMatcher();
    const subscription = editor.onDidInsertText(({ text, range }) => {
      buffer.delete(range);
      buffer.insert(range.start, text);
    });
    try {
      const change = await latestInsertion("[");
      expect(change.newText).toBe("[]");
      expect(service.isAutomaticPairInsertion(buffer, change)).toBe(false);
    } finally {
      subscription.dispose();
    }
  });

  it("clears insertion provenance when the provider deactivates", async () => {
    await openJavaScript("inline");
    const service = pack.mainModule.provideBracketMatcher();
    const change = await latestInsertion("[");
    expect(service.isAutomaticPairInsertion(buffer, change)).toBe(true);

    await lumine.packages.deactivatePackage("bracket-matcher");
    expect(service.isAutomaticPairInsertion(buffer, change)).toBe(false);
  });
});
