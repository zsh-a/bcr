import { EditorState } from "@codemirror/state";
import { showTooltip, type EditorView } from "@codemirror/view";
import { editorFormats, inlineFormat, proseContext, runEditorEdit } from "./editorCommands";
import type { EditorTarget } from "./editorContext";

export function selectionTools(openLink: (target: EditorTarget) => void) {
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
      button.onclick = action;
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
    return { dom };
  }
  return showTooltip.compute(["selection", "doc", EditorState.readOnly], (state) => {
    const { from, to, empty } = state.selection.main;
    if (
      empty ||
      state.readOnly ||
      state.selection.ranges.length !== 1 ||
      state.doc.lineAt(from).to < to ||
      !proseContext(state)
    )
      return null;
    return { pos: from, end: to, above: true, create };
  });
}
