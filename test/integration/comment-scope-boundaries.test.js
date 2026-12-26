const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

// A line-comment scope is also a promise that appending ordinary text at its
// end stays inside the comment. Closed blocks and comment-styled syntax must
// not make that promise to the editor's retained highlighting.
describe("language-elixir comment scope boundaries", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage(path.resolve(__dirname, "../.."));
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.elixir"));
  });

  afterEach(() => editor?.destroy());

  const samples = [
    ["_note = 1", "_note", "comment.other.unused.elixir"],
    ['@doc "note"', "note", "comment.block.doc.elixir"],
    ['@doc """\nnote\n"""', "note", "comment.block.doc.elixir"],
    ["# note", "note", "comment.line.elixir"],
  ];
  for (const [text, token, expected, grammarScope] of samples) {
    it("classifies " + JSON.stringify(text) + " as " + expected, async () => {
      if (grammarScope) editor.setGrammar(lumine.grammars.grammarForScopeName(grammarScope));
      editor.setText(text);
      await editor.languageMode.ready;
      await editor.languageMode.atGrammarSettlement();
      await editor.languageMode.refresh?.();
      const position = editor.getBuffer().positionForCharacterIndex(text.indexOf(token));
      const scopes = editor.scopeDescriptorForBufferPosition(position).getScopesArray();
      assert.ok(scopes.includes(expected));
      if (!expected.startsWith("comment.line.")) {
        assert.equal(
          scopes.some((scope) => scope.startsWith("comment.line.")),
          false,
        );
      } else {
        assert.equal(
          scopes.some((scope) => scope.startsWith("comment.block.")),
          false,
        );
      }
    });
  }
});
