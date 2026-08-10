export type SettledJob<T> =
  | { job: T; status: 'completed' }
  | { job: T; status: 'failed'; error: unknown };

export async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<unknown> | unknown,
): Promise<SettledJob<T>[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Concurrency must be a positive integer.');
  }

  const settled: SettledJob<T>[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const job = items[index]!;

      try {
        await worker(job);
        settled[index] = { job, status: 'completed' };
      } catch (error) {
        settled[index] = { job, status: 'failed', error };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker()));
  return settled;
}
