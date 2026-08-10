import { readFile } from 'node:fs/promises';
import { writeJsonAtomic } from './files';
import { manifestEntrySchema, manifestSchema, type Manifest } from './schema';

export class ManifestStore {
  private writes: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    private manifest: Manifest,
  ) {}

  static async open(path: string): Promise<ManifestStore> {
    try {
      const contents = await readFile(path, 'utf8');
      return new ManifestStore(path, manifestSchema.parse(JSON.parse(contents)));
    } catch (error: unknown) {
      if (isMissingFile(error)) {
        return new ManifestStore(path, {});
      }
      throw error;
    }
  }

  get(id: string) {
    return this.manifest[id];
  }

  set(id: string, entry: Manifest[string]): Promise<void> {
    const write = this.writes.then(async () => {
      const nextManifest = manifestSchema.parse({
        ...this.manifest,
        [id]: manifestEntrySchema.parse(entry),
      });

      await writeJsonAtomic(this.path, nextManifest);
      this.manifest = nextManifest;
    });

    this.writes = write.catch(() => undefined);
    return write;
  }
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
