const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Elixir upstream grammar and injection regressions", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-elixir");
    await lumine.packages.activatePackage("language-shellscript");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.elixir"));
  });

  afterEach(() => editor?.destroy());

  async function parse(text) {
    editor.setText(text);
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    return root;
  }

  it("distinguishes bracket access after whitespace from calls with list arguments", async () => {
    const root = await parse(
      ["x[a: 1, b: 2]", "[1] [2,]", "foo [1]", "Mod.fun [1]", "Mod.fun[1]"].join("\n"),
    );
    const nodes = root.namedChildren;
    assert.deepEqual(
      nodes.map((node) => node.type),
      ["access_call", "access_call", "call", "call", "access_call"],
    );
    assert.equal(nodes[0].childForFieldName("key").type, "keywords");
    assert.equal(nodes[1].childForFieldName("key").text, "2");
  });

  it("recognizes CJK and Hangul identifiers and a raw newline character", async () => {
    const root = await parse("\u4e2d\n\ud55c\n\u{2070e}\n\u4e2d!\n?\n");
    assert.deepEqual(
      root.namedChildren.map((node) => [node.type, node.text]),
      [
        ["identifier", "\u4e2d"],
        ["identifier", "\ud55c"],
        ["identifier", "\u{2070e}"],
        ["identifier", "\u4e2d!"],
        ["char", "?\n"],
      ],
    );
  });

  it("parses a keyword guard and a final semicolon in anonymous function clauses", async () => {
    const root = await parse("fn (x) when a: b, c: d -> 2;\n  y -> y;\nend");
    const [fn] = root.namedChildren;
    assert.equal(fn.type, "anonymous_function");
    const clauses = fn.descendantsOfType("stab_clause");
    assert.equal(clauses.length, 2);
    const guard = clauses[0].childForFieldName("left");
    assert.equal(guard.childForFieldName("right").type, "keywords");
    assert.equal(guard.childForFieldName("right").text, "a: b, c: d");
  });

  it("injects Bash into the BASH sigil", async () => {
    editor.setText('command = ~BASH"echo $HOME"\n');
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.ok(
      editor.scopeDescriptorForBufferPosition([0, 23]).getScopesArray().includes("source.shell"),
    );
  });

  it("keeps Bash fragments around escaped delimiters and parser recovery", async () => {
    const text = String.raw`command = ~}BASH"echo \"quoted\" $HOME"`;
    editor.setText(text);
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, true);
    for (const fragment of ["echo", "quoted", "HOME"]) {
      assert.ok(
        editor
          .scopeDescriptorForBufferPosition([0, text.indexOf(fragment)])
          .getScopesArray()
          .includes("source.shell"),
      );
    }
  });

  it("attaches do/end blocks to anonymous function calls", async () => {
    editor.setText("callback.() do\n  :ok\nend\n");
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    const call = root.descendantsOfType("call")[0];
    assert.equal(call.descendantsOfType("do_block").length, 1);

    editor.getBuffer().clearUndoStack();
    editor.setTextInBufferRange(
      [
        [1, 2],
        [1, 5],
      ],
      ":changed",
    );
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.equal(
      editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent).hasError,
      false,
    );
    editor.undo();
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.equal(editor.getText(), "callback.() do\n  :ok\nend\n");
  });

  it("keeps clause patterns whose identifiers start with word operators", async () => {
    const patterns = ["invalid", "android", "order", "whenever"];
    editor.setText(
      patterns
        .map(
          (pattern) =>
            `case value do\n  other ->\n    f(s)\n    %{s | id: 1}\n\n  ${pattern} ->\n    result\nend\n`,
        )
        .join("\n"),
    );
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    const clauses = root.descendantsOfType("stab_clause");
    assert.deepEqual(
      clauses.map((clause) => clause.namedChildren[0].text),
      patterns.flatMap((pattern) => ["other", pattern]),
    );
  });
});
