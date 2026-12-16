/** Écran « Vulnérabilités » : toutes les vulnérabilités des projets suivis. */
import { FindingsTable } from '../components/FindingsTable';
import { PageHeader } from '../components/PageHeader';
import { t } from '../i18n';

export function VulnerabilitiesPage() {
  return (
    <>
      <PageHeader
        title={t('Vulnérabilités')}
        subtitle={t('Cliquez sur une ligne pour voir le détail, les liens et les actions.')}
      />
      <FindingsTable />
    </>
  );
}
