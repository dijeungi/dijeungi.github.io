import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import * as view from "@tiptap/pm/view";
import ts from "typescript";

import { getMarkdownImageRanges } from "../app/shared/lib/markdown.ts";

const source = await readFile(new URL("../app/(routes)/(public)/write/_lib/image-spaces.ts", import.meta.url), "utf8");
const script = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// 실제 원문 장식과 높이 계산에 필요한 브라우저 경계만 대체
function loadSpaces(environment = {}) {
  const exports = {};
  const modules = {
    "@tiptap/pm/view": view,
    "@/app/shared/lib/markdown": { getMarkdownImageRanges },
    "../Write.module.css": { default: {} },
  };
  runInNewContext(script, { exports, require: (id) => modules[id], ...environment });
  return exports;
}

test("이미지 장식은 전체 선택과 복사할 본문에 섞이지 않고 구문 삭제 시 사라진다", () => {
  const { createImageDecorations } = loadSpaces();
  const decorations = createImageDecorations();
  const schema = new Schema({ nodes: { doc: { content: "source" }, source: { content: "text*", code: true }, text: {} } });
  const image = "![사진](/uploads/a.png)";
  const markdown = image + "\n\n내용\n\n" + image;
  const empty = EditorState.create({ schema });
  const state = empty.apply(empty.tr.insertText(markdown));
  const result = decorations(state);
  const widgets = result.find().filter(mark => mark.from === mark.to);
  assert.deepEqual(widgets.map(widget => widget.from), [
    1, image.length + 1, markdown.length - image.length + 1, markdown.length + 1,
  ]);
  const labels = result.find().filter(mark => mark.from !== mark.to);
  assert.deepEqual(labels.map(mark => markdown.slice(mark.from - 1, mark.to - 1)), [image, image]);
  const selection = TextSelection.create(state.doc, 1, markdown.length + 1);
  assert.equal(selection.content().content.firstChild.textContent, markdown);
  assert.equal(decorations(state.apply(state.tr.setSelection(selection))), result);
  assert.equal(decorations(state.apply(state.tr.delete(1, image.length + 1))).find().length, 3);
  assert.equal(decorations(empty).find().length, 0);
});

test("여러 이미지의 캡션과 줄바꿈, 창 크기 변화에 맞춰 다음 문장을 정렬하고 단일 열에서 공간을 없앤다", () => {
  let resize;
  let mobile = false;
  const { observeImageSpaces } = loadSpaces({
    getComputedStyle: () => ({ lineHeight: "24px" }),
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe() {}
      disconnect() { resize = null; }
    },
    requestAnimationFrame: (callback) => callback(),
    cancelAnimationFrame() {},
  });
  const heights = [0, 0];
  const styles = [{}, {}];
  const targets = [720, 1200];
  let firstLine = 300;
  const anchors = [0, 1].map(index => ({
    style: {},
    getBoundingClientRect: () => ({
      top: index ? spaces[0].getBoundingClientRect().top + heights[0] + Number(spaces[0].dataset.breaks) * 24 + 120 : firstLine,
      height: parseFloat(anchors[index].style.height) || 0,
    }),
  }));
  const spaces = [2, 1].map((breaks, index) => ({
    dataset: { imageIndex: String(index), breaks: String(breaks) },
    style: { setProperty: (name, value) => {
      styles[index][name] = parseFloat(value);
      if (name === "--image-space") heights[index] = parseFloat(value);
    } },
    getClientRects: () => mobile ? [] : [{}],
    getBoundingClientRect: () => {
      const start = anchors[index].getBoundingClientRect();
      return { top: start.top + start.height, height: mobile ? 0 : heights[index] + 24 };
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
    querySelector: (selector) => ({ closest: () => figures[Number(selector.match(/\d+/)[0])] }),
    addEventListener() {},
    removeEventListener() {},
  };
  const pre = { getBoundingClientRect: () => ({ top: 240 }) };
  const input = { querySelector: () => pre, querySelectorAll: selector => selector === "[data-image-anchor]" ? anchors : spaces };
  const stop = observeImageSpaces(input, preview);
  assert.deepEqual(heights, [372, 336]);
  assert.equal(styles[0]["--image-top"], 60);
  assert.equal(styles[1]["--image-top"], 600);
  assert.equal(styles[0]["--image-height"], 161.3);
  assert.equal(styles[0]["--image-width"], 1176);
  for (const breaks of [1, 2, 3, 4, 2]) {
    spaces[0].dataset.breaks = String(breaks);
    resize();
    assert.equal(styles[0]["--image-height"], 161.3);
    assert.equal(styles[0]["--image-top"], 60);
    assert.equal(300 + heights[0] + breaks * 24, targets[0]);
    assert.equal(spaces[1].getBoundingClientRect().top + heights[1] + 24, targets[1]);
  }
  firstLine -= 24;
  resize();
  assert.equal(anchors[0].style.height, "24px");
  assert.equal(styles[0]["--image-top"], 60);
  firstLine += 48;
  resize();
  resize();
  assert.equal(figures[0].style.paddingTop, "24px");
  assert.equal(styles[0]["--image-top"], 84);
  assert.equal(styles[1]["--image-top"], 624);
  firstLine = 300;
  targets[0] += 48;
  targets[1] += 48;
  resize();
  assert.deepEqual(heights, [420, 336]);
  assert.equal(styles[0]["--image-height"], 161.3);
  assert.equal(styles[1]["--image-top"], 648);
  mobile = true;
  resize();
  assert.deepEqual(heights, [0, 0]);
  mobile = false;
  resize();
  assert.deepEqual(heights, [420, 336]);
  stop();
  assert.equal(resize, null);
});
