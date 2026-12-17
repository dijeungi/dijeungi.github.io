import MarkdownIt from "markdown-it";
import emphasisRule from "markdown-it/lib/rules_inline/emphasis.mjs";
import imageRule from "markdown-it/lib/rules_inline/image.mjs";
import strikeRule from "markdown-it/lib/rules_inline/strikethrough.mjs";
import { Image } from "@tiptap/extension-image";
import { StarterKit } from "@tiptap/starter-kit";
import { getSchema, flattenExtensions } from "@tiptap/core";
import { MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer } from "prosemirror-markdown";

import type Token from "markdown-it/lib/token.mjs";
import type { RichNode, RichDocument, MarkdownRange } from "../types/content";

// 한글과 문장부호 사이의 별표 두 개도 굵게 서식의 시작이나 끝으로 허용
function enableKoreanBold(markdown: MarkdownIt) {
  const hangul = /\p{Script=Hangul}/u;
  markdown.inline.ruler.at("emphasis", (state, silent) => {
    const start = state.pos;
    if (!emphasisRule.tokenize(state, silent)) return false;
    if (state.env?.ranges) {
      for (let i = 1; i <= state.pos - start; i++) {
        state.tokens[state.tokens.length - i].meta = { start: state.pos - i, end: state.pos - i + 1 };
      }
    }
    if (state.src[start] !== "*" || state.pos - start !== 2) return true;

    const before = state.src[start - 1] ?? "";
    const after = state.pos < state.posMax ? state.src[state.pos] : "";
    const open = hangul.test(before) && /\S/.test(after);
    const close = hangul.test(after) && /\S/.test(before);
    for (const delimiter of state.delimiters.slice(-2)) {
      if (open) delimiter.open = true;
      if (close) delimiter.close = true;
    }
    return true;
  });
}

// 일반 HTML 없이 밑줄 표기만 처리하는 인라인 규칙 등록
function enableUnderline(markdown: MarkdownIt) {
  let nesting = 0;
  const maximumNesting = 20;
  markdown.inline.ruler.before("html_inline", "underline", (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 3).toLowerCase() !== "<u>") return false;
    if (nesting >= maximumNesting) return false;
    let end = -1;
    let cursor = start + 3;
    try {
      while (cursor < state.posMax) {
        if (state.src.slice(cursor, cursor + 4).toLowerCase() === "</u>") {
          end = cursor;
          break;
        }
        state.pos = cursor;
        state.md.inline.skipToken(state);
        cursor = Math.max(cursor + 1, state.pos);
      }
    } finally {
      state.pos = start;
    }
    if (end === -1) return false;
    if (!silent) {
      const children: typeof state.tokens = [];
      nesting += 1;
      try {
        state.md.inline.parse(state.src.slice(start + 3, end), state.md, state.env, children);
      } finally {
        nesting -= 1;
      }
      state.push("underline_open", "u", 1);
      for (const child of children) {
        if (child.type === "underline_open" || child.type === "underline_close") continue;
        const token = state.push(child.type, child.tag, child.nesting);
        const level = token.level;
        Object.assign(token, child, { level });
        if (child.meta?.start !== undefined) {
          token.meta = { start: child.meta.start + start + 3, end: child.meta.end + start + 3 };
        }
      }
      state.push("underline_close", "u", -1);
    }
    state.pos = end + 4;
    return true;
  });
}

// 마크다운 서식 순서와 이미지 배치에 맞춘 문서 스키마 구성
function documentSchema(inlineImages: boolean) {
  const code = flattenExtensions([StarterKit]).find(extension => extension.type === "mark" && extension.name === "code");
  if (!code || code.type !== "mark") throw new Error("코드 서식 확장을 찾지 못했습니다.");
  return getSchema([
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false }),
    code.extend({ excludes: "", priority: 0 }),
    Image.configure({ inline: inlineImages, allowBase64: false }),
  ]);
}

