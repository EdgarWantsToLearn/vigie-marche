import test from 'node:test';
import assert from 'node:assert/strict';
import { impactReturnTarget } from '../impact-navigation.mjs';

test('a publication row returns to its company, while another declaration uses its ordinary return link', () => {
  const saved = { declarationHash: '#declaration/FR/123', companyHash: '#societe/FR/Dassault%20Syst%C3%A8mes/FR0014003TT8', days: '90', kind: 'P', scrollY: 820 };
  assert.deepEqual(impactReturnTarget(saved, saved.declarationHash, 'transactions', 'transactions'),
    { href: saved.companyHash, label: 'Retour aux rendements' });
  assert.deepEqual(impactReturnTarget(saved, '#declaration/FR/456', 'transactions', 'transactions'),
    { href: '#transactions', label: 'Retour aux déclarations' });
  assert.deepEqual(impactReturnTarget(null, saved.declarationHash, 'societe', 'transactions'),
    { href: '#transactions', label: 'Retour aux déclarations' });
});
