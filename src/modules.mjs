import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean, hash, invalidate, newId } from './domain.mjs';
import { stages } from './flow.mjs';

const root = fileURLToPath(new URL('../modules/', import.meta.url));
export const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
const academic = JSON.parse(fs.readFileSync(path.join(root, 'academic/index.json'), 'utf8'));
const defaults = new Map(catalog.installed.map(skill => [skill.stage, skill]));
catalog.installed.push(...academic);

function selectedSkills(store, stage) {
  const { settings } = store.state;
  const available = [...catalog.installed, ...settings.skills].filter(skill => skill.stage === stage);
  const primary = available.find(skill => skill.id === settings.overrides[stage]) ?? defaults.get(stage);
  const extra = settings.supplements?.[stage] ?? (stage === 'writing' ? ['academic-anti-defensive-writing'] : []);
  return [primary, ...available.filter(skill => skill !== primary && extra.includes(skill.id))];
}

export function listSkills(store) {
  const skills = [...catalog.installed, ...store.state.settings.skills];
  const selected = new Map(stages.map(stage => [stage.id, selectedSkills(store, stage.id)]));
  return skills.map(skill => {
    const [primary, ...extra] = selected.get(skill.stage);
    return { ...skill, active: primary.id === skill.id, supporting: extra.includes(skill) };
  });
}

export function activeSkill(store, stage) {
  return selectedSkills(store, stage)[0];
}

export function chooseSkill(store, id, mode) {
  const chosen = listSkills(store).find(item => item.id === id);
  if (!chosen) throw new Error('找不到已装配的 Skill。');
  const stage = chosen.stage;
  const [primary, ...extra] = selectedSkills(store, stage);
  if (primary.id === id) return id;
  const remaining = extra.filter(skill => skill.id !== id).map(skill => skill.id);
  if (mode === 'supplement' && !chosen.supporting) remaining.push(id);
  if (remaining.length > 2) throw new Error('每阶段最多使用两个辅助 Skill，请先移除其中一个。');
  store.update(state => {
    if (mode === 'primary') state.settings.overrides[stage] = id;
    state.settings.supplements ??= {};
    state.settings.supplements[stage] = remaining;
    for (const project of state.projects) invalidate(project, stage, '阶段 Skill 已更新');
  });
  return activeSkill(store, stage).id;
}

function readSkill(store, skill) {
  const content = skill.file ? fs.readFileSync(path.join(root, skill.file)) : store.getBlob(skill.digest);
  if (hash(content) !== skill.digest) throw new Error('Skill 内容已变化，请重新装配。');
  return content.toString('utf8');
}

export function instructions(store, stage) {
  const [skill, ...extra] = selectedSkills(store, stage);
  const excerpt = (item, limit) => readSkill(store, item).replace(/```[\s\S]*?```/g, '').slice(0, limit);
  const metadata = ({ id, name, revision, digest }) => ({ id, name, revision, digest });
  return { ...metadata(skill), supplements: extra.map(metadata),
    text: [excerpt(skill, 12500), ...extra.map(item => '辅助参考 · ' + item.name + '\n' + excerpt(item, 5000))].join('\n\n') };
}

export function skillSource(store, id) {
  const skill = listSkills(store).find(item => item.id === id);
  if (!skill) throw new Error('找不到这个已装配的 Skill。');
  return readSkill(store, skill);
}

export function installSkill(store, filename, stage, name, repo) {
  if (!stages.some(item => item.id === stage)) throw new Error('请选择一个阶段。');
  if (fs.statSync(filename).size > 96 * 1024) throw new Error('Skill 文档需小于 96 KB。');
  const content = fs.readFileSync(filename);
  const source = new TextDecoder('utf-8', { fatal: true }).decode(content);
  const slug = source.match(/^name:\s*(.+)$/m)?.[1];
  if (!source.startsWith('---') || !slug || !/^description:\s*/m.test(source)) {
    throw new Error('请选择带 name 与 description 的 Agent SKILL.md。');
  }
  const digest = store.putBlob(content);
  const already = store.state.settings.skills.find(item => item.digest === digest && item.stage === stage);
  if (already) return already;
  const skill = {
    id: newId('skill'), stage, name: clean(name || slug, 100), digest,
    repo: clean(repo, 130), revision: digest.slice(0, 12), stars: null, license: source.match(/^license:\s*(.+)$/m)?.[1] ?? '本地提供',
  };
  store.update(state => state.settings.skills.push(skill));
  return skill;
}
