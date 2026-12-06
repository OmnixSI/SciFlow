import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean, hash, newId } from './domain.mjs';
import { stages } from './flow.mjs';

const root = fileURLToPath(new URL('../modules/', import.meta.url));
export const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));

export function listSkills(store) {
  const skills = [...catalog.installed, ...store.state.settings.skills];
  return skills.map(skill => ({ ...skill, active: activeSkill(store, skill.stage).id === skill.id }));
}

export function activeSkill(store, stage) {
  const override = store.state.settings.overrides[stage];
  return store.state.settings.skills.find(skill => skill.id === override && skill.stage === stage) ??
    catalog.installed.find(skill => skill.stage === stage);
}

function readSkill(store, skill) {
  const content = skill.file ? fs.readFileSync(path.join(root, skill.file)) : store.getBlob(skill.digest);
  if (hash(content) !== skill.digest) throw new Error('Skill 内容已变化，请重新装配。');
  return content.toString('utf8');
}

export function instructions(store, stage) {
  const skill = activeSkill(store, stage);
  const content = readSkill(store, skill);
  return { id: skill.id, name: skill.name, revision: skill.revision, digest: skill.digest,
    text: content.replace(/```[\s\S]*?```/g, '').slice(0, 12500) };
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
