const NCT_ID = /^NCT\d{8}$/;

/** Returns the ID in its canonical form (`NCT` plus eight digits), or `undefined` if it is not one. */
export function normalizeNctId(input: string): string | undefined {
  const id = input.trim().toUpperCase();
  return NCT_ID.test(id) ? id : undefined;
}

/** Public page of a study. Expects a canonical ID. */
export function studyUrl(nctId: string): string {
  return `https://clinicaltrials.gov/study/${nctId}`;
}
