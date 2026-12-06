<script lang="ts">
  import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
  import { EditorState } from '@codemirror/state';
  import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
  import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
  import { bracketMatching, indentOnInput } from '@codemirror/language';
  import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
  import { pineLanguage, pineSyntax, pineCompletions, pineIndent } from '../lib/editor/pine.ts';
  import { api } from '../lib/api.ts';
  import { app } from '../lib/state.svelte.ts';

  let { value, onchange, onrun }: { value: string; onchange: (v: string) => void; onrun: () => void } = $props();
  let host: HTMLDivElement;
  let view: EditorView | null = null;

  const pineLint = linter(async (v) => {
    const src = v.state.doc.toString();
    if (!src.trim()) return [];
    try {
      const r = await api.validate(src);
      if (r.ok || !r.line) return [];
      const line = v.state.doc.line(Math.min(Math.max(1, r.line), v.state.doc.lines));
      const from = Math.min(line.to, line.from + Math.max(0, (r.column ?? 1) - 1));
      return [{ from, to: Math.max(from + 1, line.to), severity: 'error', message: r.error.replace(/^Failed to transpile Pine Script version \d+: /, '') } satisfies Diagnostic];
    } catch { return []; }
  }, { delay: 700 });

  const theme = EditorView.theme({
    '&': { height: '100%', fontSize: '12.5px', background: 'transparent', color: 'var(--text)' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
    '.cm-content': { caretColor: 'var(--accent)', padding: '10px 0' },
    '.cm-gutters': { background: 'transparent', border: 'none', color: 'var(--text-3)' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px', fontSize: '11px' },
    '.cm-activeLine': { background: 'var(--surface-2)' },
    '.cm-activeLineGutter': { background: 'transparent', color: 'var(--text-2)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { background: 'var(--accent-soft) !important' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
    '.cm-tooltip': { background: 'var(--surface-solid)', border: '1px solid var(--hairline-strong)', borderRadius: '10px', overflow: 'hidden', boxShadow: 'var(--shadow-pop)' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { background: 'var(--accent)', color: 'var(--accent-ink)' },
    '.cm-tooltip-autocomplete ul': { fontFamily: 'var(--mono)', fontSize: '12px' },
    '.cm-diagnostic-error': { borderLeft: '3px solid var(--down)' },
    '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--down)', textUnderlineOffset: '3px' },
    '.cm-matchingBracket': { background: 'var(--accent-soft)', outline: 'none' },
  });

  $effect(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), drawSelection(), history(),
          indentOnInput(), bracketMatching(), closeBrackets(), pineIndent,
          pineLanguage, pineSyntax, autocompletion({ override: [pineCompletions], icons: false }),
          lintGutter(), pineLint, theme,
          ...(app.mobile ? [EditorView.lineWrapping] : []),
          keymap.of([
            { key: 'Mod-Enter', run: () => { onrun(); return true; } },
            { key: 'Mod-s', run: () => { onrun(); return true; }, preventDefault: true },
            ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab,
          ]),
          EditorView.updateListener.of((u) => { if (u.docChanged) onchange(u.state.doc.toString()); }),
        ],
      }),
    });
    return () => view?.destroy();
  });

  // external replacement (library / examples)
  $effect(() => {
    const v = value;
    if (view && v !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
  });
</script>

<div class="editor" bind:this={host}></div>

<style>
  .editor { height: 100%; overflow: hidden;
    --cm-comment: var(--text-3); --cm-meta: #bf5af2; --cm-keyword: #ff7ab2; --cm-string: #ff8170; --cm-number: #d9c97c;
    --cm-atom: #67b7ff; --cm-namespace: #6bdfff; --cm-type: #acf2e4; --cm-function: #9b8bff; --cm-operator: var(--text-2); }
  :global(:root[data-theme='light']) .editor { --cm-meta: #8a2be2; --cm-keyword: #ad3da4; --cm-string: #c41a16; --cm-number: #1c00cf; --cm-atom: #0b4f79; --cm-namespace: #3e8087; --cm-type: #0f68a0; --cm-function: #5b5bf0; }
  @media (prefers-color-scheme: light) { :global(:root:not([data-theme='dark'])) .editor { --cm-meta: #8a2be2; --cm-keyword: #ad3da4; --cm-string: #c41a16; --cm-number: #1c00cf; --cm-atom: #0b4f79; --cm-namespace: #3e8087; --cm-type: #0f68a0; --cm-function: #5b5bf0; } }
  .editor :global(.cm-editor) { height: 100%; outline: none; }
</style>
