<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Route all browser report printing through the shared Chrome preview utility; this keeps page settings and A4 containment consistent.
- Excel workers may import only worker-safe runtime dependencies; UI/export tools load only when exporting, so browser globals cannot stop file parsing.
- Keep Hafiza Excel import on its isolated legacy parser and client so shared importer changes cannot alter its required historical behavior.
- Worker fallback uses original file size for safety and re-reads only small detached buffers; transfer must never bypass file-size limits or lose input data.
- Keep file-input controls mounted while action menus close; the operating-system picker returns its result after the menu click.
- Route PDF downloads through src/lib/reportPdf.ts with measured row pagination and isolated document styles; this preserves Arabic, report colors, and paper dimensions across tabs.
- PDF export libraries load only on download; render one bounded page canvas at a time and release it, so large reports never require a full-height canvas.
- Ledger tables (hafiza/accounts/journal) use content-sized auto table layout at 100% width. Body text remains black and bold with a preferred 17px size controlled by `--print-cell-font-size`; preview fit scaling and measured step-down may reduce it. Amounts/dates stay on one line, while name/description cells wrap naturally. Do not hard-code a body font size for these tables.
