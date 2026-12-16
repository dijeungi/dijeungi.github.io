import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";

import { createImageDecorations } from "../_lib/image-spaces";

import styles from "../Write.module.css";

import type { MarkdownInputProps } from "../_types/writer";

const schema = new Schema({
  nodes: {
    doc: { content: "source" },
    source: { content: "text*", marks: "", code: true, toDOM: () => ["pre", 0] },
    text: {},
  },
});

// 단일 원문 블록의 시작 위치를 고려해 선택 범위 복원
function selectSource(view: EditorView, start: number, end: number) {
  const { doc, tr } = view.state;
  const last = doc.content.size - 1;
  const selection = TextSelection.create(doc, Math.min(start + 1, last), Math.min(end + 1, last));
  view.dispatch(tr.setSelection(selection).scrollIntoView());
}

// 캡션 수정 전후에 같은 본문을 선택하도록 바뀐 원문 구간만 교체
function syncSource(view: EditorView, markdown: string) {
  const { doc, tr } = view.state;
  const previous = doc.textContent;
  if (previous === markdown) return;
  const limit = Math.min(previous.length, markdown.length);
  let start = 0;
  let tail = 0;
  while (start < limit && previous[start] === markdown[start]) start++;
  while (tail < limit - start && previous.at(-tail - 1) === markdown.at(-tail - 1)) tail++;
  tr.insertText(markdown.slice(start, markdown.length - tail), start + 1, previous.length - tail + 1);
  if (!previous) tr.setSelection(TextSelection.create(tr.doc, 1));
  view.updateState(view.state.apply(tr));
}

// 마크다운 원문과 선택 범위를 유지하면서 이미지 높이만 화면에 반영
export function MarkdownInput({
  textareaRef, inputRef, markdown, disabled, bodyError, changeMarkdown, onMarkdownSelect, onMarkdownKeyDown,
}: MarkdownInputProps) {
  const editor = useRef<EditorView | null>(null);

  useImperativeHandle(textareaRef, () => ({
    get selectionStart() { return (editor.current?.state.selection.from ?? 1) - 1; },
    get selectionEnd() { return (editor.current?.state.selection.to ?? 1) - 1; },
    focus() { editor.current?.focus(); },
    setSelectionRange(start, end) {
      if (editor.current) selectSource(editor.current, start ?? 0, end ?? 0);
    },
  }), []);

  useLayoutEffect(() => {
    if (!inputRef.current) return;
    const view = new EditorView(inputRef.current, {
      state: EditorState.create({ schema }),
      decorations: createImageDecorations(),
      handleKeyDown(view, event) {
        if (event.key !== "Enter" || event.isComposing || view.composing) return false;
        view.dispatch(view.state.tr.insertText("\n").scrollIntoView());
        return true;
      },
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [inputRef]);

  useLayoutEffect(() => {
    const view = editor.current;
    if (!view) return;
    view.setProps({
      editable: () => !disabled,
      attributes: {
        id: "post-markdown",
        class: styles.markdownInput,
        role: "textbox",
        spellcheck: "false",
        "aria-label": "마크다운 본문",
        "aria-multiline": "true",
        "aria-disabled": String(disabled),
        "aria-invalid": String(Boolean(bodyError)),
        ...(bodyError ? { "aria-describedby": "writer-body-error" } : {}),
      },
      dispatchTransaction(transaction) {
        view.updateState(view.state.apply(transaction));
        if (transaction.docChanged) changeMarkdown(view.state.doc.textContent);
        else if (transaction.selectionSet) onMarkdownSelect();
      },
    });
  }, [disabled, bodyError, changeMarkdown, onMarkdownSelect]);

  useLayoutEffect(() => {
    const view = editor.current;
    if (!view || view.state.doc.textContent === markdown) return;
    syncSource(view, markdown);
    onMarkdownSelect();
  }, [markdown, onMarkdownSelect]);

  return <div className={styles.markdownHost} ref={inputRef} data-empty={!markdown} onKeyDownCapture={onMarkdownKeyDown} />;
}