// 이미지 설명의 문자와 이스케이프 및 코드 내용 평탄화
function imageAlt(tokens: Token[]): string {
  return tokens.map(token => {
    if (token.children) return imageAlt(token.children);
    if (["text", "text_special", "code_inline"].includes(token.type)) return token.content;
    if (token.type === "softbreak" || token.type === "hardbreak") return "\n";
    return "";
  }).join("");
}

const schema = documentSchema(false);
const tokenizer = new MarkdownIt("commonmark", { html: false })
  .enable("strikethrough")
  .use(enableKoreanBold)
  .use(enableUnderline);
tokenizer.inline.ruler.at("strikethrough", (state, silent) => {
  const start = state.pos;
  if (!strikeRule.tokenize(state, silent)) return false;
  if (state.env?.ranges) {
    for (let i = 1; i <= Math.floor((state.pos - start) / 2); i++) {
      const end = state.pos - (i - 1) * 2;
      state.tokens[state.tokens.length - i].meta = { start: end - 2, end };
    }
  }
  return true;
});
tokenizer.inline.ruler.at("image", (state, silent) => {
  const start = state.pos;
  if (!imageRule(state, silent)) return false;
  if (!silent) state.tokens[state.tokens.length - 1].meta = { start, end: state.pos };
  return true;
});

// 한 번의 원문 탐색으로 모든 줄의 시작 위치 수집
function sourceLines(source: string) {
  const starts = [0];
  for (const newline of source.matchAll(/\r\n?|\n/g)) starts.push(newline.index + newline[0].length);
  return starts;
}

// 목록과 인용 기호를 제외한 인라인 위치를 마크다운 원문 위치로 변환
function sourceOffset(source: string, starts: number[], block: Token, offset: number) {
  if (!block.map) return -1;
  const before = block.content.slice(0, offset).split("\n");
  const lineIndex = before.length - 1;
  const line = block.content.split("\n")[lineIndex];
  const text = line.trimStart();
  const row = block.map[0] + lineIndex;
  const start = starts[row];
  if (start === undefined) return -1;
  const prefix = source.slice(start, starts[row + 1]).indexOf(text);
  if (prefix < 0) return -1;
  return start + prefix + before[lineIndex].length - (line.length - text.length);
}

const blockFormats: Record<string, MarkdownRange["format"]> = {
  h1: "heading1", h2: "heading2", h3: "heading3", ul: "bullets", ol: "numbers", blockquote: "quote", code: "code",
};
const inlineFormats: Record<string, MarkdownRange["format"]> = { strong: "bold", em: "italic", s: "strike" };

// 미리보기에서 실제로 인식한 서식만 원문의 선택 범위에 연결
tokenizer.core.ruler.push("writer_formats", (state) => {
  const ranges: MarkdownRange[] | undefined = state.env?.ranges;
  if (!ranges) return;
  const source: string = state.env.source;
  const starts = sourceLines(source);
  for (const block of state.tokens) {
    if (!block.map) continue;
    const format = blockFormats[block.tag];
    if (format) {
      const [first, last] = block.map;
      ranges.push({ format, start: starts[first], end: (starts[last] ?? source.length + 1) - 1 });
    }
    const stack: Token[] = [];
    for (const token of block.children || []) {
      const mark = inlineFormats[token.tag];
      if (!mark || !token.meta) continue;
      if (token.nesting === 1) stack.push(token);
      if (token.nesting !== -1) continue;
      const open = stack.pop();
      if (!open) continue;
      const start = sourceOffset(source, starts, block, open.meta.end);
      const end = sourceOffset(source, starts, block, token.meta.start);
      if (start >= 0 && end >= start) ranges.push({ format: mark, start, end });
    }
  }
});

// 이미 저장된 원문을 열 때 편집 도구의 활성 범위 복원
export function getMarkdownRanges(source: string) {
  const ranges: MarkdownRange[] = [];
  tokenizer.parse(source, { ranges, source });
  return ranges;
}

// 본문과 캡션 편집에 쓰는 실제 이미지 토큰을 원문 순서로 탐색
function* markdownImages(source: string) {
  if (!source.includes("![")) return;
  for (const block of tokenizer.parse(source, {})) {
    for (const image of block.children || []) {
      if (image.type !== "image") continue;
      const labelEnd = image.meta.start + 2 + image.content.length;
      yield { block, image, labelEnd };
    }
  }
}

