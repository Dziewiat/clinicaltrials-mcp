import { expect, it } from 'vitest';

it('blocks requests to outside hosts', async () => {
  await expect(fetch('https://clinicaltrials.gov/api/v2/version')).rejects.toThrow('Network access is blocked');
});
