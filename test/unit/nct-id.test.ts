import { describe, expect, it } from 'vitest';
import { normalizeNctId, studyUrl } from '../../src/ctgov/nct-id.js';

describe('normalizeNctId', () => {
  it.each([
    ['NCT04280705', 'NCT04280705'],
    ['nct04280705', 'NCT04280705'],
    ['  NCT04280705\n', 'NCT04280705'],
  ])('accepts %j', (input, expected) => {
    expect(normalizeNctId(input)).toBe(expected);
  });

  it.each(['', '04280705', 'NCT4280705', 'NCT042807051', 'NCT04280705/../version', 'NCT04280705 OR 1'])(
    'rejects %j',
    (input) => {
      expect(normalizeNctId(input)).toBeUndefined();
    },
  );
});

describe('studyUrl', () => {
  it('links to the public study page', () => {
    expect(studyUrl('NCT04280705')).toBe('https://clinicaltrials.gov/study/NCT04280705');
  });
});
