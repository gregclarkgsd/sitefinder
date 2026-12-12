// PostgREST may cap a response below the requested page size. Use the
// first exact count and advance by rows received, never by rows requested.
export async function readPages(selectPage, key, size = 1000) {
  const rows = [];
  const seen = new Set();
  let total;
  do {
    const from = rows.length;
    const options = from === 0 ? {count:'exact'} : {};
    const {data, error, count} = await selectPage(options).order(key).range(from, from + size - 1);
    if (error) throw error;
    if (!from) total = count;
    if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(data)
      || (!data.length && from < total) || from + data.length > total) {
      throw new Error('Incomplete database result');
    }
    for (const row of data) {
      if (row?.[key] == null || seen.has(row[key])) throw new Error('Unstable database result');
      seen.add(row[key]);
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}
