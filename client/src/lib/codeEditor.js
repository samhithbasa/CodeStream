import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

// The code colours come from styles/theme.css, so light and dark need no second theme here
const colours = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.tagName, t.typeName, t.processingInstruction], color: "var(--c-key)", fontWeight: "600" },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.regexp], color: "var(--c-str)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.className, t.attributeName, t.propertyName], color: "var(--c-fn)" },
  { tag: [t.number, t.bool, t.null, t.unit, t.color], color: "var(--c-num)" },
  { tag: [t.comment, t.meta], color: "var(--c-note)", fontStyle: "italic" },
]);

const look = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--paper)", color: "var(--ink)", fontSize: "15px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--code)", lineHeight: "1.7", overscrollBehavior: "contain" },
  ".cm-content": { padding: "14px 0 40vh", caretColor: "var(--accent)" },
  ".cm-line": { padding: "0 18px 0 8px" },
  ".cm-gutters": { backgroundColor: "var(--paper)", color: "var(--ink-3)", border: "0", paddingLeft: "8px" },
  ".cm-activeLine": { backgroundColor: "rgba(150,145,177,.11)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--accent)" },
  ".cm-cursor": { borderLeft: "2px solid var(--accent)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "rgba(212,169,90,.3) !important" },
  ".cm-selectionMatch": { backgroundColor: "rgba(212,169,90,.18)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "rgba(212,169,90,.3)", color: "inherit" },
  ".cm-tooltip": { border: "1px solid var(--line-strong)", borderRadius: "12px", backgroundColor: "var(--paper)", color: "var(--ink)", boxShadow: "var(--out)", overflow: "hidden" },
  ".cm-tooltip-autocomplete ul": { fontFamily: "var(--code)" },
  ".cm-tooltip-autocomplete ul li": { padding: "4px 12px !important" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--gold) !important", color: "var(--obsidian) !important" },
  ".cm-diagnostic": { padding: "7px 12px", borderLeft: "3px solid var(--gold)" },
  ".cm-diagnostic-error": { borderLeftColor: "var(--bad)" },
  ".cm-panels": { backgroundColor: "var(--bg-2)", color: "var(--ink)", borderColor: "var(--line)" },
  ".cm-panels input, .cm-panels button": { fontFamily: "var(--sans)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--bg-2)", borderColor: "var(--line-strong)", color: "var(--ink-2)" },
});

/** What every editor on the site has in common */
export const basics = [
  lineNumbers(), foldGutter(), highlightActiveLine(), highlightActiveLineGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
  autocompletion({ icons: false }), highlightSelectionMatches(), EditorState.allowMultipleSelections.of(true), indentUnit.of("    "), syntaxHighlighting(colours), look,
  keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
];
export const replaceAll = (view, text) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: text.length } });
