import type { ProjectComment } from '@spacefit/contracts';
import { Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { cn } from '@/lib/cn';
import { shortDate } from '../format';

interface CommentThreadProps {
  comments: readonly ProjectComment[];
  /** Côté de la conversation qui lit : ses propres messages s'affichent à droite. */
  viewer: 'member' | 'guest';
  /** Numéro de la version visée par un message, s'il en vise une. */
  versionNumber: (versionId: string) => number | undefined;
  texts: { empty: string; placeholder: string; send: string; you: string; onVersion: (number: number) => string };
  /** Envoie un message ; `true` s'il est parti. Absent : la conversation est en lecture seule. */
  onSend?: (body: string) => Promise<boolean>;
}

/** Échanges entre l'atelier et son client sur un projet (EF-05). */
export function CommentThread({ comments, viewer, versionNumber, texts, onSend }: CommentThreadProps) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSend || body.trim() === '') return;
    setBusy(true);
    if (await onSend(body)) setBody('');
    setBusy(false);
  };

  return (
    <>
      {comments.length === 0 ? <p className="text-sm text-[var(--sf-muted)]">{texts.empty}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {comments.map((comment) => {
          const mine = comment.author === viewer;
          const number = comment.versionId ? versionNumber(comment.versionId) : undefined;
          return (
            <li key={comment.id} className={cn('flex max-w-[88%] flex-col gap-1 rounded-[1.125rem] px-3.5 py-2.5', mine ? 'sf-glass-dark self-end' : 'self-start bg-white/70')}>
              <span className={cn('text-xs', mine ? 'text-white/72' : 'text-[var(--sf-muted)]')}>
                {mine ? texts.you : comment.authorName} · {shortDate(comment.createdAt)}
                {number === undefined ? '' : `, ${texts.onVersion(number)}`}
              </span>
              <span className="text-sm leading-snug whitespace-pre-line">{comment.body}</span>
            </li>
          );
        })}
      </ul>
      {onSend ? (
        <form onSubmit={(event) => void submit(event)} className="flex min-h-13 items-center gap-2 rounded-full border border-white/75 bg-white/60 py-1 pr-1.5 pl-4.5">
          <input value={body} onChange={(event) => setBody(event.target.value)} aria-label={texts.placeholder} placeholder={texts.placeholder} maxLength={2000} className="h-11 min-w-0 flex-1 bg-transparent text-sm placeholder:text-[var(--sf-muted)]" />
          <button type="submit" disabled={busy || body.trim() === ''} aria-label={texts.send} className="sf-glass-dark grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-60">
            <Send size={17} aria-hidden />
          </button>
        </form>
      ) : null}
    </>
  );
}
