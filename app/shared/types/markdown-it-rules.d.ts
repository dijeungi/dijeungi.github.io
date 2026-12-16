declare module "markdown-it/lib/rules_inline/strikethrough.mjs" {
  import type { RuleInline } from "markdown-it/lib/parser_inline.mjs";

  const strikethrough: { tokenize: RuleInline };
  export default strikethrough;
}

declare module "markdown-it/lib/rules_inline/emphasis.mjs" {
  import type { RuleInline } from "markdown-it/lib/parser_inline.mjs";

  const emphasis: { tokenize: RuleInline };
  export default emphasis;
}

declare module "markdown-it/lib/rules_inline/image.mjs" {
  import type { RuleInline } from "markdown-it/lib/parser_inline.mjs";

  const image: RuleInline;
  export default image;
}
