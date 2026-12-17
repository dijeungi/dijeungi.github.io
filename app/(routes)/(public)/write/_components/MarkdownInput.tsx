import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import { EditorState } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";

import { createImageView } from "../_lib/image-view";
import { imageDeletion, isImageSelected, markdownOffset, sourceSchema, sourceSelection, syncMarkdownSource } from "../_lib/markdown-source";

import styles from "../Write.module.css";

import type { MarkdownInputProps } from "../_types/writer";

// 이미지 하나를 선택한 동안 입력과 붙여넣기 및 드롭으로 교체되는 동작 차단
function protectImage(view: EditorView) {
  return isImageSelected(view.state);
}

// 키보드와 모바일 입력에서 같은 이미지 삭제 동작 사용
function removeImage(view: EditorView, backward: boolean) {
  const deletion = imageDeletion(view.state, backward);
  if (!deletion) return false;
  view.dispatch(deletion.scrollIntoView());
  return true;
}

// 마크다운 원문과 읽기 전용 이미지의 선택 및 삭제 동작 연결
export function MarkdownInput({
  textareaRef, inputRef, markdown, disabled, bodyError, changeMarkdown, changeImageCaption, onMarkdownSelect, onMarkdownKeyDown,
}: MarkdownInputProps) {
  const editor = useRef<EditorView | null>(null);

  useImperativeHandle(textareaRef, () => ({
    get selectionStart() { return editor.current ? markdownOffset(editor.current.state.doc, editor.current.state.selection.from) : 0; },
    get selectionEnd() { return editor.current ? markdownOffset(editor.current.state.doc, editor.current.state.selection.to) : 0; },
    get imageSelected() { return Boolean(editor.current && isImageSelected(editor.current.state)); },
    focus() { editor.current?.focus(); },
    setSelectionRange(start, end) {
      const view = editor.current;
      if (!view) return;
      const selection = sourceSelection(view.state.doc, start ?? 0, end ?? 0);
      view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
    },
  }), []);

  useLayoutEffect(() => {
    if (!inputRef.current) return;
    const view = new EditorView(inputRef.current, {
      state: EditorState.create({ schema: sourceSchema }),
      nodeViews: { image: createImageView },
      handleTextInput: protectImage,
      handlePaste: protectImage,
      handleDrop: protectImage,
      handleDOMEvents: {
        beforeinput(view, event) {
          if (!view.editable) return false;
          const type = event.inputType;
          const handled = type === "deleteContentBackward" || type === "deleteContentForward"
            ? removeImage(view, type === "deleteContentBackward")
            : type.startsWith("insert") && isImageSelected(view.state);
          if (handled) event.preventDefault();
          return handled;
        },
        compositionend(view) {
          queueMicrotask(() => {
            if (!view.isDestroyed && !view.composing) {
              view.updateState(syncMarkdownSource(view.state, view.state.doc.textContent));
            }
          });
        },
      },
      handleKeyDown(view, event) {
        if (event.isComposing || view.composing) return false;
        if (event.key === "Backspace" || event.key === "Delete") return removeImage(view, event.key === "Backspace");
        if (event.key !== "Enter") return false;
        if (isImageSelected(view.state)) return true;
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
        const next = view.state.apply(transaction);
        if (!transaction.docChanged) {
          view.updateState(next);
          if (transaction.selectionSet) onMarkdownSelect();
          return;
        }
        const source = next.doc.textContent;
        view.updateState(view.composing ? next : syncMarkdownSource(next, source));
        changeMarkdown(source);
      },
    });
  }, [disabled, bodyError, changeMarkdown, onMarkdownSelect]);

  useLayoutEffect(() => {
    const view = editor.current;
    if (!view) return;
    if (view.state.doc.textContent !== markdown) {
      view.updateState(syncMarkdownSource(view.state, markdown));
      onMarkdownSelect();
    }
    if (!markdown.includes("![")) return;
    const blockCaptions = disabled || Boolean(bodyError);
    const selector = blockCaptions ? "textarea:enabled" : "textarea:disabled";
    for (const field of view.dom.querySelectorAll<HTMLTextAreaElement>(selector)) field.disabled = blockCaptions;
  }, [markdown, onMarkdownSelect, disabled, bodyError]);

  return (
    <div
      className={styles.markdownHost}
      ref={inputRef}
      data-empty={!markdown}
      onInput={event => {
        const field = event.target;
        if (!(field instanceof HTMLTextAreaElement)) return;
        const value = field.value.replace(/[\r\n]+/g, " ");
        if (field.value !== value) field.value = value;
        changeImageCaption(Number(field.dataset.captionIndex), value);
      }}
      onKeyDownCapture={event => {
        const field = event.target;
        if (!(field instanceof HTMLTextAreaElement)) return onMarkdownKeyDown(event);
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          field.blur();
        }
      }}
    />
  );
}
