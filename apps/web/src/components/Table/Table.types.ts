export interface TableColumn {
  key: string;
  label: string;
  align?: 'start' | 'end';
}
export type TableCell = string | number | null | undefined;
export interface TableRow {
  id: string | number;
  [key: string]: TableCell;
}
