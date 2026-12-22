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
    expect(await editor.whenGrammarSettled()).toBe(true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    expect(root.hasError).toBe(false);
    return root;
  }

  it("distinguishes bracket access after whitespace from calls with list arguments", async () => {
    const root = await parse(
      ["x[a: 1, b: 2]", "[1] [2,]", "foo [1]", "Mod.fun [1]", "Mod.fun[1]"].join("\n"),
    );
    const nodes = root.namedChildren;
    expect(nodes.map((node) => node.type)).toEqual([
      "access_call",
      "access_call",
      "call",
      "call",
      "access_call",
    ]);
    expect(nodes[0].childForFieldName("key").type).toBe("keywords");
    expect(nodes[1].childForFieldName("key").text).toBe("2");
  });

  it("recognizes CJK and Hangul identifiers and a raw newline character", async () => {
    const root = await parse("\u4e2d\n\ud55c\n\u{2070e}\n\u4e2d!\n?\n");
    expect(root.namedChildren.map((node) => [node.type, node.text])).toEqual([
      ["identifier", "\u4e2d"],
      ["identifier", "\ud55c"],
      ["identifier", "\u{2070e}"],
      ["identifier", "\u4e2d!"],
      ["char", "?\n"],
    ]);
  });

  it("parses a keyword guard and a final semicolon in anonymous function clauses", async () => {
    const root = await parse("fn (x) when a: b, c: d -> 2;\n  y -> y;\nend");
    const [fn] = root.namedChildren;
    expect(fn.type).toBe("anonymous_function");
    const clauses = fn.descendantsOfType("stab_clause");
    expect(clauses.length).toBe(2);
    const guard = clauses[0].childForFieldName("left");
    expect(guard.childForFieldName("right").type).toBe("keywords");
    expect(guard.childForFieldName("right").text).toBe("a: b, c: d");
  });

  it("injects Bash into the BASH sigil", async () => {
    editor.setText('command = ~BASH"echo $HOME"\n');
    expect(await editor.whenGrammarSettled()).toBe(true);
    expect(editor.scopeDescriptorForBufferPosition([0, 23]).getScopesArray()).toContain(
      "source.shell",
    );
  });

  it("keeps Bash fragments around escaped delimiters and parser recovery", async () => {
    const text = String.raw`command = ~}BASH"echo \"quoted\" $HOME"`;
    editor.setText(text);
    expect(await editor.whenGrammarSettled()).toBe(true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    expect(root.hasError).toBe(true);
    for (const fragment of ["echo", "quoted", "HOME"]) {
      expect(
        editor.scopeDescriptorForBufferPosition([0, text.indexOf(fragment)]).getScopesArray(),
      ).toContain("source.shell");
    }
  });

  it("attaches do/end blocks to anonymous function calls", async () => {
    editor.setText("callback.() do\n  :ok\nend\n");
    expect(await editor.whenGrammarSettled()).toBe(true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    expect(root.hasError).toBe(false);
    const call = root.descendantsOfType("call")[0];
    expect(call.descendantsOfType("do_block").length).toBe(1);

    editor.getBuffer().clearUndoStack();
    editor.setTextInBufferRange(
      [
        [1, 2],
        [1, 5],
      ],
      ":changed",
    );
    expect(await editor.whenGrammarSettled()).toBe(true);
    expect(editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent).hasError).toBe(
      false,
    );
    editor.undo();
    expect(await editor.whenGrammarSettled()).toBe(true);
    expect(editor.getText()).toBe("callback.() do\n  :ok\nend\n");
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
    expect(await editor.whenGrammarSettled()).toBe(true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    expect(root.hasError).toBe(false);
    const clauses = root.descendantsOfType("stab_clause");
    expect(clauses.map((clause) => clause.namedChildren[0].text)).toEqual(
      patterns.flatMap((pattern) => ["other", pattern]),
    );
  });
});
