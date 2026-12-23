/**
 * Tableau paginé et triable, avec Material UI (Table, TableSortLabel, TablePagination).
 * La pagination et le tri sont faits par le serveur : le tableau affiche une page
 * et signale les changements demandés par l'utilisateur.
 */
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Collapse from '@mui/material/Collapse';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { Fragment, type ReactNode } from 'react';
import type { ListState } from '../api/useListParams';
import { InfoIcon } from './icons';
import { t } from '../i18n';

export interface Column<T> {
  id: string;
  label: ReactNode;
  /** Explication affichée par une icône (i) à côté de l'en-tête. */
  hint?: string;
  /** Nom de tri accepté par l'API ; absent = colonne non triable. */
  sortKey?: string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
}

interface DataTableProps<T extends { id: number }> {
  columns: Column<T>[];
  rows: T[];
  total: number;
  list: ListState;
  loading?: boolean;
  onChange: (changes: Record<string, string | number | null>) => void;
  emptyText?: string;
  /** Cases à cocher : identifiants sélectionnés et fonction de mise à jour. */
  selection?: { selected: Set<number>; onChange: (selected: Set<number>) => void };
  /** Ligne de détail dépliable sous une ligne (ex. liens d'une CVE). */
  detail?: { openId: number | null; render: (row: T) => ReactNode };
  onRowClick?: (row: T) => void;
  pageSizeOptions?: number[];
}

export function DataTable<T extends { id: number }>({
  columns,
  rows,
  total,
  list,
  loading = false,
  onChange,
  emptyText = t('Aucun résultat.'),
  selection,
  detail,
  onRowClick,
  pageSizeOptions = [10, 25, 50, 100],
}: DataTableProps<T>) {
  const colSpan = columns.length + (selection ? 1 : 0);
  const pageIds = rows.map((r) => r.id);
  const selectedOnPage = selection ? pageIds.filter((id) => selection.selected.has(id)).length : 0;

  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (selectedOnPage === pageIds.length) pageIds.forEach((id) => next.delete(id));
    else pageIds.forEach((id) => next.add(id));
    selection.onChange(next);
  };
  const toggle = (id: number) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selection.onChange(next);
  };

  /** Clic sur un en-tête : tri croissant, puis décroissant, puis tri par défaut. */
  const sortBy = (key: string) => {
    if (list.sort !== key) onChange({ sort: key, order: 'asc' });
    else if (list.order === 'asc') onChange({ sort: key, order: 'desc' });
    else onChange({ sort: null, order: null });
  };

  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden', mb: 3 }}>
      <Box sx={{ height: 4 }}>{loading && <LinearProgress />}</Box>
      <TableContainer>
        <Table size="small" sx={{ '& th, & td': { px: 1.25 } }}>
          <TableHead>
            <TableRow>
              {selection && (
                <TableCell padding="checkbox">
                  <Checkbox
                    indeterminate={selectedOnPage > 0 && selectedOnPage < pageIds.length}
                    checked={pageIds.length > 0 && selectedOnPage === pageIds.length}
                    onChange={toggleAll}
                    slotProps={{ input: { 'aria-label': t('Tout sélectionner sur la page') } }}
                  />
                </TableCell>
              )}
              {columns.map((col) => (
                <TableCell
                  key={col.id}
                  align={col.align}
                  sx={{ width: col.width, fontWeight: 700, whiteSpace: 'nowrap' }}
                  sortDirection={list.sort === col.sortKey ? list.order : false}
                >
                  {col.sortKey ? (
                    <TableSortLabel
                      active={list.sort === col.sortKey}
                      direction={list.sort === col.sortKey ? list.order : 'asc'}
                      onClick={() => sortBy(col.sortKey!)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                  {col.hint && (
                    <Tooltip title={col.hint}>
                      <InfoIcon
                        tabIndex={0}
                        aria-label={col.hint}
                        sx={{
                          fontSize: 16,
                          ml: 0.5,
                          verticalAlign: 'middle',
                          color: 'text.secondary',
                          cursor: 'help',
                        }}
                      />
                    </Tooltip>
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && !loading && (
              <TableRow>
                <TableCell colSpan={colSpan}>
                  <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {emptyText}
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <Fragment key={row.id}>
                <TableRow
                  hover
                  selected={selection?.selected.has(row.id)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  sx={{
                    cursor: onRowClick ? 'pointer' : undefined,
                    '& > td': detail ? { borderBottom: 'unset' } : undefined,
                  }}
                >
                  {selection && (
                    <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={selection.selected.has(row.id)}
                        onChange={() => toggle(row.id)}
                        slotProps={{ input: { 'aria-label': t('Sélectionner la ligne') } }}
                      />
                    </TableCell>
                  )}
                  {columns.map((col) => (
                    <TableCell key={col.id} align={col.align}>
                      {col.render(row)}
                    </TableCell>
                  ))}
                </TableRow>
                {detail && (
                  <TableRow>
                    <TableCell colSpan={colSpan} sx={{ py: 0 }}>
                      <Collapse in={detail.openId === row.id} timeout="auto" unmountOnExit>
                        <Box sx={{ py: 2 }}>{detail.render(row)}</Box>
                      </Collapse>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={total}
        page={
          total === 0 ? 0 : Math.min(list.page, Math.max(Math.ceil(total / list.pageSize) - 1, 0))
        }
        rowsPerPage={list.pageSize}
        rowsPerPageOptions={pageSizeOptions}
        onPageChange={(_e, page) => onChange({ page: page + 1 })}
        onRowsPerPageChange={(e) => onChange({ pageSize: Number(e.target.value) })}
      />
    </Paper>
  );
}
