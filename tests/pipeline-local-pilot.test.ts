import { describe, expect, it } from 'vitest';
import pilot from '../pipeline/config/local-pilot.json';
import services from '../pipeline/config/service-registry.json';
import territories from '../pipeline/config/territories.json';
import generation from '../pipeline/config/generation.json';
import { buildPilotMunicipalProfiles, loadCanonicalMunicipalCsv } from '../pipeline/domain/municipal-data';
import { getLocalPageInventory } from '../pipeline/domain/local-inventory';
import { buildWritingJobs } from '../pipeline/domain/jobs';
import { buildLocalPilotWritingJobs } from '../pipeline/scripts/write-local-pilot';
import { buildLocalWaveTwoInventory, buildLocalWaveTwoWritingJobs } from '../pipeline/scripts/write-local-wave-2';

const canonicalCsv = 'C:\\Users\\bellj\\OneDrive\\Desktop\\Programmatic seo\\Empire-PSEO\\MUN_2021_enrichi.csv';

describe('35-page local pilot', () => {
  it('contains every service exactly once and seven pairs for each representative city', () => {
    expect(pilot).toHaveLength(35);
    expect(new Set(pilot.map(({ service }) => service))).toEqual(new Set(services.map(({ slug }) => slug)));
    expect(new Set(pilot.map(({ service }) => service)).size).toBe(35);
    expect(Object.fromEntries([...new Set(pilot.map(({ territory }) => territory))].map((territory) => [
      territory,
      pilot.filter((pair) => pair.territory === territory).length,
    ]))).toEqual({ laval: 7, montreal: 7, quebec: 7, 'saint-jerome': 7, 'saint-lin-laurentides': 7 });
  });

  it('uses only declared city territories', () => {
    const cities = new Set(territories.cities.map(({ slug }) => slug));
    expect(pilot.every(({ territory }) => cities.has(territory))).toBe(true);
  });

  it('imports the exact Saint-Lin-Laurentides profile from the canonical CSV', async () => {
    const profiles = buildPilotMunicipalProfiles(await loadCanonicalMunicipalCsv(canonicalCsv));
    const saintLin = profiles.find(({ slug }) => slug === 'saint-lin-laurentides');
    expect(saintLin).toMatchObject({
      slug: 'saint-lin-laurentides',
      name: 'Saint-Lin--Laurentides',
      kind: 'city',
      censusYear: 2021,
    });
    expect(saintLin?.population).toBe(24_030);
    expect(saintLin?.ownerHouseholds).toBe(6_565);
  });

  it('feeds all 35 pilot pairs to the existing local writer without duplicate IDs', () => {
    const inventory = getLocalPageInventory();
    const jobs = buildWritingJobs(generation, inventory).filter(({ kind }) => kind === 'local');
    const pilotIds = new Set(pilot.map(({ service, territory }) => `local:${service}:${territory}`));

    expect(jobs.filter(({ id }) => pilotIds.has(id))).toHaveLength(35);
    expect(new Set(jobs.map(({ id }) => id)).size).toBe(jobs.length);
  });

  it('defines the exact route path for every pilot pair', () => {
    expect(pilot.map(({ service, territory }) => `/services/${service}/${territory}/`)).toHaveLength(35);
    expect(pilot.map(({ service, territory }) => `/services/${service}/${territory}/`)).toContain(
      '/services/toiture/saint-lin-laurentides/',
    );
  });

  it('selects only the 35 local pilot jobs for the paid batch', () => {
    const jobs = buildLocalPilotWritingJobs();
    expect(jobs).toHaveLength(35);
    expect(jobs.every(({ kind }) => kind === 'local')).toBe(true);
    expect(new Set(jobs.map(({ id }) => id).filter((id) => id.startsWith('local:'))).size).toBe(35);
  });

  it('selects exactly the 140 new combinations for wave two without recalling a pilot pair', () => {
    const jobs = buildLocalWaveTwoWritingJobs();
    const waveTwo = buildLocalWaveTwoInventory();
    const pilotIds = new Set(pilot.map(({ service, territory }) => `local:${service}:${territory}`));
    expect(waveTwo).toHaveLength(140);
    expect(jobs).toHaveLength(140);
    expect(new Set(jobs.map(({ id }) => id)).size).toBe(140);
    expect(jobs.some(({ id }) => pilotIds.has(id))).toBe(false);
    for (const service of services) {
      expect(jobs.filter((job) => job.service === service.slug)).toHaveLength(4);
    }
  });
});
