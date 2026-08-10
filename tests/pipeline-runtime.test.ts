import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeJsonAtomic } from '../pipeline/domain/files';
import { ManifestStore } from '../pipeline/domain/manifest';
import { runPool } from '../pipeline/domain/pool';

const temporaryDirectories: string[] = [];

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'maiselio-runtime-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('pipeline runtime', () => {
  it('never exceeds configured concurrency', async () => {
    let active = 0;
    let peak = 0;

    await runPool([1, 2, 3, 4], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return value;
    });

    expect(peak).toBe(2);
  });

  it('records a rejected job as failed and completes its siblings', async () => {
    const settled = await runPool(['first', 'broken', 'last'], 2, async (value) => {
      if (value === 'broken') {
        throw new Error('expected failure');
      }
      return value;
    });

    expect(settled.map((job) => job.status)).toEqual(['completed', 'failed', 'completed']);
  });

  it('rejects concurrency below one', async () => {
    await expect(runPool([1], 0, async (value) => value)).rejects.toThrow(/concurrency/i);
  });

  it('preserves completed jobs when reopened', async () => {
    const directory = await createTemporaryDirectory();
    const manifestPath = join(directory, 'manifest.json');
    const store = await ManifestStore.open(manifestPath);

    await store.set('service:toiture', { status: 'completed', updatedAt: new Date().toISOString() });

    expect((await ManifestStore.open(manifestPath)).get('service:toiture')?.status).toBe('completed');
  });

  it('leaves no temporary file after atomically writing JSON', async () => {
    const directory = await createTemporaryDirectory();
    const outputPath = join(directory, 'nested', 'output.json');

    await writeJsonAtomic(outputPath, { status: 'completed' });

    expect(JSON.parse(await readFile(outputPath, 'utf8'))).toEqual({ status: 'completed' });
    expect((await readdir(join(directory, 'nested'))).some((name) => name.includes('.tmp'))).toBe(false);
  });

  it('removes the temporary file and preserves the rename error when the destination is a directory', async () => {
    const directory = await createTemporaryDirectory();
    const destination = join(directory, 'destination');
    await mkdir(destination);

    let receivedError: unknown;
    try {
      await writeJsonAtomic(destination, { status: 'completed' });
    } catch (error) {
      receivedError = error;
    }

    expect(receivedError).toBeInstanceOf(Error);
    expect((receivedError as Error).message).toContain('destination');
    expect((await readdir(directory)).some((name) => name.includes('.tmp'))).toBe(false);
  });
});
