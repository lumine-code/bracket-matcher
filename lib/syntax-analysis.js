const { Point } = require("lumine");
const SyntaxMatcher = require("./syntax-matcher");
const METHODS = new Set([
  "selections",
  "findMatchingEndBracket",
  "findMatchingStartBracket",
  "findPrecedingStartBracket",
  "findMatchingTagNameRangesWithSyntaxTree",
  "findMatchingTagsWithSyntaxTree",
  "findCurrentPair",
  "findPairAtPosition",
]);

exports.query = function (context, { method, args = [], position, pairs, inverse, regexes }) {
  const editor = {
    ...context,
    getTextInRange: context.getTextInBufferRange,
    getCursorBufferPosition: () => Point.fromObject(position),
  };
  const matcher = new SyntaxMatcher(editor, {
    pairedCharacters: pairs,
    pairedCharactersInverse: inverse,
    pairRegexes: regexes,
  });
  if (method === "state") {
    const pair = matcher.findCurrentPair();
    return {
      pair,
      tags:
        pair.position && pair.matchPosition
          ? {}
          : matcher.findMatchingTagNameRangesWithSyntaxTree(),
    };
  }
  if (!METHODS.has(method)) throw new Error(`Unknown bracket analysis: ${method}`);
  if (
    [
      "findMatchingEndBracket",
      "findMatchingStartBracket",
      "findPrecedingStartBracket",
      "findPairAtPosition",
    ].includes(method)
  )
    args[0] = Point.fromObject(args[0]);
  if (method === "findMatchingTagsWithSyntaxTree" && args[1]) args[1] = Point.fromObject(args[1]);
  return matcher[method](...args);
};

exports.interpolated = function (context, { position }) {
  const node = context.getSyntaxNodeAtBufferPosition(
    position,
    (node, grammar) =>
      grammar.scopeName === "source.ruby" &&
      /string|symbol/.test(node.type) &&
      Boolean(node.firstChild && ['"', ':"', "%("].includes(node.firstChild.text)),
  );
  return Boolean(node);
};

exports.interpolations = (context, { positions }) =>
  positions.map((position) => exports.interpolated(context, { position }));

exports.interpolationContexts = (context, { positions }) =>
  positions.map((position) => ({
    interpolated: exports.interpolated(context, { position }),
    scopes: context.scopeDescriptorForBufferPosition(position).getScopesArray(),
  }));
