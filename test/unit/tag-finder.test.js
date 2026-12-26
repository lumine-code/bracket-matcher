const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const TagFinder = require("../../lib/tag-finder");
const tagFinder = new TagFinder();

describe("closeTag", () => {
  describe("TagFinder::parseFragment", () => {
    const fragment = "<html><head><body></body>";

    it("returns the last not closed elem in fragment, matching a given pattern", () => {
      const stack = tagFinder.parseFragment(fragment, [], /<(\w+)|<\/(\w*)/, () => true);
      assert.equal(stack[stack.length - 1], "head");
    });

    it("stops when cond become true", () => {
      const stack = tagFinder.parseFragment(fragment, [], /<(\w+)|<\/(\w*)/, () => false);
      assert.equal(stack.length, 0);
    });

    it("uses the given match expression to match tags", () => {
      const stack = tagFinder.parseFragment(fragment, [], /<(body)|(notag)/, () => true);
      assert.equal(stack[stack.length - 1], "body");
    });
  });

  describe("TagFinder::tagsNotClosedInFragment", () => {
    it("returns the outermost tag not closed in an HTML fragment", () => {
      const fragment = "<html><head></head><body><h1><p></p>";
      const tags = tagFinder.tagsNotClosedInFragment(fragment);
      assert.deepEqual(tags, ["html", "body", "h1"]);
    });

    it("is not confused by tag attributes", () => {
      const fragment = '<html><head></head><body class="c"><h1 class="p"><p></p>';
      const tags = tagFinder.tagsNotClosedInFragment(fragment);
      assert.deepEqual(tags, ["html", "body", "h1"]);
    });

    it("is not confused by namespace prefixes", () => {
      const fragment = "<xhtml:html><xhtml:body><xhtml:h1>";
      const tags = tagFinder.tagsNotClosedInFragment(fragment);
      assert.deepEqual(tags, ["xhtml:html", "xhtml:body", "xhtml:h1"]);
    });
  });

  describe("TagFinder::tagDoesNotCloseInFragment", () => {
    it("returns true if the given tag is not closed in the given fragment", () => {
      const fragment = "</other1></other2></html>";
      assert.equal(tagFinder.tagDoesNotCloseInFragment("body", fragment), true);
    });

    it("returns false if the given tag is closed in the given fragment", () => {
      const fragment = "</other1></body></html>";
      assert.equal(tagFinder.tagDoesNotCloseInFragment(["body"], fragment), false);
    });

    it("returns true even if the given tag is re-opened and re-closed", () => {
      const fragment = "<other> </other><body></body><html>";
      assert.equal(tagFinder.tagDoesNotCloseInFragment(["body"], fragment), true);
    });

    it("returns false even if the given tag is re-opened and re-closed before closing", () => {
      const fragment = "<other> </other><body></body></body><html>";
      assert.equal(tagFinder.tagDoesNotCloseInFragment(["body"], fragment), false);
    });
  });

  describe("closingTagForFragments", () => {
    for (const [name, before, after, expected] of [
      [
        "returns the last opened in preFragment tag that is not closed in postFragment",
        "<html><head></head><body><h1></h1><p>",
        "</body></html>",
        "p",
      ],
      ["correctly handles empty postFragment", "<html><head></head><body><h1></h1><p>", "", "p"],
      ["correctly handles malformed tags", "<html><head></head></htm", "", "html"],
      [
        "returns null if there is no open tag to be closed",
        "<html><head></head><body><h1></h1><p>",
        "</p></body></html>",
        null,
      ],
      [
        "correctly closes tags containing hyphens",
        "<html><head></head><body><h1></h1><my-element>",
        "</body></html>",
        "my-element",
      ],
      [
        "correctly closes tags containing attributes",
        '<html><head></head><body class="foo bar"><div>',
        "</body></html>",
        "div",
      ],
      [
        "correctly closes tags containing an XML namespace",
        "<html><head></head><body><custom:tag>",
        "</body></html>",
        "custom:tag",
      ],
      [
        "correctly closes tags containing multiple XML namespaces",
        "<html><head></head><body><custom:custom2:tag>",
        "</body></html>",
        "custom:custom2:tag",
      ],
      [
        "correctly closes tags in the present of JSX tags containing member accesses",
        "<Foo><Bar.Baz></Bar.Baz>",
        "",
        "Foo",
      ],
      [
        "correctly closes JSX tags containing member accesses",
        "<Foo.Bar><div></div>",
        "",
        "Foo.Bar",
      ],
      [
        "correctly closes JSX tags containing deep member accesses",
        "<Foo.Bar.Baz><div></div>",
        "",
        "Foo.Bar.Baz",
      ],
      [
        "correctly closes tags when there are other tags with the same prefix",
        "<thead><th>",
        "</thead>",
        "th",
      ],
    ]) {
      it(name, () => assert.equal(tagFinder.closingTagForFragments(before, after), expected));
    }
  });
});
