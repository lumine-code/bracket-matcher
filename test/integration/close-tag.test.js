const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const TagFinder = require("../../lib/tag-finder");
const tagFinder = new TagFinder();

describe("closeTag", () => {
  describe("TagFinder::parseFragment", () => {
    let fragment = "";

    beforeEach(() => (fragment = "<html><head><body></body>"));

    it("returns the last not closed elem in fragment, matching a given pattern", () => {
      const stack = tagFinder.parseFragment(fragment, [], /<(\w+)|<\/(\w*)/, () => true);
      assert.equal(stack[stack.length - 1], "head");
    });

    it("stops when cond become true", () => {
      const stack = tagFinder.parseFragment(fragment, [], /<(\w+)|<\/(\w*)/, () => false);
      assert.ok(stack.length === 0);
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

  describe("TagFinder::closingTagForFragments", () => {
    it("returns the last opened in preFragment tag that is not closed in postFragment", () => {
      const preFragment = "<html><head></head><body><h1></h1><p>";
      const postFragment = "</body></html>";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "p");
    });

    it("correctly handles empty postFragment", () => {
      const preFragment = "<html><head></head><body><h1></h1><p>";
      const postFragment = "";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "p");
    });

    it("correctly handles malformed tags", () => {
      const preFragment = "<html><head></head></htm";
      const postFragment = "";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "html");
    });

    it("returns null if there is no open tag to be closed", () => {
      const preFragment = "<html><head></head><body><h1></h1><p>";
      const postFragment = "</p></body></html>";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), null);
    });

    it("correctly closes tags containing hyphens", () => {
      const preFragment = "<html><head></head><body><h1></h1><my-element>";
      const postFragment = "</body></html>";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "my-element");
    });

    it("correctly closes tags containing attributes", () => {
      const preFragment = '<html><head></head><body class="foo bar"><div>';
      const postFragment = "</body></html>";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "div");
    });

    it("correctly closes tags containing an XML namespace", () => {
      const preFragment = "<html><head></head><body><custom:tag>";
      const postFragment = "</body></html>";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "custom:tag");
    });

    it("correctly closes tags containing multiple XML namespaces", () => {
      // This is not exactly valid syntax but it can't hurt to support it
      const preFragment = "<html><head></head><body><custom:custom2:tag>";
      const postFragment = "</body></html>";
      assert.equal(
        tagFinder.closingTagForFragments(preFragment, postFragment),
        "custom:custom2:tag",
      );
    });

    it("correctly closes tags in the present of JSX tags containing member accesses", () => {
      const preFragment = "<Foo><Bar.Baz></Bar.Baz>";
      const postFragment = "";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "Foo");
    });

    it("correctly closes JSX tags containing member accesses", () => {
      const preFragment = "<Foo.Bar><div></div>";
      const postFragment = "";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "Foo.Bar");
    });

    it("correctly closes JSX tags containing deep member accesses", () => {
      const preFragment = "<Foo.Bar.Baz><div></div>";
      const postFragment = "";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "Foo.Bar.Baz");
    });

    it("correctly closes tags when there are other tags with the same prefix", () => {
      const preFragment = "<thead><th>";
      const postFragment = "</thead>";
      assert.equal(tagFinder.closingTagForFragments(preFragment, postFragment), "th");
    });
  });
});
