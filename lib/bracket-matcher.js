const { CompositeDisposable, SourceRequest } = require("lumine");
const { adviseBefore, syntaxUnavailable } = require("./helpers");
const {
  selectionSource,
  bracketSelectionText,
  wrappedSource,
  precedingContext,
} = require("./text-source");

// Split editors share transactions, so pair provenance belongs to the buffer.
const latestPairInsertions = new WeakMap();

module.exports = class BracketMatcher {
  static isAutomaticPairInsertion(buffer, change) {
    const insertion = latestPairInsertions.get(buffer);
    if (!insertion || insertion.revision !== buffer.getTextRevision()) return false;
    const oldText = change.oldTextSource ?? change.oldText;
    const newText = change.newTextSource ?? change.newText;
    return (
      oldText.length === 0 &&
      newText.length === insertion.text.length &&
      insertion.start.isEqual(change.newRange.start) &&
      newText.slice(0) === insertion.text
    );
  }

  constructor(editor, editorElement, matchManager) {
    this.destroy = this.destroy.bind(this);
    this.insertText = this.insertText.bind(this);
    this.insertNewline = this.insertNewline.bind(this);
    this.backspace = this.backspace.bind(this);
    this.editor = editor;
    this.matchManager = matchManager;
    this.subscriptions = new CompositeDisposable();

    this.origEditorInsertText = this.editor.insertText.bind(this.editor);
    this.origEditorInsertNewline = this.editor.insertNewline.bind(this.editor);
    this.origEditorBackspace = this.editor.backspace.bind(this.editor);
    this.subscriptions.add(
      adviseBefore(this.editor, "insertText", this.insertText),
      adviseBefore(this.editor, "insertNewline", this.insertNewline),
      adviseBefore(this.editor, "backspace", this.backspace),
      this.editor.onDidChangeGrammar(() => this.resetClosingBrackets()),
      this.editor.onDidDestroy(this.destroy),
    );
    const syntaxSubscription = this.editor.onDidChangeSyntaxAvailability?.(() => {
      if (this.destroyed || !syntaxUnavailable(this.editor)) return;
      this.automaticEditController?.abort();
      this.automaticEditController = null;
      this.interpolationController?.abort();
      this.pendingInterpolation = null;
      this.matchManager.changeBracketsMode = false;
      this.resetClosingBrackets();
    });
    if (syntaxSubscription) this.subscriptions.add(syntaxSubscription);
    const inputSubscription = this.editor.onWillInsertText?.(() =>
      this.interpolationController?.abort(),
    );
    if (inputSubscription) this.subscriptions.add(inputSubscription);
  }

  insertText(text, options) {
    this.editor.commitSelectionPreview();
    if (syntaxUnavailable(this.editor)) return true;
    if (!text) return true;
    if (options?.signal?.aborted || options?.isCurrent?.() === false) return false;
    if (this.editor.isReadOnly() && !options?.bypassReadOnly) return true;
    if ((options && options.select) || (options && options.undo === "skip")) return true;

    if (this.matchManager.changeBracketsMode) {
      this.matchManager.changeBracketsMode = false;
      if (this.isClosingBracket(text)) {
        text = this.matchManager.pairedCharactersInverse[text];
      }
      if (this.isOpeningBracket(text)) {
        this.editor.mutateSelectedText((selection) => {
          const selectionText = bracketSelectionText(selection, {
            ...this.matchManager.pairedCharacters,
            ...this.matchManager.pairedCharactersInverse,
          });
          if (this.isOpeningBracket(selectionText)) {
            selection.insertText(text);
          }
          if (this.isClosingBracket(selectionText)) {
            selection.insertText(this.matchManager.pairedCharacters[text]);
          }
        });
        return false;
      }
    }

    if (text === "#" && this.editor.getBuffer().getLanguageMode().asynchronousSyntax) {
      if (this.getAutomaticPolicy() !== null && !this.allowsAutomaticPair("{")) return true;
      const result = this.insertInterpolation(options);
      return result?.then ? result : false;
    }

    if (this.wrapSelectionInBrackets(text)) return false;
    if (this.editor.hasMultipleCursors()) return true;
    const automatic = this.getAutomaticPolicy();
    const pairs = automatic?.pairedCharacters ?? this.matchManager.pairedCharacters;
    const inverse = automatic?.pairedCharactersInverse ?? this.matchManager.pairedCharactersInverse;

    // Most input cannot start or close a pair. An unresolved embedded scope
    // can still own a generated closer outside the root grammar's pair table.
    const opening = text === "#" || Object.hasOwn(pairs, text);
    const closing = Object.hasOwn(inverse, text);
    const unresolved = automatic === null;
    if (!opening && !closing && !(unresolved && this.closingBrackets?.getMarkerCount())) return;
    return this.insertPair(text, options, { pairs, opening, closing, unresolved });
  }

  insertPair(text, options, { pairs, opening, closing, unresolved }) {
    let autoCompleteOpeningBracket, pair;
    const cursorBufferPosition = this.editor.getCursorBufferPosition();
    const nextCharacter = this.editor.getTextInBufferRange([
      cursorBufferPosition,
      cursorBufferPosition.traverse([0, 1]),
    ]);
    if (!opening && nextCharacter !== text) return;
    const context = precedingContext(this.editor, cursorBufferPosition);
    const previousCharacter = context.previousCharacter;

    const hasWordAfterCursor = /\w/.test(nextCharacter);
    const hasWordBeforeCursor = /\w/.test(previousCharacter);
    const hasQuoteBeforeCursor = this.isQuote(previousCharacter) && previousCharacter === text[0];
    const hasEscapeCharacterBeforeCursor = context.escaped;
    const hasEscapeSequenceBeforeCursor = context.escapeSequence;

    if (text === "#" && this.isCursorOnInterpolatedString()) {
      autoCompleteOpeningBracket =
        this.getScopedSetting("bracket-matcher.autocompleteBrackets") &&
        this.allowsAutomaticPair("{") &&
        !hasEscapeCharacterBeforeCursor;
      text += "{";
      pair = "}";
    } else {
      autoCompleteOpeningBracket =
        Object.hasOwn(pairs, text) &&
        this.allowsAutomaticPair(text) &&
        !hasWordAfterCursor &&
        this.getScopedSetting("bracket-matcher.autocompleteBrackets") &&
        !(
          this.isQuote(text) &&
          (hasWordBeforeCursor || hasQuoteBeforeCursor || hasEscapeSequenceBeforeCursor)
        ) &&
        !hasEscapeCharacterBeforeCursor;
      pair = pairs[text];
    }

    if (
      nextCharacter === text &&
      !hasEscapeCharacterBeforeCursor &&
      (closing || unresolved) &&
      this.editor.getLastSelection().isEmpty()
    ) {
      const marker = this.closerAt(cursorBufferPosition);
      if (unresolved && marker) {
        // The worker may still be resolving the scope after the last
        // character inside an automatic pair. Only a tracked closing
        // position can wait for that answer. Other input stays immediate.
        const pending = this.matchManager.refreshAutomaticScopes(true);
        if (pending)
          return this.resumePair(pending, marker, options, (current) => {
            if (
              current &&
              Object.hasOwn(current.pairedCharactersInverse, text) &&
              this.allowsAutomaticPair(text)
            )
              return this.skipClosingBracket(marker);
            return this.origEditorInsertText(text, options);
          });
      } else if (
        closing &&
        this.allowsAutomaticPair(text) &&
        (marker || this.getScopedSetting("bracket-matcher.alwaysSkipClosingPairs"))
      ) {
        this.skipClosingBracket(marker);
        return false;
      }
    }

    if (autoCompleteOpeningBracket) {
      const buffer = this.editor.getBuffer();
      const mode = buffer.getLanguageMode();
      const insertion = text + pair;
      const start = this.editor.getLastSelection().getBufferRange().start;
      const end = start.traverse([0, insertion.length]);
      const recordInsertion = (commit) => {
        const before = buffer.getTextRevision();
        const inserted = () =>
          !this.destroyed &&
          buffer.getLanguageMode() === mode &&
          buffer.getTextRevision() === before + 1 &&
          buffer.getTextInRange([start, end]) === insertion;
        let tracked = false;
        const track = () => {
          if (tracked || !inserted()) return;
          tracked = true;
          this.trackClosingBracket(start.traverse([0, text.length]), pair, text.at(-1));
        };
        // Worker input restores the final selection inside the transaction
        // and takes its history snapshot before returning from commit().
        const subscription = mode.asynchronousSyntax
          ? this.editor.onDidChangeSelectionBufferRange(track)
          : null;
        let result;
        try {
          result = commit();
        } finally {
          subscription?.dispose();
        }
        // A synchronous observer can edit again or switch the grammar.
        if (result !== false && inserted()) {
          latestPairInsertions.set(buffer, {
            matcher: this,
            revision: buffer.getTextRevision(),
            start,
            text: insertion,
          });
          track();
        }
        return result;
      };
      if (mode.asynchronousSyntax) {
        return this.editor.transactWithAutoIndentation(
          (editor) => {
            if (editor.insertText(insertion) === false) return false;
            editor.moveLeft();
          },
          {
            ...this.automaticEditOptions(options),
            withCommit: (commit) =>
              options?.withCommit
                ? options.withCommit(() => recordInsertion(commit))
                : recordInsertion(commit),
          },
        );
      }
      this.editor.transact(() => {
        const inserted = recordInsertion(() =>
          this.origEditorInsertText(insertion, { bypassReadOnly: options?.bypassReadOnly }),
        );
        if (
          inserted !== false &&
          !this.destroyed &&
          this.editor.getCursorBufferPosition().isEqual(end)
        )
          this.editor.moveLeft();
      });
      return false;
    }
  }

  automaticEditOptions(options) {
    // The automatic edit can still be preparing indentation after scope
    // lookup has finished. Both the caller and the package own its lifetime.
    const { signal } = (this.automaticEditController ??= new AbortController());
    return {
      ...options,
      signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal,
    };
  }

  trackClosingBracket(start, closing, opening) {
    if (this.destroyed || !closing) return;
    const range = [start, start.traverse([0, closing.length])];
    if (this.editor.getTextInBufferRange(range) !== closing) return;
    // Track the generated character itself. Typing before it moves the
    // marker. Replacing it removes the marker even if the offset is reused.
    this.closingBrackets ??= this.editor.getBuffer().addMarkerLayer({
      destroyInvalidatedMarkers: true,
      maintainHistory: true,
    });
    this.closingBrackets.markRange(range, { invalidate: "inside", opening });
  }

  resetClosingBrackets() {
    // Retire the layer identity too. Undo must not restore a closer that
    // belonged to a previous grammar or package lifetime.
    this.closingBrackets?.destroy();
    this.closingBrackets = null;
  }

  closerAt(position) {
    return this.closingBrackets
      ?.findMarkers({ startPosition: position })
      .find((marker) => marker.isValid());
  }

  skipClosingBracket(marker) {
    marker?.destroy();
    this.editor.moveRight();
  }

  async resumePair(pending, marker, options, complete) {
    const { editor } = this;
    const publish = editor.captureTextInputPublication();
    const source = new SourceRequest(editor, this.subscriptions);
    const cancel = () => source.dispose();
    const listeners = new CompositeDisposable(
      editor.onDidChangeSelectionSet(cancel),
      editor.onDidChangeSelectionPreview(cancel),
      editor.onDidChangeReadOnly(cancel),
    );
    options?.signal?.addEventListener("abort", cancel, { once: true });
    try {
      await source.wait(pending);
      if (!source.current() || options?.signal?.aborted || options?.isCurrent?.() === false)
        return false;
      const policy =
        !syntaxUnavailable(editor) &&
        !marker.isDestroyed() &&
        marker.isValid() &&
        marker.getRange().start.isEqual(editor.getCursorBufferPosition())
          ? this.getAutomaticPolicy()
          : null;
      return publish(() => complete(policy));
    } finally {
      options?.signal?.removeEventListener("abort", cancel);
      listeners.dispose();
      source.dispose();
    }
  }

  insertNewline(options) {
    return this.editInsidePair(true, options);
  }

  backspace(options) {
    return this.editInsidePair(false, options);
  }

  editInsidePair(newline, options) {
    const { editor } = this;
    editor.commitSelectionPreview();
    if (
      syntaxUnavailable(editor) ||
      editor.hasMultipleCursors() ||
      !editor.getLastSelection().isEmpty()
    )
      return;
    if (options?.signal?.aborted || options?.isCurrent?.() === false) return false;
    if (editor.isReadOnly() && !options?.bypassReadOnly) return;
    const position = editor.getCursorBufferPosition();
    const { previousCharacter, escaped } = precedingContext(editor, position);
    if (!previousCharacter || escaped) return;
    const next = editor.getTextInBufferRange([position, position.traverse([0, 1])]);
    if (!next) return;
    const matches = (policy) => {
      const pairs = policy ?? this.matchManager;
      const map = newline ? pairs.pairsWithExtraNewline : pairs.pairedCharacters;
      return (
        map[previousCharacter] === next &&
        this.allowsAutomaticPair(previousCharacter) &&
        (newline || this.getScopedSetting("bracket-matcher.autocompleteBrackets"))
      );
    };
    const policy = this.getAutomaticPolicy();
    if (policy === null) {
      // Only a previously generated empty pair can require a decision.
      // In particular, ordinary Backspace inside a pair never waits.
      const marker = this.closerAt(position);
      if (!marker || marker.getProperties().opening !== previousCharacter) return;
      const pending = this.matchManager.refreshAutomaticScopes(true);
      if (!pending) return;
      return this.resumePair(pending, marker, options, (current) => {
        if (current && matches(current)) return this.applyPairEdit(newline, options);
        return newline ? this.origEditorInsertNewline(options) : this.origEditorBackspace(options);
      });
    }
    if (!matches(policy)) return;
    const result = this.applyPairEdit(newline, options);
    return result?.then ? result : false;
  }

  applyPairEdit(newline, options) {
    const { editor } = this;
    const writeOptions = { bypassReadOnly: options?.bypassReadOnly };
    if (!newline) {
      editor.transact(editor.isApplyingTextInput() ? editor.getUndoGroupingInterval() : 0, () => {
        editor.moveLeft();
        editor.delete(writeOptions);
        editor.delete(writeOptions);
      });
      return;
    }
    const autoIndent = this.getScopedSetting("editor.autoIndent");
    const insert = (target, write) => {
      if (write("\n\n", writeOptions) === false) return false;
      target.moveUp();
      if (autoIndent) {
        const row = target.getCursorBufferPosition().row;
        target.autoIndentBufferRows(row, row + 1, writeOptions);
      }
    };
    if (editor.getBuffer().getLanguageMode().asynchronousSyntax)
      return editor.transactWithAutoIndentation(
        (draft) => insert(draft, (text) => draft.insertText(text)),
        this.automaticEditOptions(options),
      );
    editor.transact(() => insert(editor, this.origEditorInsertText));
  }

  removeBrackets() {
    let bracketsRemoved = false;
    this.editor.mutateSelectedText((selection) => {
      let selectionEnd;
      if (!this.selectionIsWrappedByMatchingBrackets(selection)) return;

      const range = selection.getBufferRange();
      const options = { reversed: selection.isReversed() };
      const selectionStart = range.start;
      if (range.start.row === range.end.row) {
        selectionEnd = range.end.traverse([0, -2]);
      } else {
        selectionEnd = range.end.traverse([0, -1]);
      }

      const buffer = this.editor.getBuffer();
      const start = buffer.characterIndexForPosition(range.start);
      const end = buffer.characterIndexForPosition(range.end);
      buffer.setTextInIndependentRanges([
        { range: [range.start, buffer.positionForCharacterIndex(start + 1)], text: "" },
        { range: [buffer.positionForCharacterIndex(end - 1), range.end], text: "" },
      ]);
      selection.setBufferRange([selectionStart, selectionEnd], options);
      bracketsRemoved = true;
    });
    return bracketsRemoved;
  }

  wrapSelectionInBrackets(bracket) {
    if (!this.editor.hasNonEmptySelection()) return false;
    return this.wrapSelectedText(bracket);
  }

  wrapSelectedText(bracket) {
    const typedText = bracket;
    const pairs = this.getAutomaticPolicy()?.pairedCharacters ?? this.matchManager.pairedCharacters;
    let pair;
    if (bracket === "#") {
      if (!this.allowsAutomaticPair("{")) return false;
      if (!this.isCursorOnInterpolatedString()) return false;
      bracket = "#{";
      pair = "}";
    } else {
      if (!Object.hasOwn(pairs, bracket)) return false;
      if (!this.allowsAutomaticPair(bracket)) return false;
      pair = pairs[bracket];
    }

    if (!this.getScopedSetting("bracket-matcher.wrapSelectionsInBrackets")) return false;
    if (
      bracket === "#{" &&
      !this.editor
        .getSelections()
        .some((selection) => !selection.isEmpty() && selection.getBufferRange().isSingleLine())
    )
      return false;

    let selectionWrapped = false;
    this.editor.mutateSelectedText((selection) => {
      let selectionEnd;
      if (selection.isEmpty()) {
        selection.insertText(typedText);
        return;
      }

      // Don't wrap in #{} if the selection spans more than one line
      if (bracket === "#{" && !selection.getBufferRange().isSingleLine()) return;

      selectionWrapped = true;
      const range = selection.getBufferRange();
      const options = { reversed: selection.isReversed() };
      this.editor.getBuffer().setTextInIndependentRanges([
        { range: [range.start, range.start], text: bracket },
        { range: [range.end, range.end], text: pair },
      ]);
      const selectionStart = range.start.traverse([0, bracket.length]);
      if (range.start.row === range.end.row) {
        selectionEnd = range.end.traverse([0, bracket.length]);
      } else {
        selectionEnd = range.end;
      }
      selection.setBufferRange([selectionStart, selectionEnd], options);
    });

    return selectionWrapped;
  }

  isQuote(string) {
    return /['"`]/.test(string);
  }

  isCursorOnInterpolatedString() {
    return require("./syntax-analysis").interpolated(this.editor, {
      position: this.editor.getCursorBufferPosition(),
    });
  }

  insertInterpolation(options) {
    const editor = this.editor;
    const buffer = editor.getBuffer();
    const mode = buffer.getLanguageMode();
    const automaticPolicy = this.getAutomaticPolicy();
    const unknownScope = automaticPolicy === null;
    const automaticScope = automaticPolicy?.scope;
    const policyVersion = this.matchManager.automaticPolicyVersion;
    const wrap =
      unknownScope ||
      this.getScopedSetting("bracket-matcher.wrapSelectionsInBrackets", automaticScope);
    const autocomplete =
      unknownScope || this.getScopedSetting("bracket-matcher.autocompleteBrackets", automaticScope);
    const automaticPair = unknownScope || this.allowsAutomaticPair("{");
    const singleCursor = !editor.hasMultipleCursors();
    const records = new Map();
    const orderedRecords = [];
    for (const selection of editor.getSelectionsOrderedByBufferPosition()) {
      const range = selection.getBufferRange();
      const position = selection.cursor.getBufferPosition();
      const escaped = precedingContext(editor, position).escaped;
      const canWrap = !range.isEmpty() && range.isSingleLine();
      const canComplete = singleCursor && !escaped;
      const record = {
        selection,
        range: range.copy(),
        text: canWrap ? selectionSource(selection) : null,
        reversed: selection.isReversed(),
        canWrap,
        canComplete,
        eligible: automaticPair && ((wrap && canWrap) || (autocomplete && canComplete)),
      };
      records.set(selection.id, record);
      orderedRecords.push(record);
    }
    // Commit the key immediately. A later syntax answer may enrich that exact
    // insertion, but never delay, reorder or overwrite subsequent typing.
    const beforeRevision = buffer.getTextRevision();
    const appliedBatches = [];
    const appliedChanges = buffer.onDidApplyChanges((batch) => appliedBatches.push(batch));
    let acceptedTarget = false;
    const acceptance = editor.onWillInsertText?.(({ text }) => {
      if (text !== "#") return;
      acceptedTarget =
        buffer.getTextRevision() === beforeRevision &&
        editor.getCursorCount() === records.size &&
        editor.getSelections().every((selection) => {
          const record = records.get(selection.id);
          return (
            record?.selection === selection && selection.getBufferRange().isEqual(record.range)
          );
        });
    });
    let insertion;
    try {
      insertion = this.origEditorInsertText("#", options);
    } finally {
      acceptance?.dispose();
      appliedChanges.dispose();
    }
    // Queued preparation owns its future insertion. Optional interpolation
    // cannot claim text that was rejected, redirected or has not appeared yet.
    if (insertion?.then) {
      this.pendingInterpolation = insertion;
      return insertion;
    }
    const appliedInput = appliedBatches[0];
    // Bind the complete deleted extent as well as its start. An enclosing
    // transaction without an owned published batch leaves only ordinary input.
    if (
      !acceptedTarget ||
      !Array.isArray(insertion) ||
      appliedBatches.length !== 1 ||
      appliedInput.beforeRevision !== beforeRevision ||
      appliedInput.afterRevision !== buffer.getTextRevision() ||
      appliedInput.changes.length !== orderedRecords.length ||
      buffer.getTextRevision() !== beforeRevision + records.size ||
      insertion.length !== editor.getCursorCount()
    )
      return insertion;
    const inputSelections = editor.getSelections();
    const liveSelections = new Set(inputSelections);
    if (
      insertion.some((range, index) => {
        const record = orderedRecords[index];
        const change = appliedInput.changes[index];
        if (!range || !record) return true;
        const expectedStart = index
          ? insertion[index - 1].end.traverse(
              record.range.start.traversalFrom(orderedRecords[index - 1].range.end),
            )
          : record.range.start;
        return (
          range.start.row !== range.end.row ||
          range.end.column - range.start.column !== 1 ||
          !range.start.isEqual(expectedStart) ||
          !change.oldRange.start.isEqual(expectedStart) ||
          !change.oldRange.getExtent().isEqual(record.range.getExtent()) ||
          !change.newRange.isEqual(range) ||
          change.newText !== "#" ||
          buffer.getTextInRange(range) !== "#" ||
          !liveSelections.has(record.selection) ||
          !record.selection.isEmpty() ||
          !record.selection.cursor.getBufferPosition().isEqual(range.end)
        );
      })
    )
      return insertion;
    const revision = buffer.getTextRevision();
    const syntaxEpoch = mode.getSyntaxRequestEpoch?.();
    const selections = inputSelections.map((selection) => ({
      selection,
      range: selection.getBufferRange(),
      position: selection.cursor.getBufferPosition(),
      record: records.get(selection.id),
    }));
    if (!selections.some(({ record }) => record?.eligible)) return;
    if (syntaxUnavailable(editor)) return;
    this.interpolationController?.abort();
    const controller = (this.interpolationController = new AbortController());
    const pending = editor
      .analyzeSyntax(
        require.resolve("./syntax-analysis"),
        "interpolationContexts",
        {
          positions: selections.map(({ position }) => position.traverse([0, -1])),
        },
        { signal: controller.signal },
      )
      .then((allowed) => {
        if (
          !allowed ||
          controller.signal.aborted ||
          editor.isDestroyed() ||
          (editor.isReadOnly() && !options?.bypassReadOnly) ||
          this.destroyed ||
          buffer.getLanguageMode() !== mode ||
          mode.getSyntaxRequestEpoch?.() !== syntaxEpoch ||
          buffer.getTextRevision() !== revision ||
          (policyVersion !== undefined &&
            this.matchManager.automaticPolicyVersion !== policyVersion) ||
          (!unknownScope &&
            (this.getScopedSetting("bracket-matcher.autocompleteBrackets", automaticScope) !==
              autocomplete ||
              this.allowsAutomaticPair("{", automaticScope) !== automaticPair ||
              this.getScopedSetting("bracket-matcher.wrapSelectionsInBrackets", automaticScope) !==
                wrap)) ||
          selections.length !== editor.getCursorCount() ||
          selections.some(
            ({ selection, range }) =>
              selection.destroyed || !selection.getBufferRange().isEqual(range),
          )
        )
          return;
        const plans = selections.flatMap(({ selection, position, record }, index) => {
          const result = allowed[index];
          const scope = result?.scopes ?? automaticScope ?? editor.getRootScopeDescriptor();
          const interpolated = typeof result === "boolean" ? result : result?.interpolated;
          const wrapping =
            record?.canWrap &&
            this.getScopedSetting("bracket-matcher.wrapSelectionsInBrackets", scope);
          const completing =
            record?.canComplete &&
            this.getScopedSetting("bracket-matcher.autocompleteBrackets", scope);
          return interpolated &&
            record?.eligible &&
            (wrapping || completing) &&
            this.allowsAutomaticPair("{", scope)
            ? [
                {
                  selection,
                  record: { ...record, text: wrapping ? record.text : null },
                  range: [position.traverse([0, -1]), position],
                  text: wrapping ? wrappedSource(record.text, "#{", "}") : "#{}",
                },
              ]
            : [];
        });
        if (!plans.length) return;
        const markers = plans.map(({ range }) =>
          editor.markBufferRange(range, { invalidate: "never" }),
        );
        try {
          editor.transact(() => {
            buffer.setTextInIndependentRanges(
              plans.map(({ range, text }) => ({ range, text })),
              { expectedRevision: revision },
            );
            for (let i = 0; i < plans.length; i++) {
              const range = markers[i].getBufferRange();
              const { selection, record } = plans[i];
              selection.setBufferRange(
                [range.start.traverse([0, 2]), range.end.traverse([0, -1])],
                { reversed: record.reversed },
              );
              if (!record.text) this.trackClosingBracket(range.start.traverse([0, 2]), "}", "{");
            }
          });
          buffer.groupLastChanges();
        } finally {
          for (const marker of markers) marker.destroy();
        }
      });
    this.pendingInterpolation = pending;
    void pending.catch((error) => {
      if (!controller.signal.aborted && !this.destroyed)
        console.error("Unable to complete string interpolation", error);
    });
  }

  getAutomaticPolicy() {
    return this.matchManager.getAutomaticPolicy?.();
  }

  allowsAutomaticPair(character, scope) {
    const policy = scope
      ? this.matchManager.automaticPolicyForScope?.(scope)
      : this.getAutomaticPolicy();
    if (policy === null) return false;
    const disabled =
      policy?.autocompleteDisabledCharacters ?? this.matchManager.autocompleteDisabledCharacters;
    if (!disabled?.size) return true;
    const pairs = policy?.pairedCharacters ?? this.matchManager.pairedCharacters;
    const inverse = policy?.pairedCharactersInverse ?? this.matchManager.pairedCharactersInverse;
    const opening = Object.hasOwn(pairs ?? {}, character)
      ? character
      : (inverse?.[character] ?? character);
    return !disabled.has(opening);
  }

  isOpeningBracket(string) {
    return Object.hasOwn(this.matchManager.pairedCharacters, string);
  }

  isClosingBracket(string) {
    return Object.hasOwn(this.matchManager.pairedCharactersInverse, string);
  }

  selectionIsWrappedByMatchingBrackets(selection) {
    if (selection.isEmpty()) return false;
    const selectedText = selectionSource(selection);
    if (selectedText.length < 2) return false;
    const firstCharacter = selectedText.slice(0, 1);
    const lastCharacter = selectedText.slice(-1);
    return this.matchManager.pairedCharacters[firstCharacter] === lastCharacter;
  }

  destroy() {
    this.destroyed = true;
    this.automaticEditController?.abort();
    const buffer = this.editor.getBuffer();
    if (latestPairInsertions.get(buffer)?.matcher === this) latestPairInsertions.delete(buffer);
    this.interpolationController?.abort();
    this.resetClosingBrackets();
    this.subscriptions.dispose();
  }

  unsubscribe() {
    this.destroy();
  }

  getScopedSetting(key, scope) {
    return lumine.config.get(key, {
      scope: scope ?? this.getAutomaticPolicy()?.scope ?? this.editor.getRootScopeDescriptor(),
    });
  }
};
