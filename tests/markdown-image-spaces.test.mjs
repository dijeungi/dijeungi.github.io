import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { Schema } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import ts from "typescript";

import { getMarkdownImageRanges, updateImageCaption } from "../app/shared/lib/markdown.ts";

// 실제 편집기 모듈에서 브라우저와 CSS 모듈 경계만 대체
async function loadModule(name, environment = {}) {
  const path = new URL("../app/(routes)/(public)/write/_lib/" + name + ".ts", import.meta.url);
  const script = ts.transpileModule(await readFile(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const modules = {
    "@tiptap/pm/model": { Schema },
    "@tiptap/pm/state": { NodeSelection, TextSelection },
    "@/app/shared/lib/markdown": { getMarkdownImageRanges },
    "../Write.module.css": { default: {} },
  };
  runInNewContext(script, { exports, require: id => modules[id], ...environment });
  return exports;
}

const { sourceSchema, syncMarkdownSource, markdownOffset, sourceSelection, isImageSelected, imageDeletion } = await loadModule("markdown-source");
const image = "![한글\\_파일.png](/__editor/api/media/file)";
const empty = EditorState.create({ schema: sourceSchema });

test("이미지 구문은 한 칸으로 선택하며 전체 복사와 붙여넣기는 마크다운 원문을 보존한다", () => {
  const markdown = "앞😀\n" + image + "\n\n내용\n\n" + image;
  const pasted = empty.apply(empty.tr.insertText(markdown));
  const state = syncMarkdownSource(pasted, markdown);
  const { doc } = state;
  assert.equal(doc.textContent, markdown);
  assert.equal(doc.firstChild.childCount, 4);
  assert.equal(doc.firstChild.child(1).nodeSize, 1);
  assert.equal(markdownOffset(doc, state.selection.from), markdown.length);
  const all = TextSelection.create(doc, 1, doc.content.size - 1);
  assert.equal(all.content().content.firstChild.textContent, markdown);
  const start = markdown.lastIndexOf(image);
  const selected = sourceSelection(doc, start + 1, start + 4);
  assert.ok(selected instanceof NodeSelection);
  assert.equal(markdownOffset(doc, selected.from), start);
  assert.equal(markdownOffset(doc, selected.to), markdown.length);
  assert.equal(selected.content().content.firstChild.textContent, image);
});

test("백스페이스와 Delete는 선택하거나 바로 옆에 있는 이미지 하나만 지운다", () => {
  const markdown = image + "\n다음 줄\n" + image;
  const state = syncMarkdownSource(empty, markdown);
  const start = markdown.lastIndexOf(image);
  for (const [from, to, backward] of [[start, markdown.length, true], [markdown.length, markdown.length, true], [start, start, false]]) {
    const current = state.apply(state.tr.setSelection(sourceSelection(state.doc, from, to)));
    assert.equal(isImageSelected(current), from !== to);
    const deleted = current.apply(imageDeletion(current, backward));
    assert.equal(deleted.doc.textContent, markdown.slice(0, start));
    assert.equal(markdownOffset(deleted.doc, deleted.selection.from), start);
  }
  const text = state.apply(state.tr.setSelection(sourceSelection(state.doc, start - 2, start - 2)));
  assert.equal(imageDeletion(text, true), null);
  assert.equal(imageDeletion(text, false), null);
});

test("캡션 편집 후에도 이미지 뒤의 선택 영역을 유지하고 코드와 미완성 구문은 텍스트로 남긴다", () => {
  const markdown = "~~~\n" + image + "\n~~~\n\n" + image + "\n\n본문\n![미완성](";
  const start = markdown.indexOf("본문");
  let state = syncMarkdownSource(empty, markdown);
  assert.equal(state.doc.firstChild.childCount, 3);
  state = state.apply(state.tr.setSelection(sourceSelection(state.doc, start, start + 2)));
  const changed = updateImageCaption(markdown, 0, '두 번째 "이미지"');
  state = syncMarkdownSource(state, changed);
  assert.equal(state.doc.textContent, changed);
  assert.equal(markdownOffset(state.doc, state.selection.from), changed.indexOf("본문"));
  assert.equal(state.selection.content().content.firstChild.textContent, "본문");
});

test("왼쪽 설명란은 이미지 삭제 키와 분리되고 한글 입력과 실행 취소 중에도 유지된다", async () => {
  const { createImageView } = await loadModule("image-view", {
    document: {
      createElement: tag => ({
        tag, dataset: {}, children: [],
        append(...items) { this.children.push(...items); },
        setAttribute(name, value) { this[name] = value; },
      }),
    },
  });
  const original = syncMarkdownSource(empty, image).doc.firstChild.firstChild;
  const view = createImageView(original);
  const [card, field] = view.dom.children;
  const [prefix, name, size, suffix] = card.children[0].children;
  assert.equal(prefix + name.textContent + suffix.textContent, image);
  assert.equal(name.textContent, "한글\\_파일.png");
  assert.equal(size.dataset.imageSize, "named");
  assert.equal(view.dom.contentEditable, "false");
  assert.equal(field.tag, "textarea");
  assert.equal(field["aria-label"], "이미지 1 설명");
  assert.equal(field.value, "");
  assert.equal(view.stopEvent({ target: field, key: "Backspace" }), true);
  assert.equal(view.stopEvent({ target: card, key: "Backspace" }), false);
  const title = '한글 "설명" & 기호';
  field.value = title;
  const markdown = updateImageCaption(image, 0, title);
  assert.equal(view.update(syncMarkdownSource(empty, markdown).doc.firstChild.firstChild), true);
  assert.equal(view.dom.children[1], field);
  assert.equal(field.value, title);
  assert.equal(card.title, markdown);
  assert.equal(prefix + name.textContent + suffix.textContent, markdown);
  view.update(original);
  assert.equal(field.value, "");
});

test("여러 이미지 높이는 줄바꿈에 따라 변하지 않고 다음 문단과 캡션을 정렬한다", async () => {
  let resize;
  const stacked = { matches: false, addEventListener() {}, removeEventListener() {} };
  const { observeImageSpaces } = await loadModule("image-spaces", {
    window: { matchMedia: () => stacked },
    getComputedStyle: () => ({ lineHeight: "24px", marginTop: "12px" }),
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe() {}
      disconnect() { resize = null; }
    },
    requestAnimationFrame: callback => callback(),
    cancelAnimationFrame() {},
  });
  const targets = [720, 1200];
  const captionHeights = [24, 24];
  let firstLine = 300;
  const spaces = [2, 1].map((breaks, index) => ({
    dataset: { imageIndex: String(index), breaks: String(breaks) },
    dimensions: { getAttribute: () => index ? "empty" : "named" },
    querySelector(selector) {
      if (selector === "[data-image-size]") return this.dimensions;
      return { getBoundingClientRect: () => ({ height: captionHeights[index] }) };
    },
    style: { setProperty(name, value) { this[name] = value; } },
    getClientRects: () => [{}],
    getBoundingClientRect() {
      const previous = index && spaces[0].getBoundingClientRect();
      const top = previous ? previous.top + previous.height + Number(spaces[0].dataset.breaks) * 24 + 120 : firstLine;
      const height = (parseFloat(this.style.paddingTop) || 0) + (parseFloat(this.style["--image-height"]) || 0) + (parseFloat(this.style.paddingBottom) || 0);
      return { top, height: height + 12 + captionHeights[index] };
    },
  }));
  // 미리보기 앞쪽에 실제로 추가된 공간 반영
  function offset(index) {
    return figures.slice(0, index + 1).reduce((sum, item) => sum + (parseFloat(item.style.paddingTop) || 0), 0);
  }
  const figures = targets.map((_, index) => ({
    style: {},
    nextElementSibling: { getBoundingClientRect: () => ({ top: targets[index] + offset(index) }) },
    querySelector: () => ({
      naturalWidth: 627, naturalHeight: 86,
      getBoundingClientRect: () => ({ top: (index ? targets[0] + 120 : 300) + offset(index), width: 1176, height: 161.3 }),
    }),
  }));
  const preview = {
    querySelector: selector => figures[Number(selector.match(/\d+/)[0])],
    addEventListener() {},
    removeEventListener() {},
  };
  const input = { querySelector: () => ({}), querySelectorAll: () => spaces };
  const stop = observeImageSpaces(input, preview);
  for (const breaks of [1, 2, 3, 4, 2]) {
    spaces[0].dataset.breaks = String(breaks);
    resize();
    for (const [index, space] of spaces.entries()) {
      assert.equal(space.style["--image-height"], "161.3px");
      assert.equal(space.style["--image-width"], "1176px");
      assert.equal(space.dimensions.textContent, index ? "627 × 86" : " (627 × 86)");
      const rect = space.getBoundingClientRect();
      assert.equal(rect.top + rect.height + Number(space.dataset.breaks) * 24, targets[index]);
    }
  }
  firstLine -= 24;
  resize();
  assert.equal(spaces[0].style.paddingTop, "24px");
  firstLine += 48;
  resize();
  resize();
  assert.equal(figures[0].style.paddingTop, "24px");
  firstLine = 300;
  const previousGap = spaces[0].style.paddingBottom;
  captionHeights[0] += 48;
  targets[0] += 48;
  targets[1] += 48;
  resize();
  assert.equal(spaces[0].style.paddingBottom, previousGap);
  assert.equal(spaces[1].getBoundingClientRect().top, 888);
  stacked.matches = true;
  resize();
  assert.equal(spaces[0].style["--image-height"], "auto");
  assert.equal(spaces[0].style.paddingBottom, "");
  assert.equal(spaces[0].dimensions.textContent, " (627 × 86)");
  stacked.matches = false;
  resize();
  assert.equal(spaces[0].style["--image-height"], "161.3px");
  stop();
  assert.equal(resize, null);
});
