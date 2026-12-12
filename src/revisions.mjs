// IDs are scoped to one project. A calculated CSV depends on both its input
// bytes and its formula source. Keep earlier files readable for audit.
export function affectedSources(project, ids = (project.revisions ?? []).map(r => r.previous)) {
  const affected = new Set(ids);
  if (!affected.size) return affected;
  const children = new Map();
  for (const { id, calculation } of project.datasets) {
    if (!calculation) continue;
    for (const parent of [calculation.inputId, calculation.evidenceId].filter(Boolean)) {
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(id);
    }
  }
  // Iteration covers children appended while walking the Set, including chains
  // of derived columns, and terminates even after an invalid circular import.
  for (const parent of affected) {
    for (const child of children.get(parent) ?? []) affected.add(child);
  }
  return affected;
}

export function currentDatasets(project) {
  const affected = affectedSources(project);
  return project.datasets.filter(item => !affected.has(item.id));
}

export function currentCards(project) {
  const past = new Set(project.revisions?.map(r => r.previous));
  return project.evidence.filter(card => !past.has(card.id));
}

export function usesSource(artifact, ids) {
  return artifact.evidenceIds?.some(id => ids.has(id)) ||
    artifact.body.datasetRefs?.some(ref => ids.has(ref.id)) ||
    ids.has(artifact.body.figure?.dataId) ||
    artifact.body.draft?.sections?.some(s => s.refs?.some(id => ids.has(id))) || false;
}
