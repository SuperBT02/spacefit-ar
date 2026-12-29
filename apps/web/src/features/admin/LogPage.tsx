import type { AuditKind } from '@spacefit/contracts';
import { Eye } from 'lucide-react';
import { useState } from 'react';
import { fetchLog } from './api';
import { Notice, PageTitle, PANEL, Pill, Segmented, TD, TH } from './components/AdminParts';
import { AdminScreen } from './components/AdminScreen';
import { formatDateTime } from './format';
import { adminError, AUDIT_LABEL, ADMIN_TEXT as T } from './messages';
import { useLoad } from './useLoad';

type Filter = 'all' | AuditKind;
const FILTERS: readonly (readonly [Filter, string])[] = [
  ['all', T.logAll],
  ['content_access', AUDIT_LABEL.content_access],
  ['account', AUDIT_LABEL.account],
  ['limits', AUDIT_LABEL.limits],
  ['sign_in', AUDIT_LABEL.sign_in],
];

/** Journal des actions de l'administrateur, du plus récent au plus ancien. Ajout seul. */
export function LogPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const { data: lines, error } = useLoad(() => fetchLog(filter === 'all' ? null : filter), filter);
  return (
    <AdminScreen current="log">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle>{T.logTitle}</PageTitle>
        <Segmented label={T.logFilter} options={FILTERS} value={filter} onChange={setFilter} />
      </div>
      <section aria-label={T.logTitle} className={`${PANEL} px-3.5 pb-3.5 pt-2.5`}>
        {error ? <Notice tone="error">{adminError(error)}</Notice> : null}
        {lines && lines.length === 0 ? <div className="p-3"><Notice>{T.logEmpty}</Notice></div> : null}
        {lines && lines.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-205 border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className={`${TH} w-[16%]`}>{T.colDate}</th>
                  <th scope="col" className={`${TH} w-[18%]`}>{T.colType}</th>
                  <th scope="col" className={`${TH} w-[22%]`}>{T.colWorkshop}</th>
                  <th scope="col" className={TH}>{T.colDetail}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td className={`${TD} whitespace-nowrap`}>{formatDateTime(line.at)}</td>
                    <td className={TD}>
                      <Pill dark={line.kind === 'content_access'}>
                        {line.kind === 'content_access' ? <Eye size={13} strokeWidth={2.2} aria-hidden /> : null}
                        {AUDIT_LABEL[line.kind]}
                      </Pill>
                    </td>
                    <th scope="row" className={`${TD} text-left font-semibold`}>{line.orgName ?? T.logPlatform}</th>
                    <td className={`${TD} leading-snug`}>
                      {line.detail}
                      {line.reason ? <span className="block text-[var(--sf-soft)]">{T.logReason(line.reason)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.logNote}</p>
    </AdminScreen>
  );
}
