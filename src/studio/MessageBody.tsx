import { parseCitations } from '../library/library';
import { go } from '../ui/routes';
import type { MessageRec } from './conversations';

/** Renders AI text with clickable [S#] citations that open the reader at the cited place. */
export function MessageBody({ text, sources }: { text: string; sources?: MessageRec['sources'] }) {
  const parts = parseCitations(text);
  const byN = new Map((sources ?? []).map((s) => [s.n, s]));
  const open = (n: number) => {
    const s = byN.get(n);
    if (s) go('reader', `${s.docId}@${s.pageIndex}`);
  };
  return (
    <div>
      {parts.map((p, i) =>
        p.t === 'text' ? <span key={i}>{p.v}</span> : (
          <button key={i} className="cite" title={byN.get(p.n)?.label} onClick={() => open(p.n)} disabled={!byN.has(p.n)}>S{p.n}</button>
        )
      )}
      {!!sources?.length && (
        <div className="sources">
          {sources.map((s) => <button key={s.n} onClick={() => open(s.n)}><span className="mono">[S{s.n}]</span> {s.label}</button>)}
        </div>
      )}
    </div>
  );
}
