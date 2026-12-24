import type { ReactNode } from 'react';

/** key: read first. plain: normal weight, even where the cell is written in bold. quiet: supporting detail. */
export type ColumnEmphasis = 'key' | 'plain' | 'quiet';
export interface EmphasisColumn {
  label?: ReactNode;
  emphasis?: ColumnEmphasis;
}

// Who or what the row is about. The first of these in the table is its name column.
const SUBJECTS = new Set(['müştəri', 'tərəf', 'təchizatçı', 'təchizatçı / alış sifarişi', 'satıcı', 'əməkdaş', 'məhsul', 'xammal', 'layihə',
  'şirkət', 'istifadəçi', 'rol', 'şöbə', 'ad', 'kassa', 'ödəyən / qarşı tərəf', 'öhdəlik', 'sorğu']);
// The one amount to compare down the table, best match first.
const AMOUNTS = ['ümumi məbləğ', 'məbləğ', 'dəyər', 'netto', 'bonus', 'cəm', 'qalıq', 'cari qalıq', 'qalıq dəyər'];
const DOCUMENTS = new Set(['sifariş', 'po', 'faktura', 'müqavilə', 'müqavilə / cihaz']);
const DETAILS = new Set(['№', '#', 'əməliyyat №', 'kod', 'ref', 'simvol', 'tarix', 'alış tarixi', 'təhvil tarixi', 'son aktivlik', 'növ', 'tip', 'valyuta',
  'anbar', 'mənbə', 'məsul', 'daxil edən', 'kateqoriya', 'bağlı sənəd', 'qeyd']);

const text = (column: EmphasisColumn) => (typeof column.label === 'string' ? column.label.trim().toLocaleLowerCase('az') : '');

/** One emphasis per column, from its label. `emphasis` on a column overrides it, and replaces the default key of that kind. */
export function columnEmphasis(columns: Array<EmphasisColumn & { align?: string }>): Array<ColumnEmphasis | undefined> {
  const labels = columns.map(text);
  const chosen = (numeric: boolean) => columns.findIndex(column => column.emphasis === 'key' && (column.align === 'right') === numeric);
  const subject = chosen(false) >= 0 ? chosen(false) : labels.findIndex(label => SUBJECTS.has(label));
  const amount = chosen(true) >= 0 ? chosen(true) : AMOUNTS.map(name => labels.indexOf(name)).find(index => index >= 0) ?? -1;
  // Without a name there is nothing for the other columns to step back from.
  if (subject < 0) return columns.map(column => column.emphasis);
  const party = labels.some(label => label === 'müştəri' || label.startsWith('təchizatçı'));
  return columns.map((column, index) => {
    if (column.emphasis) return column.emphasis;
    if (index === subject || index === amount) return 'key';
    if (DETAILS.has(labels[index])) return 'quiet';
    if (party && DOCUMENTS.has(labels[index])) return 'plain';
    return column.align === 'right' && amount >= 0 ? 'plain' : undefined;
  });
}
