import { ColumnTable, openReader } from '../dist/columnar.js';

let reader: ReturnType<typeof openReader>;
let original: ColumnTable<any>;
self.onmessage = ({ data }) => {
  if (data.full) {
    reader = openReader(data);
    original = reader.snapshot;
  }
  const table = data.full ? original : data.copy ? ColumnTable.attach(data) : reader.accept(data);
  self.postMessage([original.get(0, 'x'), table.get(0, 'x'), table.aggregate([{ column: 'live', eq: true }], 'x')]);
};
