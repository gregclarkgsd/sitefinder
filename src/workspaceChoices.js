const unavailable=()=>{throw Error('Workspace list unavailable')};

// Names are editable. Group likely display collisions only for labelling.
// Selection and every authorised read still use the exact membership ID.
export function workspaceChoices(rows) {
  if (!Array.isArray(rows)) unavailable();
  const ids=new Set(), codes=new Set(), counts=new Map();
  const names=rows.map(row=>{
    if (!row || typeof row.id!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.id) ||
      typeof row.name!=='string' || typeof row.slug!=='string' || row.slug.length>63 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug) || codes.has(row.slug) || ids.has(row.id.toLowerCase()))
      unavailable();
    const visible=row.name.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu,'').trim().replace(/\s+/g,' ').toLowerCase();
    if (!visible) unavailable();
    ids.add(row.id.toLowerCase());
    codes.add(row.slug);
    counts.set(visible,(counts.get(visible) ?? 0)+1);
    return visible;
  });
  return rows.map(({id,name,slug},index)=>counts.get(names[index])>1 ? {id,name,code:slug} : {id,name});
}
