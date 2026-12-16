import { describe, expect, it } from 'vitest';
import { orderByClause, sortSchema } from './pagination.js';

const columns = { name: 'r.full_name', lastScanAt: 'r.last_scan_at' };

describe('orderByClause', () => {
  it('utilise la colonne demandée puis le tri par défaut', () => {
    expect(orderByClause(sortSchema.parse({ sort: 'name', order: 'desc' }), columns, 'r.id')).toBe(
      'r.full_name desc nulls last, r.id',
    );
  });

  it('ignore un tri inconnu (aucune valeur reçue ne finit dans le SQL)', () => {
    expect(orderByClause(sortSchema.parse({ sort: 'id; drop table x' }), columns, 'r.id')).toBe(
      'r.id',
    );
  });

  it('ignore les propriétés héritées (toString, __proto__…)', () => {
    for (const sort of ['toString', '__proto__', 'constructor', 'hasOwnProperty']) {
      expect(orderByClause(sortSchema.parse({ sort }), columns, 'r.id')).toBe('r.id');
    }
  });

  it('refuse un ordre invalide', () => {
    expect(() => sortSchema.parse({ order: 'sideways' })).toThrow();
  });
});
