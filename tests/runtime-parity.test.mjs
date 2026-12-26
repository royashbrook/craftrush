import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// This baseline predates the port. Never regenerate it from candidate output.
const baseline = '2aac84666806238febac53f6e701bef8f1e16b2d';
const unchanged = ['achievements', 'atlaskey', 'audio', 'boss', 'combat', 'crowd',
  'encounters', 'engine', 'fx', 'game', 'levelgen', 'mastery', 'render', 'theme', 'variants'];

function executable(source) {
  const output = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    verbatimModuleSyntax: true, removeComments: true,
  } }).outputText;
  const ast = ts.createSourceFile('runtime.js', output, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const walk = node => {
    if (ts.isParenthesizedExpression(node)) return walk(node.expression);
    if (ts.isStringLiteral(node)) return [node.kind, node.text.replace(/\.ts$/u, '.js')];
    if (ts.isIdentifier(node) || ts.isNumericLiteral(node)) return [node.kind, node.text];
    return [node.kind, ...node.getChildren(ast).map(walk)];
  };
  return walk(ast);
}

test('type erasure preserves the pinned engine executable syntax', () => {
  for (const name of unchanged) {
    let old = execFileSync('git', ['show', `${baseline}:js/${name}.js`], { encoding: 'utf8' });
    // #142 deliberately bounds the fountain after the port. Apply only this
    // reviewed delta to the frozen source; every other boss rule stays pinned.
    if (name === 'boss') {
      const loop = 'const bonus = 8 + this.level * 2;\n    for (let i = 0; i < bonus; i++) {';
      const pickup = "this.pickups.push({ kind: 'emerald', x:";
      assert.equal(old.split(loop).length, 2);
      assert.equal(old.split(pickup).length, 2);
      old = old.replace(loop, `const bonus = 8 + this.level * 2;
        const count = Math.min(64, bonus);
        const step = Number.isSafeInteger(bonus) ? 1 : 4;
        const each = Math.floor(bonus / count / step) * step;
        const remainder = bonus - each * count;
        for (let i = 0; i < count; i++) {`)
        .replace(pickup, "this.pickups.push({ kind: 'emerald', quantity: each + (i === count - 1 ? remainder : 0), x:");
    }
    // The house came back, so its art is packed again. That is the whole delta:
    // which drawings go in the atlas, and nothing a run reads differently.
    if (name === 'variants') {
      const retired = /const RETIRED_ART = new Set\(\[[^\]]*\]\);/;
      const boots = "for (const unit of (TIERS.units || [])) want('runner_back', { ...skin.palette, b: unit.boots });";
      assert.equal(old.split(retired).length, 2);
      assert.equal(old.split(boots).length, 2);
      old = old.replace(retired, "const RETIRED_ART = new Set(['head_villager', 'villager_body', 'ui_lock',]);")
        .replace(boots, `${boots}\n    for (const part of ['pm_torso', 'pm_arm', 'pm_leg']) want(part, skin.palette);`);
      // the village street packs its own villagers and trees, after everything else
      const names = 'const { SKINS = [], COSMETICS = {}, TIERS = {} } = cfg;', end = 'return [...out.values()];';
      for (const line of [names, end]) assert.equal(old.split(line).length, 2);
      old = old.replace(names, 'const { SKINS = [], COSMETICS = {}, TIERS = {}, VILLAGE = [] } = cfg;')
        .replace(end, `for (const { id, palette } of VILLAGE) want(id, palette);\n  ${end}`);
    }
    const current = readFileSync(new URL(`../js/${name}.ts`, import.meta.url), 'utf8');
    assert.deepEqual(executable(current), executable(old), name);
  }
});

test('the parity instrument sees changed rules, not just module names', () => {
  const current = readFileSync(new URL('../js/game.ts', import.meta.url), 'utf8');
  assert(current.includes('this.playerZ += this.speed * dt;'));
  const mutant = current.replace('this.playerZ += this.speed * dt;', 'this.playerZ += this.speed * dt * 2;');
  assert.notDeepEqual(executable(current), executable(mutant));
});