// 편집기에서 이미지 구문과 자리 표시를 연결할 원문 범위 계산
export function getMarkdownImageRanges(source: string) {
  if (!source.includes("![")) return [];
  const starts = sourceLines(source);
  return Array.from(markdownImages(source), ({ block, image, labelEnd }) => ({
    start: sourceOffset(source, starts, block, image.meta.start),
    labelEnd: sourceOffset(source, starts, block, labelEnd),
    end: sourceOffset(source, starts, block, image.meta.end),
    caption: image.attrGet("title") ?? "",
  }));
}

// 선택한 이미지의 캡션만 수정하고 다른 이미지와 본문 서식은 보존
export function updateImageCaption(source: string, index: number, caption: string): string | null {
  const title = caption ? ' "' + caption.replace(/[\\&"]/g, "\\$&") + '"' : "";
  let imageIndex = 0;
  for (const { block, image, labelEnd } of markdownImages(source)) {
    if (imageIndex++ !== index) continue;
    let from = labelEnd + 1;
    let to = image.meta.end;
    let replacement = title;
    if (block.content[from] === "(") {
      let start = from + 1;
      while (start < to && /[ \t\n]/.test(block.content[start])) start++;
      const url = tokenizer.helpers.parseLinkDestination(block.content, start, to);
      if (!url.ok) return null;
      from = url.pos;
      to--;
    } else {
      const src = image.attrGet("src");
      if (!src) return null;
      replacement = "(<" + src.replace(/&/g, "&amp;") + ">" + title + ")";
    }
    const starts = sourceLines(source);
    const start = sourceOffset(source, starts, block, from);
    const end = sourceOffset(source, starts, block, to);
    if (start < 0 || end < start) return null;
    return source.slice(0, start) + replacement + source.slice(end);
  }
  return null;
}

const parser = new MarkdownParser(documentSchema(true), tokenizer, {
  ...defaultMarkdownParser.tokens,
  list_item: { block: "listItem" },
  bullet_list: { block: "bulletList" },
  ordered_list: { block: "orderedList", getAttrs: token => ({ start: Number(token.attrGet("start")) || 1 }) },
  heading: { block: "heading", getAttrs: token => ({ level: Math.min(3, Number(token.tag.slice(1))) }) },
  code_block: { block: "codeBlock", noCloseToken: true },
  fence: { block: "codeBlock", getAttrs: token => ({ language: token.info.trim().split(/\s+/)[0] || null }), noCloseToken: true },
  hr: { node: "horizontalRule" },
  softbreak: { node: "hardBreak" },
  hardbreak: { node: "hardBreak" },
  em: { mark: "italic" },
  strong: { mark: "bold" },
  s: { mark: "strike" },
  underline: { mark: "underline" },
  image: {
    node: "image",
    getAttrs: token => ({
      src: token.attrGet("src"),
      title: token.attrGet("title"),
      alt: imageAlt(token.children || []),
    }),
  },
});

const serializer = new MarkdownSerializer({
  text: defaultMarkdownSerializer.nodes.text,
  heading: defaultMarkdownSerializer.nodes.heading,
  paragraph: defaultMarkdownSerializer.nodes.paragraph,
  blockquote: defaultMarkdownSerializer.nodes.blockquote,
  listItem: defaultMarkdownSerializer.nodes.list_item,
  bulletList: defaultMarkdownSerializer.nodes.bullet_list,
  hardBreak: defaultMarkdownSerializer.nodes.hard_break,
  horizontalRule: defaultMarkdownSerializer.nodes.horizontal_rule,
  // 코드 언어와 내부 백틱을 보존하는 블록 직렬화
  codeBlock(state, node) {
    const runs = node.textContent.match(/`{3,}/g) || [];
    const fence = "`".repeat(Math.max(2, ...runs.map(run => run.length)) + 1);
    state.write(fence + (node.attrs.language || "") + "\n");
    state.text(node.textContent, false);
    state.write("\n" + fence);
    state.closeBlock(node);
  },
  // 기존 시작 번호에 맞춘 순서 목록 직렬화
  orderedList(state, node) {
    const start = Number(node.attrs.start) || 1;
    const width = String(start + node.childCount - 1).length;
    state.renderList(node, " ".repeat(width + 2), index => {
      const number = String(start + index);
      return " ".repeat(width - number.length) + number + ". ";
    });
  },
  // 독립 블록으로 배치된 이미지 직렬화
  image(state, node, parent, index) {
    defaultMarkdownSerializer.nodes.image(state, node, parent, index);
    state.closeBlock(node);
  },
}, {
  code: defaultMarkdownSerializer.marks.code,
  link: defaultMarkdownSerializer.marks.link,
  bold: defaultMarkdownSerializer.marks.strong,
  italic: defaultMarkdownSerializer.marks.em,
  strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
  underline: { open: "<u>", close: "</u>", mixable: true },
}, { hardBreakNodeName: "hardBreak", escapeExtraCharacters: /</g });

// 기존 이미지의 출처별 실제 크기를 문서 순서로 수집
function imageMetadata(document?: RichDocument) {
  const images = new Map<string, NonNullable<RichNode["attrs"]>[]>();
  // 중첩된 문서에서 이미지 속성 수집
  function visit(node: RichNode) {
    if (node.type === "image" && node.attrs?.src) {
      const entries = images.get(node.attrs.src) || [];
      entries.push(node.attrs);
      images.set(node.attrs.src, entries);
    }
    node.content?.forEach(visit);
  }
  document?.content.forEach(visit);
  return images;
}

// 인라인 이미지를 기존 블록 본문 모델로 변환
function normalizeBlocks(node: RichNode, images: ReturnType<typeof imageMetadata>): RichNode[] {
  if (node.type === "image") {
    const src = node.attrs?.src || "";
    const previous = images.get(src)?.shift();
    return [{
      type: "image",
      attrs: {
        src,
        alt: node.attrs?.alt || "",
        ...(typeof node.attrs?.title === "string" ? { title: node.attrs.title } : {}),
        ...(typeof previous?.width === "number" ? { width: previous.width } : {}),
        ...(typeof previous?.height === "number" ? { height: previous.height } : {}),
      },
    }];
  }
  if ((node.type === "paragraph" || node.type === "heading") && node.content?.some(child => child.type === "image")) {
    const blocks: RichNode[] = [];
    let inline: RichNode[] = [];
    // 이미지 양쪽에 남은 실제 문단 내용 반영
    function flush() {
      let start = 0;
      let end = inline.length;
      while (inline[start]?.type === "hardBreak") start += 1;
      while (end > start && inline[end - 1]?.type === "hardBreak") end -= 1;
      const content = inline.slice(start, end);
      if (content.some(child => child.type !== "text" || child.text?.trim())) blocks.push({ ...node, content });
      inline = [];
    }
    for (const child of node.content) {
      if (child.type === "image") {
        flush();
        blocks.push(...normalizeBlocks(child, images));
      } else {
        inline.push(child);
      }
    }
    flush();
    return blocks;
  }
  const content = node.content?.flatMap(child => normalizeBlocks(child, images));
  if (node.type === "listItem" && content?.[0]?.type !== "paragraph") content?.unshift({ type: "paragraph", content: [] });
  return [{ ...node, ...(content ? { content } : {}) }];
}

// 마크다운 원문을 기존 글 본문과 호환되는 문서로 변환
export function parseMarkdown(source: string, previous?: RichDocument, ranges?: MarkdownRange[]): RichDocument {
  const parsed: RichDocument = parser.parse(source, { ranges, source }).toJSON();
  const images = imageMetadata(previous);
  return { type: "doc", content: parsed.content.flatMap(node => normalizeBlocks(node, images)) };
}

// 기존 글의 본문을 편집 가능한 마크다운으로 변환
export function serializeMarkdown(content: RichDocument): string {
  return serializer.serialize(schema.nodeFromJSON(content));
}
