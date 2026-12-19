import { EditorState } from "@codemirror/state";
import { showTooltip, ViewPlugin, type EditorView } from "@codemirror/view";
import { editorFormats, inlineFormat, proseContext, runEditorEdit } from "./editorCommands";
import type { EditorTarget } from "./editorContext";

function canFormat(state: EditorState) {
  const { from, to } = state.selection.main;
  return (
    !state.readOnly &&
    state.selection.ranges.length === 1 &&
    state.doc.lineAt(from).to >= to &&
    proseContext(state)
  );
}

export function selectionTools(openLink: (target: EditorTarget) => void, askAi?: () => void) {
  function create(view: EditorView) {
    const dom = document.createElement("div");
    dom.className = "knowledge-selection-tools";
    dom.setAttribute("role", "group");
    dom.setAttribute("aria-label", "选区格式");
    function add(label: string, text: string, action: () => void) {
      const button = document.createElement("button");
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.textContent = text;
      button.onmousedown = (event) => event.preventDefault();
      button.onclick = () => {
        if (!view.composing && canFormat(view.state)) action();
      };
      dom.append(button);
    }
    for (const format of editorFormats) {
      add(
        format.label,
        { bold: "B", italic: "I", strike: "S", "inline-code": "<>" }[format.id],
        () => runEditorEdit(view, inlineFormat(view.state, format.marker)),
      );
    }
    add("插入链接", "链接", () => {
      const { from, to } = view.state.selection.main;
      const { x, y } = dom.getBoundingClientRect();
      openLink({ view, doc: view.state.doc, from, to, pos: from, x, y });
    });
    if (askAi) add("询问 AI", "AI", askAi);
    return { dom };
  }
  const selection = showTooltip.compute(["selection", "doc", EditorState.readOnly], (state) => {
    const { from, to, empty } = state.selection.main;
    return empty || !canFormat(state) ? null : { pos: from, end: to, above: true, create };
  });
  const keyboard = ViewPlugin.define((view) => {
    const viewport = window.visualViewport;
    if (!viewport) return {};
    let bar: HTMLElement | undefined;
    function hide() {
      if (!bar) return;
      bar.remove();
      bar = undefined;
      view.dom.style.removeProperty("max-height");
      view.dom.classList.remove("has-keyboard-tools");
    }
    function place() {
      if (
        !viewport ||
        innerWidth > 720 ||
        viewport.scale !== 1 ||
        innerHeight - viewport.height < 110 ||
        !view.hasFocus ||
        !canFormat(view.state)
      ) {
        hide();
        return;
      }
      if (!bar) {
        bar = create(view).dom;
        bar.classList.add("knowledge-keyboard-tools");
        bar.setAttribute("aria-label", "键盘写作工具");
        document.body.append(bar);
        view.dom.classList.add("has-keyboard-tools");
      }
      bar.style.bottom = Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + "px";
      const top = bar.getBoundingClientRect().top;
      const height = top - view.dom.getBoundingClientRect().top;
      view.dom.style.maxHeight = Math.max(64, height) + "px";
      const caret = view.coordsAtPos(view.state.selection.main.head);
      if (caret && caret.bottom > top) view.scrollDOM.scrollTop += caret.bottom - top + 12;
    }
    let frame = 0;
    const schedule = () => {
      if (!bar && (innerWidth > 720 || innerHeight - viewport.height < 110)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    return {
      update(update) {
        if (
          update.focusChanged ||
          update.selectionSet ||
          update.docChanged ||
          update.startState.readOnly !== update.state.readOnly
        )
          schedule();
      },
      destroy() {
        cancelAnimationFrame(frame);
        viewport.removeEventListener("resize", schedule);
        viewport.removeEventListener("scroll", schedule);
        hide();
      },
    };
  });
  return [selection, keyboard];
}
